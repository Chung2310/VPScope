import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { MongoNetworkError, MongoServerSelectionError, MongoClient, type Collection, type Document } from 'mongodb';
import type {
  ContainerRecord,
  AlertChannelConfiguration,
  AlertChannelForDelivery,
  AlertChannelRecord,
  DemoData,
  FeedbackKind,
  FeedbackRecord,
  FeedbackStatus,
  IncidentRecord,
  MaintenanceWindowRecord,
  MonitorRecord,
  NetworkRecord,
  OverviewResponse,
  PortRecord,
  ServerRecord,
  PublicStatusReport,
  StatusReportRecord,
  StatusReportTimelineItem,
  InfrastructureSnapshot,
  MonitorResultRecord,
  SshServerInput,
  BillingSubscriptionRecord,
  BillingUsage,
  BillingOrderRecord,
  DeploymentHookRecord,
  WorkspaceMemberRecord,
  WorkspaceRole,
} from '../shared/contracts.js';
import { isAdminEmail, type PublicUser } from './auth.js';
import { logger } from './logger.js';
import type { MomoRecurringToken } from './billing/momo.js';

type StoredRecord = Document & { _id: string };

export interface StoredSshConnection extends SshServerInput {
  serverId: string;
  ownerId: string;
}

export interface ClaimedAlertRetry {
  deliveryId: string;
  leaseId: string;
  ownerId: string;
  channelId: string;
  incidentId: string;
  attempts: number;
}

export interface VpscopeStore {
  domainConnection(ownerId: string): Promise<{account: string; token: string} | null>;
  saveDomainConnection(ownerId: string, connection: {account: string; token: string} | null): Promise<void>;
  health(): Promise<void>;
  withQuotaLock<T>(ownerId: string, action: () => Promise<T>): Promise<T>;
  withQuotaLocks<T>(ownerIds: string[], action: () => Promise<T>): Promise<T>;
  registerAccount(input: { email: string; passwordHash: string }): Promise<PublicUser>;
  accountByEmail(email: string): Promise<{ user: PublicUser; passwordHash: string } | null>;
  createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  sessionUser(tokenHash: string): Promise<PublicUser | null>;
  deleteSession(tokenHash: string): Promise<void>;
  overview(ownerId: string): Promise<OverviewResponse>;
  servers(ownerId: string): Promise<ServerRecord[]>;
  containers(ownerId: string): Promise<Array<ContainerRecord & { serverName: string }>>;
  containerBelongsToServer(ownerId: string, serverId: string, dockerId: string): Promise<boolean>;
  ports(ownerId: string): Promise<PortRecord[]>;
  networks(ownerId: string): Promise<NetworkRecord[]>;
  networkBelongsToServer(ownerId: string, serverId: string, networkId: string): Promise<boolean>;
  forgetContainer(ownerId: string, serverId: string, dockerId: string): Promise<boolean>;
  forgetNetwork(ownerId: string, serverId: string, networkId: string): Promise<boolean>;
  deleteServer(ownerId: string, id: string): Promise<boolean>;
  monitors(ownerId: string): Promise<MonitorRecord[]>;
  claimDueMonitors(now: Date, limit: number): Promise<Array<MonitorRecord & { ownerId: string }>>;
  recordMonitorCheck(ownerId: string, monitorId: string, result: Omit<MonitorResultRecord, 'id' | 'monitorId'>): Promise<IncidentRecord | null>;
  monitorResults(ownerId: string, monitorId: string, retentionDays?: number): Promise<MonitorResultRecord[]>;
  deleteMonitor(ownerId: string, monitorId: string): Promise<boolean>;
  incidents(ownerId: string): Promise<IncidentRecord[]>;
  maintenanceWindows(ownerId: string): Promise<MaintenanceWindowRecord[]>;
  createMaintenanceWindow(ownerId: string, input: { name: string; serverId?: string; startsAt: string; endsAt: string }): Promise<MaintenanceWindowRecord>;
  claimDueMaintenanceWindows(now: Date, limit: number): Promise<Array<MaintenanceWindowRecord & { ownerId: string }>>;
  createMaintenanceSummary(ownerId: string, maintenanceWindowId: string): Promise<IncidentRecord | null>;
  deleteMaintenanceWindow(ownerId: string, id: string): Promise<boolean>;
  endMaintenanceWindow(ownerId: string, id: string, now: string): Promise<MaintenanceWindowRecord | null>;
  statusReports(ownerId: string): Promise<StatusReportRecord[]>;
  createStatusReport(ownerId: string, input: { title: string; serviceName: string; summary: string; fromAt: string; toAt: string; serverId?: string; brandName?: string; logoUrl?: string; pdfEnabled?: boolean }): Promise<StatusReportRecord>;
  publicStatusReport(token: string): Promise<PublicStatusReport | null>;
  deleteStatusReport(ownerId: string, id: string): Promise<boolean>;
  createFeedback(input: { ownerId: string; userEmail: string; kind: FeedbackKind; title: string; description: string; page: string }): Promise<FeedbackRecord>;
  feedbackInbox(limit: number): Promise<FeedbackRecord[]>;
  updateFeedbackStatus(id: string, status: FeedbackStatus): Promise<FeedbackRecord | null>;
  alertChannels(ownerId: string): Promise<AlertChannelRecord[]>;
  alertChannelsForDelivery(ownerId: string): Promise<AlertChannelForDelivery[]>;
  alertChannelForDelivery(ownerId: string, channelId: string): Promise<AlertChannelForDelivery | null>;
  incident(ownerId: string, incidentId: string): Promise<IncidentRecord | null>;
  scheduleAlertRetries(ownerId: string, channelId: string, incidentIds: string[]): Promise<void>;
  claimDueAlertRetries(now: Date, limit: number): Promise<ClaimedAlertRetry[]>;
  completeAlertRetry(ownerId: string, deliveryId: string, leaseId: string, error?: string): Promise<boolean>;
  cancelAlertRetry(ownerId: string, deliveryId: string, leaseId: string): Promise<void>;
  createSshServer(ownerId: string, input: SshServerInput): Promise<ServerRecord>;
  sshConnections(): Promise<StoredSshConnection[]>;
  sshConnection(ownerId: string, serverId: string): Promise<StoredSshConnection | null>;
  saveSshSnapshot(ownerId: string, serverId: string, snapshot: InfrastructureSnapshot, warning?: string, containersAvailable?: boolean): Promise<IncidentRecord[]>;
  markSshFailure(ownerId: string, serverId: string, message: string): Promise<void>;
  createMonitor(ownerId: string, input: { name: string; target: string; type: string }): Promise<MonitorRecord>;
  createAlertChannel(ownerId: string, input: AlertChannelConfiguration): Promise<AlertChannelRecord>;
  deleteAlertChannel(ownerId: string, id: string): Promise<boolean>;
  deleteIncident(ownerId: string, id: string): Promise<boolean>;
  resolveIncident(ownerId: string, id: string): Promise<IncidentRecord | null>;
  billingSubscription(ownerId: string): Promise<BillingSubscriptionRecord>;
  billingUsage(ownerId: string): Promise<BillingUsage>;
  saveBillingSubscription(ownerId: string, subscription: BillingSubscriptionRecord): Promise<void>;
  billingOrder(ownerId: string, orderId: string): Promise<BillingOrderRecord | null>;
  pendingBillingOrder(ownerId: string, newerThan: string): Promise<(BillingOrderRecord & { payUrl?: string }) | null>;
  createBillingOrder(ownerId: string, input: { id: string; planId: 'developer' | 'agency' | 'pro'; amount: number; requestId: string; tokenRequestId: string }): Promise<BillingOrderRecord>;
  setBillingOrderPayUrl(ownerId: string, orderId: string, payUrl: string): Promise<boolean>;
  failBillingOrder(ownerId: string, orderId: string, at: string): Promise<boolean>;
  completeMomoCheckout(ownerId: string, orderId: string, input: { token: MomoRecurringToken; transactionId: string; startedAt: string; endsAt: string }): Promise<boolean>;
  momoSubscription(ownerId: string): Promise<{ subscription: BillingSubscriptionRecord; token: MomoRecurringToken; renewalLeaseId?: string } | null>;
  claimDueMomoSubscriptions(now: Date, limit: number): Promise<Array<{ ownerId: string; planId: 'developer' | 'agency' | 'pro'; periodEnd: string; anchorDay: number; attemptCount: number; leaseId: string; token: MomoRecurringToken }>>;
  releaseMomoRenewal(ownerId: string, leaseId: string, retryAt: string): Promise<void>;
  completeMomoRenewal(ownerId: string, leaseId: string, input: { success: boolean; transactionId?: string; failedAt: string; retryAt?: string; nextStart?: string; nextEnd?: string }): Promise<boolean>;
  cancelMomoSubscription(ownerId: string, at: string): Promise<boolean>;
  updateMomoAuthorization(ownerId: string, orderId: string, action: 'pause' | 'cancel' | 'lock' | 'expire', at: string): Promise<boolean>;
  deploymentHooks(ownerId: string): Promise<DeploymentHookRecord[]>;
  createDeploymentHook(ownerId: string, input: { name: string; serverId?: string; tokenHash: string }): Promise<DeploymentHookRecord>;
  deploymentHookForToken(id: string, tokenHash: string): Promise<{ ownerId: string; hook: DeploymentHookRecord } | null>;
  touchDeploymentHook(ownerId: string, id: string, at: string): Promise<boolean>;
  deleteDeploymentHook(ownerId: string, id: string): Promise<boolean>;
  workspaceContext(userId: string): Promise<{ ownerId: string; role: WorkspaceRole }>;
  workspaceMembers(ownerId: string): Promise<WorkspaceMemberRecord[]>;
  addWorkspaceMember(ownerId: string, input: { userId: string; email: string; role: Exclude<WorkspaceRole, 'owner'> }): Promise<WorkspaceMemberRecord>;
  updateWorkspaceMemberRole(ownerId: string, userId: string, role: Exclude<WorkspaceRole, 'owner'>): Promise<WorkspaceMemberRecord | null>;
  removeWorkspaceMember(ownerId: string, userId: string): Promise<boolean>;
  workspaceHasData(ownerId: string): Promise<boolean>;
  close(): Promise<void>;
}

export class QuotaLockUnavailableError extends Error {
  constructor() {
    super('Quota lock is busy. Retry the request.');
    this.name = 'QuotaLockUnavailableError';
  }
}

