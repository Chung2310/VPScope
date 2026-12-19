import { createHash } from 'node:crypto';
import type { VpscopeStore } from './database.js';
import { QuotaLockUnavailableError } from './database.js';
import { collectOverSsh } from './ssh.js';
import { retryPendingIncidentNotifications, sendIncidentNotifications } from './notifications.js';
import { runMonitorCheck } from './monitoring.js';
import { logger } from './logger.js';
import { addBillingMonth, planCatalog } from '../shared/billing.js';
import { chargeMomoSubscription, momoProviderAvailable } from './billing/momo.js';

export interface BackgroundWorkers {
  close(): Promise<void>;
}

export function startBackgroundWorkers(
  store: VpscopeStore,
  publishWorkspaceUpdate: (ownerId: string) => void,
): BackgroundWorkers {
  let sshTask: Promise<void> | undefined;
  let monitorTask: Promise<void> | undefined;
  let alertTask: Promise<void> | undefined;
  let billingTask: Promise<void> | undefined;

  async function pollSshConnections(): Promise<void> {
    const updatedOwners = new Set<string>();
    try {
      const connections = await store.sshConnections();
      for (let offset = 0; offset < connections.length; offset += 3) {
        await Promise.all(connections.slice(offset, offset + 3).map(async (connection) => {
          updatedOwners.add(connection.ownerId);
          try {
            const result = await collectOverSsh(connection);
            const incidents = await store.saveSshSnapshot(
              connection.ownerId,
              connection.serverId,
              result.snapshot,
              result.warning,
              result.containersAvailable,
            );
            await sendIncidentNotifications(store, connection.ownerId, incidents);
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Không thể kết nối SSH.';
            await store.markSshFailure(connection.ownerId, connection.serverId, message);
          }
        }));
      }
    } catch (error) {
      logger.error('ssh.poll.failed', error);
    } finally {
      for (const ownerId of updatedOwners) publishWorkspaceUpdate(ownerId);
    }
  }

  async function pollMonitors(): Promise<void> {
    const updatedOwners = new Set<string>();
    const containerCache = new Map<string, Promise<Awaited<ReturnType<typeof store.containers>>>>();
    try {
      const monitors = await store.claimDueMonitors(new Date(), 10);
      await Promise.all(monitors.map(async (monitor) => {
        updatedOwners.add(monitor.ownerId);
        try {
          let containers: Awaited<ReturnType<typeof store.containers>> = [];
          if (monitor.type === 'container') {
            let cached = containerCache.get(monitor.ownerId);
            if (!cached) {
              cached = store.containers(monitor.ownerId);
              containerCache.set(monitor.ownerId, cached);
            }
            containers = await cached;
          }
          const result = await runMonitorCheck(monitor, containers);
          const incident = await store.recordMonitorCheck(monitor.ownerId, monitor.id, {
            ...result,
            checkedAt: new Date().toISOString(),
          });
          if (incident) await sendIncidentNotifications(store, monitor.ownerId, [incident]);
        } catch (error) {
          logger.error('monitor.check.failed', error, { monitorId: monitor.id });
        }
      }));
    } catch (error) {
      logger.error('monitor.scheduler.failed', error);
    } finally {
      for (const ownerId of updatedOwners) publishWorkspaceUpdate(ownerId);
    }
  }

  function scheduleSshPoll(): void {
    if (sshTask) return;
    sshTask = pollSshConnections()
      .catch((error) => logger.error('ssh.poll.unhandled', error))
      .finally(() => { sshTask = undefined; });
  }

  function scheduleMonitorPoll(): void {
    if (monitorTask) return;
    monitorTask = pollMonitors()
      .catch((error) => logger.error('monitor.poll.unhandled', error))
      .finally(() => { monitorTask = undefined; });
  }

  function scheduleAlertRetry(): void {
    if (alertTask) return;
    alertTask = processAlertQueue()
      .catch((error) => logger.error('alert.retry.unhandled', error))
      .finally(() => { alertTask = undefined; });
  }

  function scheduleBillingRenewals(): void {
    if (billingTask) return;
    billingTask = pollBillingRenewals()
      .catch((error) => logger.error('billing.momo.renewal.scheduler.failed', error))
      .finally(() => { billingTask = undefined; });
  }

  async function pollBillingRenewals(): Promise<void> {
    if (!momoProviderAvailable()) return;
    try {
      const renewals = await store.claimDueMomoSubscriptions(new Date(), 10);
      await Promise.all(renewals.map(async (renewal) => {
        const now = new Date().toISOString();
        const idempotencyKey = createHash('sha256').update(`${renewal.ownerId}:${renewal.periodEnd}`).digest('hex');
        const orderId = `VPS${idempotencyKey.slice(0, 40)}`;
        const requestId = `renew${idempotencyKey.slice(0, 40)}`;
        try {
          const updated = await store.withQuotaLock(renewal.ownerId, async () => {
            const current = await store.billingSubscription(renewal.ownerId);
            if ((current.status !== 'active' && current.status !== 'past_due') || current.cancelAtPeriodEnd || current.currentPeriodEnd !== renewal.periodEnd) {
              await store.releaseMomoRenewal(renewal.ownerId, renewal.leaseId, new Date(Date.now() + 60_000).toISOString());
              return false;
            }
            const payment = await chargeMomoSubscription({
              orderId,
              requestId,
              partnerClientId: renewal.ownerId,
              amount: planCatalog[renewal.planId].monthlyPriceVnd,
              planName: planCatalog[renewal.planId].name,
              token: renewal.token,
            });
            const periodStart = new Date();
            const periodEnd = addBillingMonth(periodStart, renewal.anchorDay);
            return store.completeMomoRenewal(renewal.ownerId, renewal.leaseId, {
              success: true,
              transactionId: payment.transactionId,
              failedAt: new Date().toISOString(),
              nextStart: periodStart.toISOString(),
              nextEnd: periodEnd.toISOString(),
            });
          });
          if (updated) publishWorkspaceUpdate(renewal.ownerId);
        } catch (error) {
          if (error instanceof QuotaLockUnavailableError) {
            await store.releaseMomoRenewal(renewal.ownerId, renewal.leaseId, new Date(Date.now() + 60_000).toISOString());
            logger.warn('billing.momo.renewal.lock.busy', { ownerId: renewal.ownerId });
            return;
          }
          const failedAt = new Date().toISOString();
          const retryDelayHours = renewal.attemptCount === 0 ? 1 : renewal.attemptCount === 1 ? 6 : 24;
          const retryAt = new Date(Date.now() + retryDelayHours * 60 * 60_000).toISOString();
          const markedPastDue = await store.completeMomoRenewal(renewal.ownerId, renewal.leaseId, { success: false, failedAt, retryAt });
          logger.error('billing.momo.renewal.failed', error, { ownerId: renewal.ownerId, planId: renewal.planId });
          if (markedPastDue) publishWorkspaceUpdate(renewal.ownerId);
        }
      }));
    } catch (error) {
      logger.error('billing.momo.renewal.poll.failed', error);
    }
  }

  async function processAlertQueue(): Promise<void> {
    await retryPendingIncidentNotifications(store);
    const dueWindows = await store.claimDueMaintenanceWindows(new Date(), 20);
    for (const window of dueWindows) {
      try {
        const summary = await store.createMaintenanceSummary(window.ownerId, window.id);
        if (summary) await sendIncidentNotifications(store, window.ownerId, [summary], true);
        publishWorkspaceUpdate(window.ownerId);
      } catch (error) {
        logger.error('maintenance.summary.failed', error, { ownerId: window.ownerId, maintenanceWindowId: window.id });
      }
    }
  }

  const sshPollTimer = setInterval(scheduleSshPoll, 10_000);
  const monitorPollTimer = setInterval(scheduleMonitorPoll, 5_000);
  const alertRetryTimer = setInterval(scheduleAlertRetry, 5_000);
  const billingRenewalTimer = setInterval(scheduleBillingRenewals, 60_000);
  sshPollTimer.unref();
  monitorPollTimer.unref();
  alertRetryTimer.unref();
  billingRenewalTimer.unref();
  scheduleSshPoll();
  scheduleMonitorPoll();
  scheduleAlertRetry();
  scheduleBillingRenewals();

  return {
    async close() {
      clearInterval(sshPollTimer);
      clearInterval(monitorPollTimer);
      clearInterval(alertRetryTimer);
      clearInterval(billingRenewalTimer);
      await Promise.all([sshTask, monitorTask, alertTask, billingTask].filter((task): task is Promise<void> => task !== undefined));
    },
  };
}
