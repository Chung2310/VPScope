import nodemailer from 'nodemailer';
import type { AlertChannelConfiguration, AlertChannelForDelivery, BillingSubscriptionRecord, IncidentRecord } from '../shared/contracts.js';
import { effectivePlanId, planCatalog } from '../shared/billing.js';
import type { VpscopeStore } from './database.js';
import { logger } from './logger.js';

function telegramAlertsAvailable(subscription: BillingSubscriptionRecord): boolean {
  return planCatalog[effectivePlanId(subscription)].features.telegramAlerts;
}

function incidentBlock(incident: IncidentRecord): string {
  return [
    `Sự cố: ${incident.title}`,
    `VPS: ${incident.serverName}`,
    `Tài nguyên: ${incident.resource}`,
    `Thời điểm: ${incident.startedAt}`,
    `Chi tiết: ${incident.detail}`,
  ].join('\n');
}

function telegramChunks(incidents: IncidentRecord[]): string[] {
  const header = `VPScope ghi nhận ${incidents.length} sự cố hạ tầng.`;
  const chunks: string[] = [];
  let current = header;
  for (const incident of incidents) {
    const block = `\n\n${incidentBlock(incident)}`;
    if (current.length + block.length > 3500 && current !== header) {
      chunks.push(current);
      current = `${header} (tiếp theo)`;
    }
    current += block;
  }
  if (current) chunks.push(current);
  return chunks;
}

async function sendTelegramText(botToken: string, chatId: string, text: string): Promise<void> {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json().catch(() => ({})) as { ok?: boolean; description?: string };
  if (!response.ok || payload.ok !== true) throw new Error(payload.description ?? `Telegram trả về HTTP ${response.status}.`);
}

async function sendTelegram(channel: AlertChannelForDelivery, incidents: IncidentRecord[]): Promise<void> {
  if (channel.configuration.type !== 'telegram') return;
  const { botToken, chatId } = channel.configuration;
  for (const text of telegramChunks(incidents)) await sendTelegramText(botToken, chatId, text);
}

async function sendEmailMessage(config: Extract<AlertChannelConfiguration, { type: 'email' }>, subject: string, text: string): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.username ? { auth: { user: config.username, pass: config.password ?? '' } } : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transporter.sendMail({
      from: config.from,
      to: config.to,
      subject,
      text,
    });
  } finally {
    transporter.close();
  }
}

async function sendEmail(channel: AlertChannelForDelivery, incidents: IncidentRecord[]): Promise<void> {
  if (channel.configuration.type !== 'email') return;
  const config = channel.configuration;
  await sendEmailMessage(
    config,
    `[VPScope] ${incidents.length} sự cố hạ tầng`,
    [`VPScope ghi nhận ${incidents.length} sự cố hạ tầng.`, ...incidents.map(incidentBlock)].join('\n\n'),
  );
}

async function sendToChannel(channel: AlertChannelForDelivery, incidents: IncidentRecord[]): Promise<void> {
  if (channel.type === 'telegram') await sendTelegram(channel, incidents);
  else await sendEmail(channel, incidents);
}

export async function sendTestNotification(configuration: AlertChannelConfiguration): Promise<void> {
  const text = `VPScope: Đây là tin nhắn kiểm tra cho kênh “${configuration.name}”. Kênh có thể nhận cảnh báo.`;
  if (configuration.type === 'telegram') {
    await sendTelegramText(configuration.botToken, configuration.chatId, text);
    return;
  }
  await sendEmailMessage(configuration, '[VPScope] Kiểm tra kênh thông báo', text);
}

export async function sendIncidentNotifications(store: VpscopeStore, ownerId: string, incidents: IncidentRecord[], includeMaintenanceGrouped = false): Promise<void> {
  const deliverableIncidents = includeMaintenanceGrouped
    ? incidents
    : incidents.filter((incident) => !incident.groupId?.startsWith('maintenance:'));
  if (!deliverableIncidents.length) return;
  let channels: AlertChannelForDelivery[];
  try {
    const [subscription, configuredChannels] = await Promise.all([
      store.billingSubscription(ownerId),
      store.alertChannelsForDelivery(ownerId),
    ]);
    channels = configuredChannels.filter((channel) => channel.type !== 'telegram' || telegramAlertsAvailable(subscription));
  } catch (error) {
    logger.error('alert.channels.read.failed', error, { ownerId });
    return;
  }
  await Promise.all(channels.map(async (channel) => {
    try {
      await sendToChannel(channel, deliverableIncidents);
    } catch (error) {
      logger.error('alert.delivery.failed', error, { ownerId, channelId: channel.id, type: channel.type });
      try {
        await store.scheduleAlertRetries(ownerId, channel.id, deliverableIncidents.map((incident) => incident.id));
      } catch (queueError) {
        logger.error('alert.retry.schedule.failed', queueError, { ownerId, channelId: channel.id });
      }
    }
  }));
}

export async function retryPendingIncidentNotifications(store: VpscopeStore): Promise<void> {
  let retries;
  try {
    retries = await store.claimDueAlertRetries(new Date(), 10);
  } catch (error) {
    logger.error('alert.retry.claim.failed', error);
    return;
  }

  await Promise.all(retries.map(async (retry) => {
    try {
      const [channel, incident, subscription] = await Promise.all([
        store.alertChannelForDelivery(retry.ownerId, retry.channelId),
        store.incident(retry.ownerId, retry.incidentId),
        store.billingSubscription(retry.ownerId),
      ]);
      if (!channel || !incident || (channel.type === 'telegram' && !telegramAlertsAvailable(subscription))) {
        await store.cancelAlertRetry(retry.ownerId, retry.deliveryId, retry.leaseId);
        return;
      }
      try {
        await sendToChannel(channel, [incident]);
        await store.completeAlertRetry(retry.ownerId, retry.deliveryId, retry.leaseId);
      } catch (error) {
        const exhausted = await store.completeAlertRetry(
          retry.ownerId,
          retry.deliveryId,
          retry.leaseId,
          'Delivery attempt failed; see application log.',
        );
        logger.error('alert.retry.failed', error, {
          ownerId: retry.ownerId,
          channelId: retry.channelId,
          incidentId: retry.incidentId,
          attempt: retry.attempts + 1,
        });
        if (exhausted) logger.error('alert.retry.exhausted', undefined, { ownerId: retry.ownerId, channelId: retry.channelId, incidentId: retry.incidentId });
      }
    } catch (error) {
      logger.error('alert.retry.process.failed', error, { ownerId: retry.ownerId, deliveryId: retry.deliveryId });
    }
  }));
}