function encryptionKey(): Buffer {
  const encoded = process.env.VPSCOPE_ENCRYPTION_KEY?.trim() ?? '';
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32) throw new Error('Set VPSCOPE_ENCRYPTION_KEY to a base64-encoded 32-byte key.');
  return key;
}

function encryptPayload(value: unknown): { iv: string; tag: string; ciphertext: string } {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') };
}

function decryptPayload<T>(document: StoredRecord): T {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(String(document.iv), 'base64'));
  decipher.setAuthTag(Buffer.from(String(document.tag), 'base64'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(String(document.ciphertext), 'base64')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(plaintext) as T;
}

function encryptSshSecrets(value: { privateKey: string; passphrase?: string }): { iv: string; tag: string; ciphertext: string } {
  return encryptPayload(value);
}

function decryptSshSecrets(document: StoredRecord): { privateKey: string; passphrase?: string } {
  return decryptPayload(document);
}

function toDocument<T extends { id: string }>(record: T): StoredRecord {
  const { id, ...fields } = record;
  return { ...fields, _id: id } as StoredRecord;
}

function fromDocument<T>(document: StoredRecord): T {
  const { _id, ownerId: _ownerId, nextCheckAt: _nextCheckAt, ...fields } = document;
  return { ...fields, id: _id } as T;
}

async function listRecords<T extends { id: string }>(collection: Collection<StoredRecord>, ownerId: string): Promise<T[]> {
  const documents = await collection.find({ ownerId }).sort({ _id: 1 }).toArray();
  return documents.map((document) => fromDocument<T>(document));
}

async function seedIfEmpty<T extends { id: string }>(collection: Collection<StoredRecord>, records: T[]): Promise<void> {
  if (records.length === 0 || await collection.countDocuments() > 0) return;
  await collection.insertMany(records.map(toDocument), { ordered: true });
}

function publicMaintenanceRecord(document: StoredRecord, now = new Date()): MaintenanceWindowRecord {
  const startsAt = String(document.startsAt ?? '');
  const endsAt = String(document.endsAt ?? '');
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  const status = start > now.getTime() ? 'scheduled' : end > now.getTime() ? 'active' : 'completed';
  return {
    id: String(document._id),
    name: String(document.name ?? ''),
    ...(typeof document.serverId === 'string' ? { serverId: document.serverId } : {}),
    serverName: String(document.serverName ?? 'Tất cả VPS'),
    startsAt,
    endsAt,
    createdAt: String(document.createdAt ?? ''),
    status,
  };
}

function publicReportRecord(document: StoredRecord): StatusReportRecord {
  return {
    id: String(document._id),
    title: String(document.title ?? ''),
    serviceName: String(document.serviceName ?? ''),
    summary: String(document.summary ?? ''),
    fromAt: String(document.fromAt ?? ''),
    toAt: String(document.toAt ?? ''),
    eventCount: Number(document.eventCount ?? 0),
    createdAt: String(document.createdAt ?? ''),
    sharePath: `/report/${String(document.token ?? '')}`,
    ...(typeof document.brandName === 'string' ? { brandName: document.brandName } : {}),
    ...(typeof document.logoUrl === 'string' ? { logoUrl: document.logoUrl } : {}),
    ...(document.pdfEnabled === true ? { pdfEnabled: true } : {}),
  };
}

async function retryMongoStartup(operation: () => Promise<unknown>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await operation();
      return;
    } catch (error) {
      if (attempt >= 3 || !(error instanceof MongoNetworkError || error instanceof MongoServerSelectionError)) {
        throw error;
      }
      const delayMs = attempt * 2000;
      logger.warn('mongodb.startup.retry', { attempt, delayMs, reason: error.name });
      await delay(delayMs);
    }
  }
}

export async function connectStore(): Promise<VpscopeStore> {
  encryptionKey();
  const uri = process.env.MONGODB_URI ?? 'mongodb://localhost:27017/igen-erp';
  const username = process.env.MONGODB_USER?.trim() || undefined;
  const password = process.env.MONGODB_PASSWORD || undefined;
  const authSource = process.env.MONGODB_AUTH_SOURCE?.trim() || 'admin';
  const databaseOverride = process.env.MONGODB_DATABASE?.trim();
  if (Boolean(username) !== Boolean(password)) {
    throw new Error('Set both MONGODB_USER and MONGODB_PASSWORD, or leave both empty.');
  }
  const mongoClient = new MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
    authSource,
    ...(username && password ? { auth: { username, password } } : {}),
  });

  try {
    await retryMongoStartup(() => mongoClient.connect());
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 18) {
      throw new Error('MongoDB authentication failed. Check credentials and authSource.');
    }
    if (error instanceof Error && error.name === 'MongoServerSelectionError') {
      throw new Error('MongoDB server selection failed. Check host, port, TLS and replica set.');
    }
    throw new Error('Could not connect to MongoDB. Check MONGODB_URI and make sure MongoDB is running.');
  }

  const database = databaseOverride ? mongoClient.db(databaseOverride) : mongoClient.db();
  const servers = database.collection<StoredRecord>('servers');
  const containers = database.collection<StoredRecord>('containers');
  const ports = database.collection<StoredRecord>('ports');
  const networks = database.collection<StoredRecord>('networks');
  const monitors = database.collection<StoredRecord>('monitors');
  const monitorResults = database.collection<StoredRecord>('monitor_results');
  const incidents = database.collection<StoredRecord>('incidents');
  const maintenanceWindows = database.collection<StoredRecord>('maintenance_windows');
  const statusReports = database.collection<StoredRecord>('status_reports');
  const reportCreations = database.collection<StoredRecord>('report_creations');
  const feedback = database.collection<StoredRecord>('feedback');
  const sshConnections = database.collection<StoredRecord>('ssh_connections');
  const alertChannels = database.collection<StoredRecord>('alert_channels');
  const alertRetries = database.collection<StoredRecord>('alert_retries');
  const legacyUsers = database.collection<StoredRecord>('users');
  const legacySessions = database.collection<StoredRecord>('sessions');
  const legacySystemMetadata = database.collection<StoredRecord>('system_metadata');
  const users = database.collection<StoredRecord>('vpscope_users');
  const sessions = database.collection<StoredRecord>('vpscope_sessions');
  const subscriptions = database.collection<StoredRecord>('subscriptions');
  const billingOrders = database.collection<StoredRecord>('vpscope_billing_orders');
  const deploymentHooks = database.collection<StoredRecord>('deployment_hooks');
  const workspaceMembers = database.collection<StoredRecord>('workspace_members');
  const systemMetadata = database.collection<StoredRecord>('vpscope_system_metadata');
  const quotaLocks = database.collection<StoredRecord>('vpscope_quota_locks');

  const legacyAccounts = await legacyUsers.find({ passwordHash: { $type: 'string' }, email: { $type: 'string' } }).toArray();
  const migratedAccounts = legacyAccounts.filter((account) => typeof account._id === 'string');
  for (const account of migratedAccounts) {
    const { _id, ...fields } = account;
    await users.updateOne({ _id: String(_id) }, { $setOnInsert: { ...fields } }, { upsert: true });
  }
  const migratedUserIds = migratedAccounts.map((account) => String(account._id));
  if (migratedUserIds.length) {
    const legacySessionsForVpscope = await legacySessions.find({ userId: { $in: migratedUserIds } }).toArray();
    for (const session of legacySessionsForVpscope) {
      const { _id, ...fields } = session;
      await sessions.updateOne({ _id: String(_id) }, { $setOnInsert: { ...fields } }, { upsert: true });
    }
  }
  const oldOwnerMarker = await legacySystemMetadata.findOne({ _id: 'legacy-owner' });
  if (oldOwnerMarker) {
    const { _id: _legacyMarkerId, ...oldMarkerFields } = oldOwnerMarker;
    await systemMetadata.updateOne(
      { _id: 'legacy-owner' },
      { $setOnInsert: oldMarkerFields },
      { upsert: true },
    );
  }

  // Avoid opening dozens of connections while building indexes on a shared server.
  const setupSteps = [
    () => users.createIndex({ email: 1 }, { unique: true }),
    () => sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    () => sessions.createIndex({ userId: 1 }),
    () => subscriptions.createIndex({ ownerId: 1 }, { unique: true }),
    () => billingOrders.createIndex({ ownerId: 1, status: 1, createdAt: -1 }),
    () => deploymentHooks.createIndex({ ownerId: 1, createdAt: -1 }),
    () => deploymentHooks.createIndex({ tokenHash: 1 }, { unique: true }),
    () => workspaceMembers.createIndex({ memberUserId: 1 }, { unique: true }),
    () => workspaceMembers.createIndex({ ownerId: 1, memberUserId: 1 }, { unique: true }),
    () => quotaLocks.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    () => servers.createIndex({ ownerId: 1, _id: 1 }),
    () => containers.createIndex({ serverId: 1 }),
    () => containers.createIndex({ ownerId: 1, serverId: 1 }),
    () => ports.createIndex({ serverId: 1 }),
    () => ports.createIndex({ ownerId: 1, serverId: 1 }),
    () => networks.createIndex({ serverId: 1 }),
    () => networks.createIndex({ ownerId: 1, serverId: 1 }),
    () => monitors.createIndex({ status: 1 }),
    () => monitors.createIndex({ ownerId: 1, status: 1 }),
    () => monitors.createIndex({ nextCheckAt: 1 }),
    () => monitorResults.createIndex({ ownerId: 1, monitorId: 1, checkedAt: -1 }),
    () => incidents.createIndex({ status: 1 }),
    () => incidents.createIndex({ ownerId: 1, status: 1 }),
    () => incidents.createIndex({ serverId: 1, containerDockerId: 1, status: 1 }),
    () => incidents.createIndex({ ownerId: 1, serverId: 1, containerDockerId: 1, status: 1 }),
    () => incidents.createIndex({ ownerId: 1, groupId: 1, startedAt: 1 }),
    () => maintenanceWindows.createIndex({ ownerId: 1, endsAt: 1, summaryClaimedAt: 1 }),
    () => maintenanceWindows.createIndex({ ownerId: 1, serverId: 1, startsAt: 1, endsAt: 1 }),
    () => statusReports.createIndex({ ownerId: 1, createdAt: -1 }),
    () => statusReports.createIndex({ token: 1 }, { unique: true }),
    () => reportCreations.createIndex({ ownerId: 1, createdAt: -1 }),
    () => feedback.createIndex({ createdAt: -1 }),
    () => feedback.createIndex({ ownerId: 1, createdAt: -1 }),
    () => feedback.createIndex({ status: 1, createdAt: -1 }),
    () => sshConnections.createIndex({ host: 1, port: 1, username: 1 }),
    () => sshConnections.createIndex({ ownerId: 1, serverId: 1 }),
    () => alertChannels.createIndex({ enabled: 1 }),
    () => alertChannels.createIndex({ ownerId: 1, createdAt: 1 }),
    () => alertRetries.createIndex({ ownerId: 1, channelId: 1, incidentId: 1 }, { unique: true }),
    () => alertRetries.createIndex({ status: 1, nextAttemptAt: 1, leaseUntil: 1 }),
    () => alertRetries.createIndex({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 }),
    () => systemMetadata.updateOne({ _id: 'legacy-owner' }, { $setOnInsert: { kind: 'legacy-owner' } }, { upsert: true }),
  ];
  for (const step of setupSteps) await retryMongoStartup(step);

  async function runWithQuotaLocks<T>(ownerIds: string[], action: () => Promise<T>): Promise<T> {
    const lockIds = [...new Set(ownerIds.filter(Boolean))].sort();
    const acquired: Array<{ ownerId: string; lockToken: string }> = [];
    try {
      for (const ownerId of lockIds) {
        const lockToken = randomUUID();
        const waitDeadline = Date.now() + 8_000;
        let hasLock = false;
        while (!hasLock && Date.now() < waitDeadline) {
          const now = new Date();
          const expiresAt = new Date(now.getTime() + 30_000);
          const expiredLock = await quotaLocks.findOneAndUpdate(
            { _id: ownerId, expiresAt: { $lte: now } },
            { $set: { lockToken, expiresAt } },
            { returnDocument: 'after' },
          );
          if (expiredLock?.lockToken === lockToken) {
            hasLock = true;
          } else {
            try {
              await quotaLocks.insertOne({ _id: ownerId, lockToken, expiresAt });
              hasLock = true;
            } catch (error) {
              if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 11000)) throw error;
            }
          }
          if (!hasLock) await new Promise((resolve) => setTimeout(resolve, 50 + Math.floor(Math.random() * 50)));
        }
        if (!hasLock) throw new QuotaLockUnavailableError();
        acquired.push({ ownerId, lockToken });
      }
      return await action();
    } finally {
      for (const lock of acquired.reverse()) {
        await quotaLocks.deleteOne({ _id: lock.ownerId, lockToken: lock.lockToken });
      }
    }
  }

  const monitorResultTtlSeconds = 120 * 24 * 60 * 60;
  const monitorResultIndexes = await monitorResults.listIndexes().toArray().catch(() => []);
  const monitorResultTtl = monitorResultIndexes.find((index) => index.name === 'checkedAt_1');
  if (monitorResultTtl && Number(monitorResultTtl.expireAfterSeconds) !== monitorResultTtlSeconds) {
    try {
      await database.command({ collMod: 'monitor_results', index: { keyPattern: { checkedAt: 1 }, expireAfterSeconds: monitorResultTtlSeconds } });
    } catch {
      await monitorResults.dropIndex('checkedAt_1').catch(() => undefined);
    }
  }
  await retryMongoStartup(() => monitorResults.createIndex({ checkedAt: 1 }, { expireAfterSeconds: monitorResultTtlSeconds }));

  const seedEnabled = process.env.VPSCOPE_SEED_DEMO === 'true'
    || (process.env.VPSCOPE_SEED_DEMO !== 'false' && process.env.NODE_ENV !== 'production');
  if (seedEnabled) {
    const demoJson = readFileSync(join(process.cwd(), 'data', 'demo.json'), 'utf8').replace(/^\uFEFF/, '');
    const demoData = JSON.parse(demoJson) as DemoData;
    await seedIfEmpty(servers, demoData.servers);
    await seedIfEmpty(containers, demoData.containers);
    await seedIfEmpty(ports, demoData.ports);
    await seedIfEmpty(networks, demoData.networks);
    await seedIfEmpty(monitors, demoData.monitors);
    await seedIfEmpty(incidents, demoData.incidents);
  }
  await monitors.updateMany({ nextCheckAt: { $exists: false } }, { $set: { nextCheckAt: new Date() } });

  const legacyOwner = await systemMetadata.findOne({ _id: 'legacy-owner', ownerId: { $type: 'string' } });
  if (legacyOwner?.ownerId) {
    const ownerId = String(legacyOwner.ownerId);
    await Promise.all([servers, containers, ports, networks, monitors, incidents, sshConnections, alertChannels].map((collection) => (
      collection.updateMany({ ownerId: { $exists: false } }, { $set: { ownerId } })
    )));
  }

  async function claimLegacyData(ownerId: string): Promise<void> {
    const claim = await systemMetadata.updateOne(
      { _id: 'legacy-owner', ownerId: { $exists: false } },
      { $set: { ownerId, claimedAt: new Date() } },
    );
    const metadata = claim.modifiedCount > 0
      ? { ownerId }
      : await systemMetadata.findOne({ _id: 'legacy-owner', ownerId });
    if (!metadata) return;
    await Promise.all([servers, containers, ports, networks, monitors, incidents, sshConnections, alertChannels].map((collection) => (
      collection.updateMany({ ownerId: { $exists: false } }, { $set: { ownerId } })
    )));
  }

  async function overview(ownerId: string): Promise<OverviewResponse> {
    const [serverCount, onlineServers, containerCount, runningContainers, allInterfacePorts, individualOpenIncidents, groupedOpenIncidents, failingMonitors] = await Promise.all([
      servers.countDocuments({ ownerId }),
      servers.countDocuments({ ownerId, status: 'online' }),
      containers.countDocuments({ ownerId }),
      containers.countDocuments({ ownerId, status: 'running' }),
      ports.countDocuments({ ownerId, bindingScope: 'All interfaces' }),
      incidents.countDocuments({ ownerId, status: 'open', $or: [{ groupId: { $exists: false } }, { groupId: null }] }),
      incidents.distinct('groupId', { ownerId, status: 'open', groupId: { $type: 'string' } }),
      monitors.countDocuments({ ownerId, status: 'failing' }),
    ]);
    const openIncidents = individualOpenIncidents + groupedOpenIncidents.length;
    return {
      totals: {
        servers: serverCount,
        onlineServers,
        runningContainers,
        containers: containerCount,
        allInterfacePorts,
        openIncidents,
        failingMonitors,
      },
      updatedAt: new Date().toISOString(),
    };
  }

  async function listContainers(ownerId: string): Promise<Array<ContainerRecord & { serverName: string }>> {
    const [containerRecords, serverRecords] = await Promise.all([
      listRecords<ContainerRecord>(containers, ownerId),
      listRecords<ServerRecord>(servers, ownerId),
    ]);
    const serverNames = new Map(serverRecords.map((server) => [server.id, server.name]));
    return containerRecords.map((container) => ({
      ...container,
      serverName: serverNames.get(container.serverId) ?? 'Unknown server',
    }));
  }

  async function replaceSnapshotRecords<T extends { id: string }>(
    collection: Collection<StoredRecord>,
    ownerId: string,
    serverId: string,
    prefix: string,
    records: T[],
  ): Promise<void> {
    const scopedRecords = records.map((record) => ({ ...record, id: `${serverId}:${prefix}:${record.id}`, ownerId, serverId }));
    if (scopedRecords.length > 0) {
      await collection.bulkWrite(scopedRecords.map((record) => ({
        replaceOne: {
          filter: { _id: record.id },
          replacement: toDocument(record),
          upsert: true,
        },
      })), { ordered: false });
      await collection.deleteMany({ ownerId, serverId, _id: { $nin: scopedRecords.map((record) => record.id) } });
    } else {
      await collection.deleteMany({ ownerId, serverId });
    }
  }

  async function insertContainerIncident(input: {
    ownerId: string;
    serverId: string;
    serverName: string;
    containerId: string;
    containerName: string;
    eventKind: 'stopped' | 'removed';
    episodeKey: string;
    detail: string;
  }): Promise<IncidentRecord | null> {
    const id = `container-event-${createHash('sha256').update(`${input.serverId}:${input.containerId}:${input.eventKind}:${input.episodeKey}`).digest('hex')}`;
    const timestamp = new Date().toISOString();
    const maintenance = await maintenanceWindows.findOne({
      ownerId: input.ownerId,
      $or: [{ serverId: input.serverId }, { serverId: { $exists: false } }],
      startsAt: { $lte: timestamp },
      endsAt: { $gt: timestamp },
    }, { sort: { startsAt: -1 } });
    const groupId = maintenance ? `maintenance:${String(maintenance._id)}` : undefined;
    const incident: IncidentRecord = {
      id,
      type: 'container',
      severity: 'critical',
      title: input.eventKind === 'stopped' ? `Container ${input.containerName} đã dừng` : `Container ${input.containerName} đã bị xóa`,
      resource: input.containerName,
      serverName: input.serverName,
      status: 'open',
      startedAt: timestamp,
      detail: input.detail,
      serverId: input.serverId,
      ...(groupId ? { groupId } : {}),
    };
    const previous = await incidents.findOne({ _id: id, ownerId: input.ownerId });
    const { _id, ...fields } = toDocument(incident);
    const metadata = { ownerId: input.ownerId, serverId: input.serverId, containerDockerId: input.containerId, eventKind: input.eventKind, dedupeKey: id, ...(groupId ? { groupId } : {}) };
    if (previous) {
      if (previous.status === 'open') return null;
      const result = await incidents.updateOne({ _id, ownerId: input.ownerId, status: 'resolved' }, {
        $set: { ...fields, ...metadata, status: 'open', startedAt: timestamp },
        $unset: { resolvedAt: '' },
      });
      return result.modifiedCount > 0 ? incident : null;
    }
    try {
      await incidents.insertOne({ _id, ...fields, ...metadata });
      return incident;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) return null;
      throw error;
    }
  }

  async function persistSnapshot(ownerId: string, serverId: string, snapshot: InfrastructureSnapshot, warning?: string, containersAvailable = true): Promise<IncidentRecord[]> {
    const server = await servers.findOne({ _id: serverId, ownerId });
    if (!server) return [];
    const serverName = String(server.name ?? 'Unknown server');
    const safeNumber = (value: number): number => Number.isFinite(value) ? Math.max(0, value) : 0;
    const memoryTotal = safeNumber(snapshot.system.memoryTotal);
    const memoryUsed = Math.min(memoryTotal, safeNumber(snapshot.system.memoryUsed));
    const timestamp = new Date().toISOString();
    const snapshotContainers = snapshot.containers.slice(0, 500).map((container) => ({
      ...container,
      id: container.dockerId ?? container.id,
      dockerId: container.dockerId ?? container.id,
      ownerId,
      serverId,
      serverName,
      lastObservedAt: timestamp,
    }));
    const snapshotPorts = snapshot.ports.slice(0, 2000).map((port) => ({ ...port, ownerId, serverId, serverName }));
    const snapshotNetworks = snapshot.networks.slice(0, 500).map((network) => ({ ...network, ownerId, serverId, serverName }));
    const newIncidents: IncidentRecord[] = [];
    if (containersAvailable) {
      const previousDocuments = await containers.find({ ownerId, serverId }).toArray();
      const previousContainers = previousDocuments.map((document) => fromDocument<ContainerRecord>(document));
      const currentById = new Map(snapshotContainers.map((container) => [container.dockerId ?? container.id, container]));
      const currentNames = new Set(snapshotContainers.map((container) => container.name.trim().replace(/^\/+/, '')));
      for (const previousContainer of previousContainers) {
        const dockerId = previousContainer.dockerId ?? previousContainer.id;
        const current = currentById.get(dockerId);
        if (!current) {
          const replacementExists = currentNames.has(previousContainer.name.trim().replace(/^\/+/, ''));
          if (replacementExists) continue;
          const incident = await insertContainerIncident({
            ownerId, serverId, serverName, containerId: dockerId, containerName: previousContainer.name,
            eventKind: 'removed', episodeKey: previousContainer.lastObservedAt ?? 'unknown',
            detail: `Container không còn xuất hiện trong lần đồng bộ VPS lúc ${timestamp}.`,
          });
          if (incident) newIncidents.push(incident);
          continue;
        }
        if (previousContainer.status === 'running' && !['running', 'paused'].includes(current.status)) {
          const incident = await insertContainerIncident({
            ownerId, serverId, serverName, containerId: dockerId, containerName: current.name,
            eventKind: 'stopped', episodeKey: `${previousContainer.lastObservedAt ?? 'unknown'}:${current.restarts}:${current.status}`,
            detail: `Container chuyển từ đang chạy sang trạng thái ${current.status}.`,
          });
          if (incident) newIncidents.push(incident);
        }
        if (current.status === 'running') {
          await incidents.updateMany(
            { ownerId, serverId, containerDockerId: dockerId, eventKind: 'stopped', status: 'open' },
            { $set: { status: 'resolved', resolvedAt: timestamp, detail: 'Container đã hoạt động trở lại.' } },
          );
        }
      }
      if (currentNames.size > 0) {
        await incidents.updateMany(
          { ownerId, serverId, eventKind: 'removed', status: 'open', resource: { $in: [...currentNames] } },
          { $set: {
            status: 'resolved',
            resolvedAt: timestamp,
            detail: 'Container đã được tạo lại với cùng tên sau khi triển khai.',
          } },
        );
      }
      await Promise.all([
        replaceSnapshotRecords(containers, ownerId, serverId, 'container', snapshotContainers),
        replaceSnapshotRecords(ports, ownerId, serverId, 'port', snapshotPorts),
        replaceSnapshotRecords(networks, ownerId, serverId, 'network', snapshotNetworks),
      ]);
    }
    const containerCount = containersAvailable ? snapshotContainers.length : await containers.countDocuments({ ownerId, serverId });
    const update: Record<string, unknown> = {
      status: 'online',
      collectorVersion: snapshot.collectorVersion.slice(0, 40),
      lastSeen: timestamp,
      os: snapshot.system.os.slice(0, 120),
      kernelVersion: snapshot.system.kernelVersion.slice(0, 120),
      cpuCores: Math.floor(safeNumber(snapshot.system.cpuCores)),
      cpu: Math.min(100, safeNumber(snapshot.system.cpu)),
      memory: memoryTotal > 0 ? Math.round(memoryUsed / memoryTotal * 100) : 0,
      memoryTotal,
      memoryUsed,
      diskTotal: safeNumber(snapshot.system.diskTotal),
      diskUsed: Math.min(safeNumber(snapshot.system.diskTotal), safeNumber(snapshot.system.diskUsed)),
      containers: containerCount,
    };
    const updateOperation = warning
      ? { $set: { ...update, connectionError: warning.slice(0, 300) } }
      : { $set: update, $unset: { connectionError: '' } };
    await servers.updateOne({ _id: serverId, ownerId }, updateOperation);
    return newIncidents;
  }

  function publicAlertChannel(document: StoredRecord): AlertChannelRecord {
    return {
      id: String(document._id),
      name: String(document.name ?? ''),
      type: document.type === 'email' ? 'email' : 'telegram',
      destination: String(document.destination ?? ''),
      enabled: document.enabled !== false,
      createdAt: String(document.createdAt ?? ''),
    };
  }

  async function listAlertChannels(ownerId: string): Promise<AlertChannelRecord[]> {
    const documents = await alertChannels.find({ ownerId }).sort({ createdAt: 1 }).toArray();
    return documents.map(publicAlertChannel);
  }

  async function listAlertChannelsForDelivery(ownerId: string): Promise<AlertChannelForDelivery[]> {
    const documents = await alertChannels.find({ ownerId, enabled: { $ne: false } }).sort({ createdAt: 1 }).toArray();
    return documents.flatMap((document) => {
      try {
        return [{ ...publicAlertChannel(document), configuration: decryptPayload<AlertChannelConfiguration>(document) }];
      } catch (error) {
        logger.error('alert.channel.decrypt.failed', error, { channelId: String(document._id) });
        return [];
      }
    });
  }

  async function readBillingSubscription(ownerId: string): Promise<BillingSubscriptionRecord> {
    const document = await subscriptions.findOne({ ownerId });
    if (!document) return { planId: 'free', status: 'free', updatedAt: new Date().toISOString() };
    return {
      planId: document.planId === 'developer' || document.planId === 'agency' || document.planId === 'pro' ? document.planId : 'free',
      status: ['pending', 'active', 'past_due', 'cancelled'].includes(String(document.status)) ? document.status as BillingSubscriptionRecord['status'] : 'free',
      ...(document.provider === 'momo' || document.provider === 'payos' ? { provider: document.provider } : {}),
      ...(typeof document.providerSubscriptionId === 'string' ? { providerSubscriptionId: document.providerSubscriptionId } : {}),
      ...(typeof document.currentPeriodStart === 'string' ? { currentPeriodStart: document.currentPeriodStart } : {}),
      ...(typeof document.currentPeriodEnd === 'string' ? { currentPeriodEnd: document.currentPeriodEnd } : {}),
      ...(typeof document.lastPaymentAt === 'string' ? { lastPaymentAt: document.lastPaymentAt } : {}),
      ...(typeof document.paymentMethodLabel === 'string' ? { paymentMethodLabel: document.paymentMethodLabel } : {}),
      cancelAtPeriodEnd: document.cancelAtPeriodEnd === true,
      updatedAt: String(document.updatedAt ?? new Date().toISOString()),
    };
  }

  return {
    async health() {
      await database.command({ ping: 1 });
    },
    async withQuotaLock(ownerId, action) {
      return runWithQuotaLocks([ownerId], action);
    },
    async withQuotaLocks(ownerIds, action) {
      return runWithQuotaLocks(ownerIds, action);
    },
    async billingSubscription(ownerId) {
      return readBillingSubscription(ownerId);
    },
    async billingUsage(ownerId) {
      const monthStart = new Date();
      monthStart.setUTCDate(1);
      monthStart.setUTCHours(0, 0, 0, 0);
      const now = new Date().toISOString();
      while (true) {
        const legacyReports = await statusReports.find({ ownerId, quotaTracked: { $ne: true } }, { projection: { _id: 1, createdAt: 1 } }).limit(100).toArray();
        if (!legacyReports.length) break;
        for (const report of legacyReports) {
          const reportId = String(report._id);
          await reportCreations.updateOne({ _id: `report:${reportId}` }, { $setOnInsert: {
            ownerId, reportId, createdAt: String(report.createdAt ?? new Date().toISOString()),
          } }, { upsert: true });
          await statusReports.updateOne({ _id: report._id, ownerId }, { $set: { quotaTracked: true } });
        }
      }
      await reportCreations.deleteMany({ ownerId, createdAt: { $lt: monthStart.toISOString() } });
      const [serverCount, monitorCount, alertCount, maintenanceCount, reportCount, hookCount, memberCount] = await Promise.all([
        servers.countDocuments({ ownerId }),
        monitors.countDocuments({ ownerId }),
        alertChannels.countDocuments({ ownerId }),
        maintenanceWindows.countDocuments({ ownerId, status: { $ne: 'completed' }, endsAt: { $gt: now } }),
        reportCreations.countDocuments({ ownerId, createdAt: { $gte: monthStart.toISOString() } }),
        deploymentHooks.countDocuments({ ownerId, enabled: { $ne: false } }),
        workspaceMembers.countDocuments({ ownerId, status: 'active' }),
      ]);
      return { servers: serverCount, monitors: monitorCount, alertChannels: alertCount, activeMaintenanceWindows: maintenanceCount, reportsThisMonth: reportCount, seats: memberCount + 1, deployHooks: hookCount };
    },
    async saveBillingSubscription(ownerId, subscription) {
      await subscriptions.updateOne({ ownerId }, { $set: { ...subscription, ownerId } }, { upsert: true });
    },
    async billingOrder(ownerId, orderId) {
      const document = await billingOrders.findOne({ _id: orderId, ownerId });
      if (!document || !['pending', 'paid', 'failed', 'cancelled'].includes(String(document.status))) return null;
      return {
        id: String(document._id),
        planId: document.planId === 'agency' || document.planId === 'pro' ? document.planId : 'developer',
        status: document.status as BillingOrderRecord['status'],
        ...(typeof document.amount === 'number' ? { amount: document.amount } : {}),
        ...(typeof document.requestId === 'string' ? { requestId: document.requestId } : {}),
        ...(typeof document.tokenRequestId === 'string' ? { tokenRequestId: document.tokenRequestId } : {}),
        createdAt: String(document.createdAt ?? ''),
        updatedAt: String(document.updatedAt ?? ''),
      };
    },
    async pendingBillingOrder(ownerId, newerThan) {
      const document = await billingOrders.findOne({ ownerId, status: 'pending', createdAt: { $gte: newerThan } }, { sort: { createdAt: -1 } });
      if (!document) return null;
      return {
        id: String(document._id),
        planId: document.planId === 'agency' || document.planId === 'pro' ? document.planId : 'developer',
        status: 'pending',
        ...(typeof document.amount === 'number' ? { amount: document.amount } : {}),
        createdAt: String(document.createdAt ?? ''),
        updatedAt: String(document.updatedAt ?? ''),
        ...(typeof document.payUrl === 'string' ? { payUrl: document.payUrl } : {}),
      };
    },
    async createBillingOrder(ownerId, input) {
      const now = new Date().toISOString();
      await billingOrders.insertOne({
        _id: input.id, ownerId, planId: input.planId, amount: input.amount,
        requestId: input.requestId, tokenRequestId: input.tokenRequestId,
        status: 'pending', createdAt: now, updatedAt: now,
      });
      return { id: input.id, planId: input.planId, status: 'pending', createdAt: now, updatedAt: now };
    },
    async setBillingOrderPayUrl(ownerId, orderId, payUrl) {
      const result = await billingOrders.updateOne({ _id: orderId, ownerId, status: 'pending' }, { $set: { payUrl, updatedAt: new Date().toISOString() } });
      return result.matchedCount > 0;
    },
    async failBillingOrder(ownerId, orderId, at) {
      const result = await billingOrders.updateOne({ _id: orderId, ownerId, status: 'pending' }, { $set: { status: 'failed', updatedAt: at } });
      return result.modifiedCount > 0;
    },
    async completeMomoCheckout(ownerId, orderId, input) {
      const order = await billingOrders.findOne({ _id: orderId, ownerId });
      if (!order) return false;
      if (order.status === 'paid') return true;
      if (order.status !== 'pending' || (order.planId !== 'developer' && order.planId !== 'agency' && order.planId !== 'pro')) return false;
      const current = await subscriptions.findOne({ ownerId });
      if (current?.status === 'active' && current.cancelAtPeriodEnd !== true
        && typeof current.currentPeriodEnd === 'string' && current.currentPeriodEnd > input.startedAt) return false;
      const anchorDay = new Date(input.startedAt).getUTCDate();
      await subscriptions.updateOne({ ownerId }, { $set: {
        ownerId,
        planId: order.planId,
        status: 'active',
        provider: 'momo',
        providerSubscriptionId: input.token.initialOrderId,
        billingOrderId: orderId,
        paymentToken: encryptPayload(input.token),
        currentPeriodStart: input.startedAt,
        currentPeriodEnd: input.endsAt,
        renewalAnchorDay: anchorDay,
        lastPaymentAt: input.startedAt,
        lastProviderTransactionId: input.transactionId,
        ...(input.token.userAlias ? { paymentMethodLabel: `MoMo · ${input.token.userAlias}` } : { paymentMethodLabel: 'MoMo' }),
        cancelAtPeriodEnd: false,
        updatedAt: input.startedAt,
      }, $unset: { renewalLeaseId: '', renewalLeaseUntil: '', lastPaymentFailureReason: '' } }, { upsert: true });
      await billingOrders.updateOne({ _id: orderId, ownerId, status: 'pending' }, { $set: { status: 'paid', transactionId: input.transactionId, updatedAt: input.startedAt } });
      return true;
    },
    async momoSubscription(ownerId) {
      const document = await subscriptions.findOne({ ownerId, provider: 'momo', paymentToken: { $exists: true } });
      if (!document) return null;
      try {
        return {
          subscription: await readBillingSubscription(ownerId),
          token: decryptPayload<MomoRecurringToken>(document.paymentToken as StoredRecord),
          ...(typeof document.renewalLeaseId === 'string' ? { renewalLeaseId: document.renewalLeaseId } : {}),
        };
      } catch (error) {
        logger.error('billing.momo.token.decrypt.failed', error, { ownerId });
        return null;
      }
    },
    async claimDueMomoSubscriptions(now, limit) {
      const claimed: Array<{ ownerId: string; planId: 'developer' | 'agency' | 'pro'; periodEnd: string; anchorDay: number; attemptCount: number; leaseId: string; token: MomoRecurringToken }> = [];
      const nowIso = now.toISOString();
      for (let index = 0; index < Math.max(0, Math.min(limit, 25)); index += 1) {
        const leaseId = randomUUID();
        const document = await subscriptions.findOneAndUpdate({
          provider: 'momo', status: { $in: ['active', 'past_due'] }, cancelAtPeriodEnd: { $ne: true },
          currentPeriodEnd: { $lte: nowIso }, paymentToken: { $exists: true },
          $or: [{ renewalLeaseUntil: { $exists: false } }, { renewalLeaseUntil: { $lte: nowIso } }],
        }, { $set: { renewalLeaseId: leaseId, renewalLeaseUntil: new Date(now.getTime() + 90_000).toISOString() } }, {
          sort: { currentPeriodEnd: 1 }, returnDocument: 'after',
        });
        if (!document) break;
        const ownerId = String(document.ownerId ?? '');
        const planId = document.planId === 'developer' || document.planId === 'agency' || document.planId === 'pro' ? document.planId : null;
        try {
          if (!ownerId || !planId || typeof document.currentPeriodEnd !== 'string') throw new Error('Subscription record is incomplete.');
          const token = decryptPayload<MomoRecurringToken>(document.paymentToken as StoredRecord);
          claimed.push({
            ownerId, planId, periodEnd: document.currentPeriodEnd,
            anchorDay: Number.isInteger(document.renewalAnchorDay) ? Number(document.renewalAnchorDay) : new Date(document.currentPeriodEnd).getUTCDate(),
            attemptCount: Number.isInteger(document.renewalAttemptCount) ? Number(document.renewalAttemptCount) : 0,
            leaseId, token,
          });
        } catch (error) {
          logger.error('billing.momo.renewal.claim.failed', error, { ownerId });
          await subscriptions.updateOne({ ownerId, renewalLeaseId: leaseId }, {
            $set: {
              status: 'past_due', lastPaymentFailureReason: 'token_unavailable', lastPaymentAttemptAt: nowIso,
              renewalLeaseUntil: new Date(now.getTime() + 24 * 60 * 60_000).toISOString(), updatedAt: nowIso,
            },
            $inc: { renewalAttemptCount: 1 },
          });
        }
      }
      return claimed;
    },
    async releaseMomoRenewal(ownerId, leaseId, retryAt) {
      await subscriptions.updateOne({ ownerId, provider: 'momo', renewalLeaseId: leaseId }, { $set: { renewalLeaseUntil: retryAt } });
    },
    async completeMomoRenewal(ownerId, leaseId, input) {
      if (input.success && (!input.nextStart || !input.nextEnd)) return false;
      const update = input.success
        ? { $set: {
          status: 'active', currentPeriodStart: input.nextStart!, currentPeriodEnd: input.nextEnd!,
          lastPaymentAt: input.failedAt, lastProviderTransactionId: input.transactionId ?? '', updatedAt: input.failedAt,
        }, $unset: { renewalLeaseId: '', renewalLeaseUntil: '', lastPaymentFailureReason: '', renewalAttemptCount: '' } }
        : { $set: {
          status: 'past_due', lastPaymentFailureReason: 'renewal_failed', lastPaymentAttemptAt: input.failedAt,
          renewalLeaseUntil: input.retryAt ?? new Date(Date.parse(input.failedAt) + 60 * 60_000).toISOString(),
          updatedAt: input.failedAt,
        }, $inc: { renewalAttemptCount: 1 } };
      const result = await subscriptions.updateOne({ ownerId, provider: 'momo', status: { $in: ['active', 'past_due'] }, renewalLeaseId: leaseId, cancelAtPeriodEnd: { $ne: true } }, update);
      return result.modifiedCount > 0;
    },
    async cancelMomoSubscription(ownerId, at) {
      const result = await subscriptions.updateOne({ ownerId, provider: 'momo', status: { $in: ['active', 'past_due'] }, cancelAtPeriodEnd: { $ne: true } }, {
        $set: { cancelAtPeriodEnd: true, updatedAt: at },
        $unset: { renewalLeaseId: '', renewalLeaseUntil: '' },
      });
      return result.modifiedCount > 0;
    },
    async updateMomoAuthorization(ownerId, orderId, action, at) {
      const current = await subscriptions.findOne({ ownerId, provider: 'momo', providerSubscriptionId: orderId });
      if (!current) return false;
      const paidThrough = typeof current.currentPeriodEnd === 'string' && current.currentPeriodEnd > at;
      const update = action === 'pause' || action === 'lock'
        ? { $set: { status: 'past_due', cancelAtPeriodEnd: false, providerAuthorizationAction: action, updatedAt: at } }
        : paidThrough
          ? { $set: { cancelAtPeriodEnd: true, providerAuthorizationAction: action, updatedAt: at } }
          : { $set: { status: 'cancelled', cancelAtPeriodEnd: false, providerAuthorizationAction: action, updatedAt: at } };
      await subscriptions.updateOne({ ownerId, provider: 'momo', providerSubscriptionId: orderId }, { ...update, $unset: { renewalLeaseId: '', renewalLeaseUntil: '' } });
      return true;
    },
    async deploymentHooks(ownerId) {
      const [documents, serverRecords] = await Promise.all([
        deploymentHooks.find({ ownerId }).sort({ createdAt: -1 }).limit(100).toArray(),
        listRecords<ServerRecord>(servers, ownerId),
      ]);
      const serverNames = new Map(serverRecords.map((server) => [server.id, server.name]));
      return documents.map((document) => ({
        id: String(document._id),
        name: String(document.name ?? ''),
        ...(typeof document.serverId === 'string' ? { serverId: document.serverId, serverName: serverNames.get(document.serverId) ?? 'VPS đã xóa' } : {}),
        enabled: document.enabled !== false,
        createdAt: String(document.createdAt ?? ''),
        ...(typeof document.lastTriggeredAt === 'string' ? { lastTriggeredAt: document.lastTriggeredAt } : {}),
      }));
    },
    async createDeploymentHook(ownerId, input) {
      const record: DeploymentHookRecord = {
        id: randomUUID(), name: input.name.slice(0, 80),
        ...(input.serverId ? { serverId: input.serverId } : {}), enabled: true, createdAt: new Date().toISOString(),
      };
      await deploymentHooks.insertOne({ ...toDocument(record), ownerId, tokenHash: input.tokenHash });
      return record;
    },
    async deploymentHookForToken(id, tokenHash) {
      const document = await deploymentHooks.findOne({ _id: id, tokenHash, enabled: { $ne: false } });
      if (!document || typeof document.ownerId !== 'string') return null;
      const record: DeploymentHookRecord = {
        id, name: String(document.name ?? ''),
        ...(typeof document.serverId === 'string' ? { serverId: document.serverId } : {}),
        enabled: true, createdAt: String(document.createdAt ?? ''),
        ...(typeof document.lastTriggeredAt === 'string' ? { lastTriggeredAt: document.lastTriggeredAt } : {}),
      };
      return { ownerId: document.ownerId, hook: record };
    },
    async touchDeploymentHook(ownerId, id, at) {
      const result = await deploymentHooks.updateOne({ _id: id, ownerId, enabled: { $ne: false } }, { $set: { lastTriggeredAt: at } });
      return result.modifiedCount > 0;
    },
    async deleteDeploymentHook(ownerId, id) {
      const result = await deploymentHooks.deleteOne({ _id: id, ownerId });
      return result.deletedCount > 0;
    },
    async workspaceContext(userId) {
      const membership = await workspaceMembers.findOne({ memberUserId: userId, status: 'active' }, { projection: { ownerId: 1, role: 1 } });
      const role = ['admin', 'member', 'viewer'].includes(String(membership?.role)) ? membership!.role as WorkspaceRole : 'owner';
      return { ownerId: typeof membership?.ownerId === 'string' ? membership.ownerId : userId, role };
    },
    async workspaceMembers(ownerId) {
      const [owner, members] = await Promise.all([
        users.findOne({ _id: ownerId }, { projection: { email: 1, createdAt: 1 } }),
        workspaceMembers.find({ ownerId, status: 'active' }).sort({ createdAt: 1 }).toArray(),
      ]);
      return [
        ...(owner ? [{ id: ownerId, email: String(owner.email ?? ''), role: 'owner' as const, status: 'active' as const, createdAt: String(owner.createdAt ?? '') }] : []),
        ...members.map((member) => ({
          id: String(member.memberUserId), email: String(member.email ?? ''),
          role: ['admin', 'member', 'viewer'].includes(String(member.role)) ? member.role as WorkspaceRole : 'viewer',
          status: 'active' as const, createdAt: String(member.createdAt ?? ''),
        })),
      ];
    },
    async addWorkspaceMember(ownerId, input) {
      const record: WorkspaceMemberRecord = {
        id: input.userId, email: input.email, role: input.role, status: 'active', createdAt: new Date().toISOString(),
      };
      await workspaceMembers.insertOne({ ...toDocument(record), ownerId, memberUserId: input.userId });
      return record;
    },
    async updateWorkspaceMemberRole(ownerId, userId, role) {
      const result = await workspaceMembers.updateOne({ ownerId, memberUserId: userId }, { $set: { role } });
      if (!result.matchedCount) return null;
      const document = await workspaceMembers.findOne({ ownerId, memberUserId: userId });
      return document ? { id: userId, email: String(document.email ?? ''), role, status: 'active', createdAt: String(document.createdAt ?? '') } : null;
    },
    async removeWorkspaceMember(ownerId, userId) {
      const result = await workspaceMembers.deleteOne({ ownerId, memberUserId: userId });
      return result.deletedCount > 0;
    },
    async workspaceHasData(ownerId) {
      const collections = [servers, containers, ports, networks, monitors, monitorResults, incidents, maintenanceWindows, statusReports, feedback, sshConnections, alertChannels, deploymentHooks, alertRetries];
      const counts = await Promise.all(collections.map((collection) => collection.countDocuments({ ownerId }, { limit: 1 })));
      return counts.some((count) => count > 0);
    },
    async registerAccount(input) {
      const userId = randomUUID();
      const createdAt = new Date().toISOString();
      const userDocument = { _id: userId, email: input.email, passwordHash: input.passwordHash, createdAt };
      await users.insertOne(userDocument);
      await claimLegacyData(userId);
      return { id: userId, email: input.email, createdAt, isAdmin: isAdminEmail(input.email) };
    },
    async accountByEmail(email) {
      const document = await users.findOne({ email });
      if (!document) return null;
      return {
        user: { id: String(document._id), email: String(document.email), createdAt: String(document.createdAt), isAdmin: isAdminEmail(String(document.email)) },
        passwordHash: String(document.passwordHash ?? ''),
      };
    },
    async createSession(userId, tokenHash, expiresAt) {
      await sessions.insertOne({ _id: tokenHash, userId, expiresAt });
    },
    async sessionUser(tokenHash) {
      const session = await sessions.findOne({ _id: tokenHash, expiresAt: { $gt: new Date() } });
      if (!session) return null;
      const document = await users.findOne({ _id: String(session.userId) });
      return document ? { id: String(document._id), email: String(document.email), createdAt: String(document.createdAt), isAdmin: isAdminEmail(String(document.email)) } : null;
    },
    async deleteSession(tokenHash) {
      await sessions.deleteOne({ _id: tokenHash });
    },
    overview,
    servers: (ownerId) => listRecords<ServerRecord>(servers, ownerId),
    containers: listContainers,
    async containerBelongsToServer(ownerId, serverId, dockerId) {
      return Boolean(await containers.findOne({ ownerId, serverId, dockerId }, { projection: { _id: 1 } }));
    },
    async networkBelongsToServer(ownerId, serverId, networkId) {
      return Boolean(await networks.findOne({ ownerId, serverId, networkId }, { projection: { _id: 1 } }));
    },
    async forgetContainer(ownerId, serverId, dockerId) {
      const container = await containers.findOne({ ownerId, serverId, dockerId });
      if (!container) return false;
      const name = String(container.name ?? '');
      const relatedNetworks = name ? await networks.find({ ownerId, serverId, containers: name }).toArray() : [];
      await Promise.all([
        containers.deleteOne({ _id: container._id }),
        ...(name ? [ports.deleteMany({ ownerId, serverId, container: name })] : []),
        ...relatedNetworks.map((network) => networks.updateOne(
          { _id: network._id },
          { $set: { containers: (Array.isArray(network.containers) ? network.containers : []).filter((entry: unknown) => entry !== name) } },
        )),
      ]);
      return true;
    },
    async forgetNetwork(ownerId, serverId, networkId) {
      const network = await networks.findOne({ ownerId, serverId, networkId });
      if (!network) return false;
      const name = String(network.name ?? '');
      const relatedContainers = name ? await containers.find({ ownerId, serverId, networks: name }).toArray() : [];
      await Promise.all([
        networks.deleteOne({ _id: network._id }),
        ...relatedContainers.map((container) => containers.updateOne(
          { _id: container._id },
          { $set: { networks: (Array.isArray(container.networks) ? container.networks : []).filter((entry: unknown) => entry !== name) } },
        )),
      ]);
      return true;
    },
    async deleteServer(ownerId, id) {
      const result = await servers.deleteOne({ _id: id, ownerId });
      if (result.deletedCount === 0) return false;
      await Promise.all([
        sshConnections.deleteMany({ ownerId, serverId: id }),
        containers.deleteMany({ ownerId, serverId: id }),
        ports.deleteMany({ ownerId, serverId: id }),
        networks.deleteMany({ ownerId, serverId: id }),
        incidents.deleteMany({ ownerId, serverId: id }),
      ]);
      return true;
    },
    ports: (ownerId) => listRecords<PortRecord>(ports, ownerId),
    networks: (ownerId) => listRecords<NetworkRecord>(networks, ownerId),
    monitors: (ownerId) => listRecords<MonitorRecord>(monitors, ownerId),
    async claimDueMonitors(now, limit) {
      const candidates = await monitors.find({ ownerId: { $type: 'string' }, nextCheckAt: { $lte: now } })
        .sort({ nextCheckAt: 1 }).limit(Math.max(1, Math.min(limit, 500))).toArray();
      const claimed: Array<MonitorRecord & { ownerId: string }> = [];
      const leaseUntil = new Date(now.getTime() + 30_000);
      for (const document of candidates) {
        const ownerId = String(document.ownerId ?? '');
        const result = await monitors.updateOne(
          { _id: document._id, ownerId, nextCheckAt: document.nextCheckAt },
          { $set: { nextCheckAt: leaseUntil } },
        );
        if (result.modifiedCount > 0) claimed.push({ ...fromDocument<MonitorRecord>(document), ownerId });
      }
      return claimed;
    },
    async recordMonitorCheck(ownerId, monitorId, result) {
      const monitor = await monitors.findOne({ _id: monitorId, ownerId });
      if (!monitor) return null;
      const checkedAt = new Date(result.checkedAt);
      const interval = Math.max(15, Math.min(86_400, Number(monitor.interval) || 60));
      await Promise.all([
        monitors.updateOne({ _id: monitorId, ownerId }, { $set: {
          status: result.status,
          responseTime: result.responseTime,
          lastChecked: result.checkedAt,
          lastError: result.errorMessage,
          nextCheckAt: new Date(checkedAt.getTime() + interval * 1000),
        } }),
        monitorResults.insertOne({
          _id: randomUUID(), ownerId, monitorId, status: result.status,
          responseTime: result.responseTime, errorMessage: result.errorMessage,
          checkedAt,
        }),
      ]);
      if (result.status === 'up') {
        if (monitor.status === 'failing') {
          await incidents.updateMany({ ownerId, monitorId, type: 'monitor', status: 'open' }, { $set: {
            status: 'resolved', resolvedAt: result.checkedAt, detail: 'Dịch vụ đã phản hồi bình thường trở lại.',
          } });
        }
        return null;
      }
      if (monitor.status === 'failing') return null;
      const incidentId = `monitor-event-${createHash('sha256').update(`${ownerId}:${monitorId}:${result.checkedAt}`).digest('hex')}`;
      const incident: IncidentRecord = {
        id: incidentId,
        type: 'monitor',
        severity: 'high',
        title: `Giám sát ${String(monitor.name ?? 'dịch vụ')} đang lỗi`,
        resource: String(monitor.name ?? monitor.target ?? 'Dịch vụ'),
        serverName: 'Giám sát dịch vụ',
        status: 'open',
        startedAt: result.checkedAt,
        detail: result.errorMessage ?? 'Đích giám sát không phản hồi.',
        monitorId,
      };
      try {
        await incidents.insertOne({ ...toDocument(incident), ownerId, monitorId });
        return incident;
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) return null;
        throw error;
      }
    },
    async monitorResults(ownerId, monitorId, retentionDays = 30) {
      if (!await monitors.findOne({ _id: monitorId, ownerId }, { projection: { _id: 1 } })) return [];
      const cutoff = new Date(Date.now() - Math.max(1, Math.min(90, retentionDays)) * 24 * 60 * 60_000);
      const documents = await monitorResults.find({ ownerId, monitorId, checkedAt: { $gte: cutoff } }).sort({ checkedAt: -1 }).limit(100).toArray();
      return documents.map((document) => ({
        id: String(document._id),
        monitorId,
        status: document.status === 'up' ? 'up' : 'failing',
        responseTime: typeof document.responseTime === 'number' ? document.responseTime : null,
        errorMessage: typeof document.errorMessage === 'string' ? document.errorMessage : null,
        checkedAt: document.checkedAt instanceof Date ? document.checkedAt.toISOString() : String(document.checkedAt ?? ''),
      }));
    },
    async deleteMonitor(ownerId, monitorId) {
      const result = await monitors.deleteOne({ _id: monitorId, ownerId });
      if (!result.deletedCount) return false;
      await monitorResults.deleteMany({ ownerId, monitorId });
      return true;
    },
    incidents: (ownerId) => listRecords<IncidentRecord>(incidents, ownerId),
    async maintenanceWindows(ownerId) {
      const records = await maintenanceWindows.find({ ownerId }).sort({ startsAt: -1 }).limit(100).toArray();
      return records.map((document) => publicMaintenanceRecord(document));
    },
    async createMaintenanceWindow(ownerId, input) {
      const id = randomUUID();
      const server = input.serverId ? await servers.findOne({ _id: input.serverId, ownerId }, { projection: { name: 1 } }) : null;
      const record = {
        id,
        name: input.name.slice(0, 100),
        ...(input.serverId ? { serverId: input.serverId } : {}),
        serverName: server ? String(server.name ?? 'VPS') : 'Tất cả VPS',
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        createdAt: new Date().toISOString(),
      };
      await maintenanceWindows.insertOne({ ...toDocument(record), ownerId });
      return publicMaintenanceRecord({ ...toDocument(record), ownerId });
    },
    async claimDueMaintenanceWindows(now, limit) {
      const claimed: Array<MaintenanceWindowRecord & { ownerId: string }> = [];
      const nowIso = now.toISOString();
      for (let index = 0; index < Math.max(0, Math.min(limit, 100)); index += 1) {
        const document = await maintenanceWindows.findOneAndUpdate(
          { endsAt: { $lte: nowIso }, summaryClaimedAt: { $exists: false } },
          { $set: { summaryClaimedAt: nowIso } },
          { sort: { endsAt: 1 }, returnDocument: 'after' },
        );
        if (!document) break;
        claimed.push({ ...publicMaintenanceRecord(document, now), ownerId: String(document.ownerId ?? '') });
      }
      return claimed;
    },
    async createMaintenanceSummary(ownerId, maintenanceWindowId) {
      const id = `maintenance-summary-${maintenanceWindowId}`;
      const existing = await incidents.findOne({ _id: id, ownerId });
      if (existing) return fromDocument<IncidentRecord>(existing);
      const window = await maintenanceWindows.findOne({ _id: maintenanceWindowId, ownerId });
      if (!window) return null;
      const groupId = `maintenance:${maintenanceWindowId}`;
      const related = await incidents.find({ ownerId, groupId, type: 'container' }).sort({ startedAt: 1 }).limit(300).toArray();
      if (!related.length) return null;
      const openCount = related.filter((incident) => incident.status === 'open').length;
      const affected = [...new Set(related.map((incident) => String(incident.resource ?? 'container')))].slice(0, 12);
      const incident: IncidentRecord = {
        id,
        type: 'maintenance-summary',
        severity: openCount ? 'high' : 'info',
        title: `${String(window.name ?? 'Bảo trì')} kết thúc · ${related.length} thay đổi container`,
        resource: String(window.name ?? 'Bảo trì'),
        serverName: String(window.serverName ?? 'Tất cả VPS'),
        status: openCount ? 'open' : 'resolved',
        startedAt: String(window.endsAt ?? new Date().toISOString()),
        ...(openCount ? {} : { resolvedAt: String(window.endsAt ?? new Date().toISOString()) }),
        detail: `Trong đợt bảo trì ghi nhận ${related.length} sự cố container; ${related.length - openCount} đã được xử lý${openCount ? `, còn ${openCount} đang mở` : ''}. Tài nguyên: ${affected.join(', ')}${related.length > affected.length ? ', …' : ''}.`,
        ...(typeof window.serverId === 'string' ? { serverId: window.serverId } : {}),
        groupId,
        groupEventCount: related.length,
      };
      try {
        await incidents.insertOne({ ...toDocument(incident), ownerId, groupId, maintenanceWindowId });
        return incident;
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
          const duplicate = await incidents.findOne({ _id: id, ownerId });
          return duplicate ? fromDocument<IncidentRecord>(duplicate) : null;
        }
        throw error;
      }
    },
    async deleteMaintenanceWindow(ownerId, id) {
      const result = await maintenanceWindows.deleteOne({ ownerId, _id: id, startsAt: { $gt: new Date().toISOString() } });
      return result.deletedCount > 0;
    },
    async endMaintenanceWindow(ownerId, id, now) {
      const result = await maintenanceWindows.updateOne(
        { ownerId, _id: id, startsAt: { $lte: now }, endsAt: { $gt: now } },
        { $set: { endsAt: now } },
      );
      if (!result.matchedCount) return null;
      const document = await maintenanceWindows.findOne({ ownerId, _id: id });
      return document ? publicMaintenanceRecord(document, new Date(now)) : null;
    },
    async statusReports(ownerId) {
      const records = await statusReports.find({ ownerId }).sort({ createdAt: -1 }).limit(100).toArray();
      return records.map(publicReportRecord);
    },
    async createStatusReport(ownerId, input) {
      const id = randomUUID();
      const token = randomBytes(32).toString('base64url');
      const query: Record<string, unknown> = { ownerId, startedAt: { $gte: input.fromAt, $lte: input.toAt } };
      if (input.serverId) query.serverId = input.serverId;
      const sourceIncidents = await incidents.find(query).sort({ startedAt: 1 }).limit(300).toArray();
      const events: StatusReportTimelineItem[] = [];
      const includedGroups = new Set<string>();
      for (const document of sourceIncidents) {
        const type = String(document.type ?? '');
        const groupId = typeof document.groupId === 'string' ? document.groupId : '';
        if (groupId.startsWith('maintenance:')) {
          if (includedGroups.has(groupId)) continue;
          includedGroups.add(groupId);
          const grouped = sourceIncidents.filter((entry) => entry.groupId === groupId);
          const summary = grouped.find((entry) => entry.type === 'maintenance-summary');
          const childEvents = grouped.filter((entry) => entry.type !== 'maintenance-summary');
          const groupEventCount = Number(summary?.groupEventCount ?? childEvents.length);
          events.push({
            startedAt: String(summary?.startedAt ?? childEvents[0]?.startedAt ?? document.startedAt ?? ''),
            title: `Đợt bảo trì ghi nhận ${groupEventCount} thay đổi container`,
            status: summary?.status === 'open' || childEvents.some((entry) => entry.status === 'open') ? 'open' : 'resolved',
            severity: summary ? String(summary.severity ?? 'low') : 'low',
          });
          continue;
        }
        if (type === 'maintenance-summary') continue;
        const title = type === 'monitor' ? 'Dịch vụ được giám sát không phản hồi'
          : type === 'container' ? 'Container gặp sự cố'
            : type === 'ssh' ? 'Máy chủ mất kết nối' : 'Sự cố hạ tầng được ghi nhận';
        events.push({
          startedAt: String(document.startedAt ?? ''),
          title,
          status: document.status === 'resolved' ? 'resolved' : 'open',
          severity: String(document.severity ?? 'low'),
        });
      }
      const record = {
        id,
        token,
        ownerId,
        title: input.title.slice(0, 120),
        serviceName: input.serviceName.slice(0, 120),
        summary: input.summary.slice(0, 3000),
        fromAt: input.fromAt,
        toAt: input.toAt,
        eventCount: events.length,
        events,
        ...(input.brandName ? { brandName: input.brandName.slice(0, 80) } : {}),
        ...(input.logoUrl ? { logoUrl: input.logoUrl.slice(0, 2048) } : {}),
        pdfEnabled: input.pdfEnabled === true,
        quotaTracked: true,
        createdAt: new Date().toISOString(),
      };
      await reportCreations.insertOne({ _id: `report:${id}`, ownerId, reportId: id, createdAt: record.createdAt });
      await statusReports.insertOne({ ...toDocument({ ...record, ownerId }), events });
      return publicReportRecord({ ...toDocument({ ...record, ownerId }), events });
    },
    async publicStatusReport(token) {
      const document = await statusReports.findOne({ token });
      if (!document) return null;
      return {
        title: String(document.title ?? ''),
        serviceName: String(document.serviceName ?? ''),
        summary: String(document.summary ?? ''),
        fromAt: String(document.fromAt ?? ''),
        toAt: String(document.toAt ?? ''),
        eventCount: Number(document.eventCount ?? 0),
        createdAt: String(document.createdAt ?? ''),
        events: Array.isArray(document.events) ? document.events as StatusReportTimelineItem[] : [],
        ...(typeof document.brandName === 'string' ? { brandName: document.brandName } : {}),
        ...(typeof document.logoUrl === 'string' ? { logoUrl: document.logoUrl } : {}),
        ...(document.pdfEnabled === true ? { pdfEnabled: true } : {}),
      };
    },
    async deleteStatusReport(ownerId, id) {
      const result = await statusReports.deleteOne({ ownerId, _id: id });
      return result.deletedCount > 0;
    },
    async createFeedback(input) {
      const now = new Date().toISOString();
      const record: FeedbackRecord = {
        id: randomUUID(),
        kind: input.kind,
        title: input.title,
        description: input.description,
        page: input.page,
        userEmail: input.userEmail,
        status: 'new',
        createdAt: now,
        updatedAt: now,
      };
      await feedback.insertOne({ ...toDocument(record), ownerId: input.ownerId });
      return record;
    },
    async feedbackInbox(limit) {
      const records = await feedback.find().sort({ createdAt: -1 }).limit(Math.max(1, Math.min(500, limit))).toArray();
      return records.map((document) => fromDocument<FeedbackRecord>(document));
    },
    async updateFeedbackStatus(id, status) {
      const result = await feedback.updateOne({ _id: id }, { $set: { status, updatedAt: new Date().toISOString() } });
      if (!result.matchedCount) return null;
      const document = await feedback.findOne({ _id: id });
      return document ? fromDocument<FeedbackRecord>(document) : null;
    },
    alertChannels: listAlertChannels,
    alertChannelsForDelivery: listAlertChannelsForDelivery,
    async alertChannelForDelivery(ownerId, channelId) {
      const document = await alertChannels.findOne({ _id: channelId, ownerId, enabled: { $ne: false } });
      if (!document) return null;
      try {
        return { ...publicAlertChannel(document), configuration: decryptPayload<AlertChannelConfiguration>(document) };
      } catch (error) {
        logger.error('alert.channel.decrypt.failed', error, { channelId });
        return null;
      }
    },
    async incident(ownerId, incidentId) {
      const document = await incidents.findOne({ _id: incidentId, ownerId });
      return document ? fromDocument<IncidentRecord>(document) : null;
    },
    async scheduleAlertRetries(ownerId, channelId, incidentIds) {
      if (!incidentIds.length) return;
      const channel = await alertChannels.findOne({ _id: channelId, ownerId, enabled: { $ne: false } }, { projection: { _id: 1 } });
      if (!channel) return;
      const now = new Date();
      await Promise.all([...new Set(incidentIds)].map((incidentId) => alertRetries.updateOne(
        { ownerId, channelId, incidentId },
        { $setOnInsert: {
          _id: `${channelId}:${incidentId}`,
          ownerId,
          channelId,
          incidentId,
          status: 'pending',
          attempts: 0,
          nextAttemptAt: now,
          createdAt: now,
          updatedAt: now,
        } },
        { upsert: true },
      )));
    },
    async claimDueAlertRetries(now, limit) {
      const candidates = await alertRetries.find({
        attempts: { $lt: 8 },
        $or: [
          { status: 'pending', nextAttemptAt: { $lte: now } },
          { status: 'sending', leaseUntil: { $lte: now } },
        ],
      }).sort({ nextAttemptAt: 1, createdAt: 1 }).limit(Math.max(1, Math.min(100, limit))).toArray();
      const claimed: ClaimedAlertRetry[] = [];
      for (const document of candidates) {
        const status = String(document.status);
        const ownerId = String(document.ownerId);
        const match: Document = {
          _id: String(document._id),
          ownerId,
          status,
          attempts: Number(document.attempts ?? 0),
        };
        if (status === 'pending') match.nextAttemptAt = document.nextAttemptAt;
        else match.leaseUntil = document.leaseUntil;
        const leaseId = randomUUID();
        const result = await alertRetries.updateOne(match, { $set: {
          status: 'sending',
          leaseId,
          leaseUntil: new Date(now.getTime() + 30_000),
          updatedAt: now,
        } });
        if (result.matchedCount === 0) continue;
        claimed.push({
          deliveryId: String(document._id),
          leaseId,
          ownerId,
          channelId: String(document.channelId),
          incidentId: String(document.incidentId),
          attempts: Number(document.attempts ?? 0),
        });
      }
      return claimed;
    },
    async completeAlertRetry(ownerId, deliveryId, leaseId, error) {
      const match = { _id: deliveryId, ownerId, status: 'sending', leaseId };
      const document = await alertRetries.findOne(match);
      if (!document) return false;
      if (error === undefined) {
        await alertRetries.updateOne(match, { $set: { status: 'delivered', deliveredAt: new Date(), updatedAt: new Date() }, $unset: { leaseId: '', leaseUntil: '' } });
        return false;
      }
      const attempts = Number(document.attempts ?? 0) + 1;
      const exhausted = attempts >= 8;
      const backoffMilliseconds = [5_000, 30_000, 120_000, 600_000, 1_800_000, 7_200_000, 14_400_000][attempts - 1] ?? 14_400_000;
      const result = await alertRetries.updateOne(match, {
        $set: {
          status: exhausted ? 'failed' : 'pending',
          attempts,
          ...(exhausted ? {} : { nextAttemptAt: new Date(Date.now() + backoffMilliseconds) }),
          lastError: error.slice(0, 300),
          updatedAt: new Date(),
        },
        $unset: { leaseId: '', leaseUntil: '' },
      });
      return result.matchedCount > 0 && exhausted;
    },
    async cancelAlertRetry(ownerId, deliveryId, leaseId) {
      await alertRetries.updateOne(
        { _id: deliveryId, ownerId, status: 'sending', leaseId },
        { $set: { status: 'cancelled', updatedAt: new Date() }, $unset: { leaseId: '', leaseUntil: '' } },
      );
    },
    async createSshServer(ownerId, input) {
      const serverId = randomUUID();
      const record: ServerRecord = {
        id: serverId,
        name: input.name.slice(0, 80),
        hostname: input.host.slice(0, 180),
        region: 'SSH VPS',
        os: 'Đang kết nối SSH',
        collectorVersion: 'ssh-poll/0.1.0',
        status: 'pending',
        cpu: 0,
        memory: 0,
        containers: 0,
        lastSeen: null,
        sshPort: input.port,
        sshUser: input.username,
        sshFingerprint: input.hostFingerprint,
      };
      const encrypted = encryptSshSecrets({ privateKey: input.privateKey, passphrase: input.passphrase });
      await sshConnections.insertOne({
        _id: serverId,
        ownerId,
        serverId,
        name: record.name,
        host: input.host.slice(0, 253),
        port: input.port,
        username: input.username.slice(0, 32),
        hostFingerprint: input.hostFingerprint,
        ...encrypted,
        createdAt: new Date().toISOString(),
      });
      try {
        await servers.insertOne({ ...toDocument(record), ownerId });
      } catch (error) {
        await sshConnections.deleteOne({ _id: serverId });
        throw error;
      }
      return record;
    },
    async sshConnections() {
      const stored = await sshConnections.find({ ownerId: { $type: 'string' } }).toArray();
      const connections = await Promise.all(stored.map(async (document) => {
        try {
          return {
            serverId: String(document.serverId),
            ownerId: String(document.ownerId),
            name: String(document.name),
            host: String(document.host),
            port: Number(document.port),
            username: String(document.username),
            hostFingerprint: String(document.hostFingerprint),
            ...decryptSshSecrets(document),
          } satisfies StoredSshConnection;
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown decryption error.';
          await servers.updateOne({ _id: String(document.serverId), ownerId: String(document.ownerId) }, { $set: {
            status: 'offline', connectionError: `Không thể giải mã SSH key. Kiểm tra VPSCOPE_ENCRYPTION_KEY. ${message}`.slice(0, 300),
          } });
          return null;
        }
      }));
      return connections.filter((connection): connection is StoredSshConnection => connection !== null);
    },
    async sshConnection(ownerId, serverId) {
      const document = await sshConnections.findOne({ _id: serverId, ownerId });
      if (!document) return null;
      try {
        return {
          serverId,
          ownerId,
          name: String(document.name),
          host: String(document.host),
          port: Number(document.port),
          username: String(document.username),
          hostFingerprint: String(document.hostFingerprint),
          ...decryptSshSecrets(document),
        };
      } catch {
        return null;
      }
    },
    saveSshSnapshot: (ownerId, serverId, snapshot, warning, containersAvailable) => persistSnapshot(ownerId, serverId, snapshot, warning, containersAvailable),
    async markSshFailure(ownerId, serverId, message) {
      await servers.updateOne({ _id: serverId, ownerId }, { $set: {
        status: 'offline',
        connectionError: message.slice(0, 300),
      } });
    },
    async createMonitor(ownerId, input) {
      const record: MonitorRecord = {
        id: randomUUID(),
        name: input.name.slice(0, 80),
        target: input.target.slice(0, 240),
        type: input.type,
        status: 'pending',
        interval: 60,
        responseTime: null,
        lastChecked: null,
        lastError: null,
      };
      await monitors.insertOne({ ...toDocument(record), ownerId, nextCheckAt: new Date() });
      return record;
    },
    async createAlertChannel(ownerId, input) {
      const id = randomUUID();
      const record: AlertChannelRecord = {
        id,
        name: input.name.slice(0, 80),
        type: input.type,
        destination: input.type === 'telegram' ? input.chatId.slice(0, 120) : input.to.slice(0, 254),
        enabled: true,
        createdAt: new Date().toISOString(),
      };
      await alertChannels.insertOne({ ...toDocument(record), ownerId, ...encryptPayload(input) });
      return record;
    },
    async deleteAlertChannel(ownerId, id) {
      const result = await alertChannels.deleteOne({ _id: id, ownerId });
      return result.deletedCount > 0;
    },
    async deleteIncident(ownerId, id) {
      const result = await incidents.deleteOne({ _id: id, ownerId });
      return result.deletedCount > 0;
    },
    async resolveIncident(ownerId, id) {
      const result = await incidents.updateOne(
        { _id: id, ownerId },
        { $set: { status: 'resolved', resolvedAt: new Date().toISOString() } },
      );
      if (result.matchedCount === 0) return null;
      const document = await incidents.findOne({ _id: id, ownerId });
      return document ? fromDocument<IncidentRecord>(document) : null;
    },
    async domainConnection(ownerId) {
      const doc = await database.collection<StoredRecord>('cloudflare_connections').findOne({_id: ownerId});
      return doc ? decryptPayload<{account: string; token: string}>(doc) : null;
    },
    async saveDomainConnection(ownerId, connection) {
      const collection = database.collection<StoredRecord>('cloudflare_connections');
      if (connection) await collection.replaceOne({_id: ownerId}, {_id: ownerId, ...encryptPayload(connection)}, {upsert: true});
      else await collection.deleteOne({_id: ownerId});
    },
    close: () => mongoClient.close(),
  };
}

