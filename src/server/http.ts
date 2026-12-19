import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { QuotaLockUnavailableError, type VpscopeStore } from './database.js';
import { collectOverSsh, previewSshFingerprint, removeDockerResourceOverSsh, validateSshTarget } from './ssh.js';
import { sendIncidentNotifications, sendTestNotification } from './notifications.js';
import { pageRoutes } from '../shared/routes.js';
import {
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  hashSessionToken,
  isValidEmail,
  matchesSecret,
  normalizeEmail,
  readSessionCookie,
  sessionCookie,
  verifyPassword,
} from './auth.js';
import type { PublicUser } from './auth.js';
import type { AlertChannelInput, WorkspaceMemberRecord } from '../shared/contracts.js';
import { addBillingMonth, effectivePlanId, isPlanId, planCatalog, type PlanFeatures } from '../shared/billing.js';
import { validateMonitorTarget } from './monitoring.js';
import { logger } from './logger.js';
import { closeTerminalSessionsForUser } from './terminal.js';
import {
  cancelMomoAuthorization,
  createMomoCheckout,
  momoProviderAvailable,
  retrieveMomoSubscriptionToken,
  verifyMomoPaymentIpn,
  verifyMomoSubscriptionEvent,
} from './billing/momo.js';

const projectRoot = process.cwd();
const sourcePublicRoot = join(projectRoot, 'public');
const builtPublicRoot = join(projectRoot, 'dist', 'public');
const publicRoot = existsSync(builtPublicRoot) ? builtPublicRoot : sourcePublicRoot;
const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};
const workspaceEventClients = new Map<ServerResponse, string>();
async function createWithinQuota<T>(
  ownerId: string,
  store: VpscopeStore,
  quota: 'servers' | 'monitors' | 'alertChannels' | 'activeMaintenanceWindows' | 'reportsPerMonth' | 'deployHooks' | 'seats',
  create: () => Promise<T>,
  requiredFeature?: keyof PlanFeatures,
  actorUserId = ownerId,
): Promise<{ value: T } | { error: string }> {
  return store.withQuotaLock(ownerId, () => createWithinQuotaLocked(ownerId, store, quota, create, requiredFeature, actorUserId));
}

async function createWithinQuotaLocked<T>(
  ownerId: string,
  store: VpscopeStore,
  quota: 'servers' | 'monitors' | 'alertChannels' | 'activeMaintenanceWindows' | 'reportsPerMonth' | 'deployHooks' | 'seats',
  create: () => Promise<T>,
  requiredFeature?: keyof PlanFeatures,
  actorUserId = ownerId,
): Promise<{ value: T } | { error: string }> {
  const actorWorkspace = await store.workspaceContext(actorUserId);
  if (actorWorkspace.ownerId !== ownerId) return { error: 'Workspace của bạn vừa thay đổi. Tải lại trang rồi thử lại.' };
  if (actorWorkspace.role === 'viewer') return { error: 'Quyền người xem không thể tạo tài nguyên.' };
  const [subscription, usage] = await Promise.all([store.billingSubscription(ownerId), store.billingUsage(ownerId)]);
  const planId = effectivePlanId(subscription);
  const plan = planCatalog[planId];
  const used = quota === 'reportsPerMonth' ? usage.reportsThisMonth : usage[quota];
  const limit = plan.limits[quota];
  if (requiredFeature && !plan.features[requiredFeature]) {
    return { error: requiredFeature === 'telegramAlerts' ? 'Thông báo Telegram có trong gói Agency và Pro.' : 'Tính năng này chưa được bật trong gói hiện tại.' };
  }
  if (limit !== null && used >= limit) {
    const labels = { servers: 'VPS', monitors: 'monitor', alertChannels: 'kênh thông báo', activeMaintenanceWindows: 'lịch bảo trì chưa kết thúc', reportsPerMonth: 'báo cáo mỗi tháng', deployHooks: 'webhook CI/CD', seats: 'tài khoản trong workspace' };
    return { error: `Gói ${plan.name} cho phép tối đa ${limit} ${labels[quota]}.` };
  }
  return { value: await create() };
}

export function publishWorkspaceUpdate(ownerId?: string): void {
  const message = `event: workspace-update\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`;
  for (const [client, clientOwnerId] of workspaceEventClients) {
    if (ownerId && ownerId !== clientOwnerId) continue;
    if (client.destroyed || client.writableEnded) {
      workspaceEventClients.delete(client);
      continue;
    }
    client.write(message);
  }
}

function sendJson(response: ServerResponse, status: number, payload: unknown, headers: Record<string, string> = {}): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

function requestHasValidOrigin(request: IncomingMessage): boolean {
  const originHeader = request.headers.origin;
  if (!originHeader) return false;
  try {
    const origin = new URL(originHeader).origin;
    const configuredOrigin = process.env.VPSCOPE_PUBLIC_ORIGIN?.trim();
    if (configuredOrigin) return new URL(configuredOrigin).origin === origin;
    const forwardedProtocol = request.headers['x-forwarded-proto'];
    const protocol = typeof forwardedProtocol === 'string' ? forwardedProtocol.split(',')[0]?.trim() : 'http';
    const host = request.headers.host;
    return Boolean(host) && new URL(`${protocol === 'https' ? 'https' : 'http'}://${host}`).origin === origin;
  } catch {
    return false;
  }
}

const authAttempts = new Map<string, { count: number; resetAt: number }>();
function rateLimited(key: string, limit: number): boolean {
  const now = Date.now();
  const current = authAttempts.get(key);
  if (!current || current.resetAt <= now) {
    authAttempts.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    if (authAttempts.size > 10_000) {
      for (const [key, entry] of authAttempts) if (entry.resetAt <= now) authAttempts.delete(key);
    }
    return false;
  }
  current.count += 1;
  return current.count > limit;
}

function authIpRateLimited(request: IncomingMessage): boolean {
  return rateLimited(`ip:${request.socket.remoteAddress ?? 'unknown'}`, 120);
}

function authIdentityRateLimited(request: IncomingMessage, email: string): boolean {
  return rateLimited(`account:${request.socket.remoteAddress ?? 'unknown'}:${email}`, 10);
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  let body = '';
  for await (const chunk of request) {
    body += chunk.toString();
    if (body.length > 1024 * 1024) throw new Error('Request body is too large.');
  }
  const value: unknown = body ? JSON.parse(body) : {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON body must be an object.');
  return value as Record<string, unknown>;
}

function parseAlertChannelInput(input: Record<string, unknown>): { value: AlertChannelInput } | { error: string } {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 80) return { error: 'Nhập tên kênh thông báo, tối đa 80 ký tự.' };

  if (input.type === 'telegram') {
    const botToken = typeof input.botToken === 'string' ? input.botToken.trim() : '';
    const chatId = typeof input.chatId === 'string' ? input.chatId.trim() : '';
    if (!botToken || botToken.length > 300 || !chatId || chatId.length > 120) {
      return { error: 'Nhập Bot Token và Chat ID Telegram hợp lệ.' };
    }
    return { value: { type: 'telegram', name, botToken, chatId } };
  }

  if (input.type === 'email') {
    const host = typeof input.host === 'string' ? input.host.trim() : '';
    const port = Number(input.port ?? 587);
    const secure = input.secure === true;
    const username = typeof input.username === 'string' ? input.username.trim() : '';
    const password = typeof input.password === 'string' ? input.password : '';
    const from = typeof input.from === 'string' ? input.from.trim() : '';
    const to = typeof input.to === 'string' ? input.to.trim() : '';
    const validEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    if (!host || host.length > 253 || /\s/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535
      || username.length > 254 || password.length > 4096 || Boolean(username) !== Boolean(password)
      || !validEmail(from) || !validEmail(to)) {
      return { error: 'Kiểm tra máy chủ SMTP, cổng, thông tin đăng nhập và địa chỉ email.' };
    }
    return { value: { type: 'email', name, host, port, secure, username, password, from, to } };
  }

  return { error: 'Loại kênh thông báo không được hỗ trợ.' };
}

async function handleApi(request: IncomingMessage, response: ServerResponse, url: URL, store: VpscopeStore): Promise<void> {
  const path = url.pathname.replace(/\/$/, '') || '/';
  if (request.method === 'GET' && path === '/api/v1/health') {
    try {
      await store.health();
      sendJson(response, 200, { status: 'ok', mode: 'ssh-polling', database: 'ready' });
    } catch {
      sendJson(response, 503, { status: 'unavailable', database: 'unavailable' });
    }
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/billing/providers/momo/ipn') {
    const payload = await readJson(request);
    const providerAction = ['pause', 'cancel', 'lock', 'expire'].includes(String(payload.requestType))
      ? payload.requestType as 'pause' | 'cancel' | 'lock' | 'expire'
      : null;
    if (payload.tokenType === 'subscription' && providerAction) {
      if (!verifyMomoSubscriptionEvent(payload)) { sendJson(response, 401, { error: 'Chữ ký sự kiện MoMo không hợp lệ.' }); return; }
      const ownerId = typeof payload.partnerClientId === 'string' ? payload.partnerClientId : '';
      const orderId = typeof payload.orderId === 'string' ? payload.orderId : '';
      if (ownerId && orderId) await store.updateMomoAuthorization(ownerId, orderId, providerAction, new Date().toISOString());
      response.writeHead(204).end();
      return;
    }
    if (!verifyMomoPaymentIpn(payload)) { sendJson(response, 401, { error: 'Chữ ký thanh toán MoMo không hợp lệ.' }); return; }
    const ownerId = typeof payload.partnerClientId === 'string' ? payload.partnerClientId : '';
    const orderId = typeof payload.orderId === 'string' ? payload.orderId : '';
    const order = ownerId && orderId ? await store.billingOrder(ownerId, orderId) : null;
    if (!order) {
      logger.error('billing.momo.ipn.order.missing', new Error('Valid MoMo callback did not match a stored order.'), { orderId });
      response.writeHead(204).end();
      return;
    }
    if (order.status === 'paid') { response.writeHead(204).end(); return; }
    if (Number(payload.resultCode) !== 0) {
      await store.failBillingOrder(ownerId, orderId, new Date().toISOString());
      response.writeHead(204).end();
      return;
    }
    if (!Number.isSafeInteger(Number(payload.amount)) || Number(payload.amount) !== order.amount
      || typeof payload.callbackToken !== 'string' || !payload.callbackToken
      || typeof payload.transId !== 'string' && typeof payload.transId !== 'number') {
      logger.error('billing.momo.ipn.order.mismatch', new Error('Signed MoMo callback did not match its stored order.'), { orderId });
      response.writeHead(204).end();
      return;
    }
    const token = await retrieveMomoSubscriptionToken({
      orderId,
      partnerClientId: ownerId,
      callbackToken: payload.callbackToken,
      requestId: order.tokenRequestId ?? randomBytes(18).toString('hex'),
    });
    if (token.initialOrderId !== orderId) {
      logger.error('billing.momo.ipn.token.mismatch', new Error('MoMo subscription token belongs to another order.'), { orderId });
      response.writeHead(204).end();
      return;
    }
    const startedAt = new Date().toISOString();
    const completed = await store.withQuotaLock(ownerId, () => store.completeMomoCheckout(ownerId, orderId, {
      token,
      transactionId: String(payload.transId),
      startedAt,
      endsAt: addBillingMonth(new Date(startedAt)).toISOString(),
    }));
    if (!completed) {
      logger.error('billing.momo.ipn.activation.failed', new Error('Could not activate the paid subscription order.'), { ownerId, orderId });
      response.writeHead(500).end();
      return;
    }
    publishWorkspaceUpdate(ownerId);
    response.writeHead(204).end();
    return;
  }
  const publicReportMatch = path.match(/^\/api\/v1\/public\/status-reports\/([A-Za-z0-9_-]{43})$/);
  if (request.method === 'GET' && publicReportMatch) {
    const ip = request.socket.remoteAddress ?? 'unknown';
    if (rateLimited(`public-report:${ip}`, 600)) {
      sendJson(response, 429, { error: 'Đã truy cập báo cáo quá nhiều lần. Hãy thử lại sau.' });
      return;
    }
    const report = await store.publicStatusReport(publicReportMatch[1]);
    if (!report) { sendJson(response, 404, { error: 'Không tìm thấy báo cáo hoặc liên kết đã bị thu hồi.' }); return; }
    sendJson(response, 200, { data: report }, { 'cache-control': 'private, no-store' });
    return;
  }
  const deploymentEventMatch = path.match(/^\/api\/v1\/deploy-hooks\/([A-Za-z0-9_-]+)\/events$/);
  if (request.method === 'POST' && deploymentEventMatch) {
    const ip = request.socket.remoteAddress ?? 'unknown';
    if (rateLimited(`deployment-hook:${ip}`, 120)) { sendJson(response, 429, { error: 'Webhook đã gửi quá nhiều yêu cầu.' }); return; }
    const authorization = request.headers.authorization ?? '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (!token || token.length > 200) { sendJson(response, 401, { error: 'Webhook token không hợp lệ.' }); return; }
    const hookAccess = await store.deploymentHookForToken(deploymentEventMatch[1], createHash('sha256').update(token).digest('hex'));
    if (!hookAccess) { sendJson(response, 401, { error: 'Webhook không tồn tại hoặc đã bị thu hồi.' }); return; }
    const input = await readJson(request);
    const event = input.event === 'started' || input.event === 'finished' || input.event === 'failed' ? input.event : null;
    if (!event) { sendJson(response, 400, { error: 'Sự kiện phải là started, finished hoặc failed.' }); return; }
    if (event === 'started') {
      const subscription = await store.billingSubscription(hookAccess.ownerId);
      const planId = effectivePlanId(subscription);
      if (!planCatalog[planId].features.ciCdHooks) { sendJson(response, 402, { error: 'Gói hiện tại không hỗ trợ webhook CI/CD.' }); return; }
    }
    const marker = `[CI/CD:${hookAccess.hook.id}] ${hookAccess.hook.name}`;
    const now = new Date().toISOString();
    if (event === 'started') {
      const existing = (await store.maintenanceWindows(hookAccess.ownerId)).find((window) => window.name === marker && window.status !== 'completed' && window.endsAt > now);
      if (existing) {
        await store.touchDeploymentHook(hookAccess.ownerId, hookAccess.hook.id, now);
        sendJson(response, 200, { data: { maintenanceWindow: existing, alreadyActive: true } });
        return;
      }
      const duration = Math.max(5, Math.min(180, Number(input.durationMinutes) || 30));
      const end = new Date(Date.now() + duration * 60_000).toISOString();
      const created = await createWithinQuota(hookAccess.ownerId, store, 'activeMaintenanceWindows', () => store.createMaintenanceWindow(hookAccess.ownerId, {
        name: marker, ...(hookAccess.hook.serverId ? { serverId: hookAccess.hook.serverId } : {}), startsAt: now, endsAt: end,
      }), 'maintenanceWindows');
      if ('error' in created) { sendJson(response, 402, { error: created.error }); return; }
      await store.touchDeploymentHook(hookAccess.ownerId, hookAccess.hook.id, now);
      publishWorkspaceUpdate(hookAccess.ownerId);
      sendJson(response, 201, { data: { maintenanceWindow: created.value, alreadyActive: false } });
      return;
    }
    const activeWindow = (await store.maintenanceWindows(hookAccess.ownerId)).find((window) => window.name === marker && window.status !== 'completed' && window.startsAt <= now && window.endsAt > now);
    const ended = activeWindow ? await store.endMaintenanceWindow(hookAccess.ownerId, activeWindow.id, now) : null;
    await store.touchDeploymentHook(hookAccess.ownerId, hookAccess.hook.id, now);
    publishWorkspaceUpdate(hookAccess.ownerId);
    sendJson(response, 200, { data: { event, maintenanceWindow: ended, wasActive: Boolean(activeWindow) } });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/auth/me') {
    const token = readSessionCookie(request.headers.cookie);
    const user = token ? await store.sessionUser(hashSessionToken(token)) : null;
    sendJson(response, 200, { data: user });
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/auth/logout') {
    if (!requestHasValidOrigin(request)) {
      sendJson(response, 403, { error: 'Nguồn yêu cầu không hợp lệ.' });
      return;
    }
    const token = readSessionCookie(request.headers.cookie);
    if (token) await store.deleteSession(hashSessionToken(token));
    sendJson(response, 200, { data: { loggedOut: true } }, { 'set-cookie': clearSessionCookie() });
    return;
  }
  if (request.method === 'POST' && (path === '/api/v1/auth/register' || path === '/api/v1/auth/login')) {
    if (!requestHasValidOrigin(request)) {
      sendJson(response, 403, { error: 'Nguồn yêu cầu không hợp lệ.' });
      return;
    }
    if (authIpRateLimited(request)) {
      sendJson(response, 429, { error: 'Thử quá nhiều lần. Hãy đợi 15 phút rồi thử lại.' });
      return;
    }
    const input = await readJson(request);
    const email = normalizeEmail(String(input.email ?? ''));
    const password = String(input.password ?? '');
    if (authIdentityRateLimited(request, email)) {
      sendJson(response, 429, { error: 'Email này đã thử đăng nhập quá nhiều lần. Hãy đợi 15 phút rồi thử lại.' });
      return;
    }
    if (!isValidEmail(email) || password.length < 6 || password.length > 128) {
      sendJson(response, 400, { error: 'Nhập email hợp lệ và mật khẩu dài từ 6 đến 128 ký tự.' });
      return;
    }
    let user: PublicUser | null = null;
    if (path === '/api/v1/auth/register') {
      const registrationToken = process.env.VPSCOPE_REGISTRATION_TOKEN?.trim();
      const providedToken = typeof input.registrationToken === 'string' ? input.registrationToken.slice(0, 256) : '';
      if (registrationToken && !matchesSecret(providedToken, registrationToken)) {
        sendJson(response, 403, { error: 'Mã đăng ký không đúng.' });
        return;
      }
      try {
        user = await store.registerAccount({ email, passwordHash: await hashPassword(password) });
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
          sendJson(response, 409, { error: 'Email này đã được đăng ký.' });
          return;
        }
        throw error;
      }
    } else {
      const account = await store.accountByEmail(email);
      if (account && await verifyPassword(password, account.passwordHash)) user = account.user;
      if (!user) {
        sendJson(response, 401, { error: 'Email hoặc mật khẩu không chính xác.' });
        return;
      }
    }
    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60_000);
    await store.createSession(user.id, hashSessionToken(token), expiresAt);
    sendJson(response, path.endsWith('/register') ? 201 : 200, { data: user }, { 'set-cookie': sessionCookie(token, expiresAt) });
    return;
  }
  const sessionToken = readSessionCookie(request.headers.cookie);
  const user = sessionToken ? await store.sessionUser(hashSessionToken(sessionToken)) : null;
  if (!user) {
    sendJson(response, 401, { error: 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.' });
    return;
  }
  const workspace = await store.workspaceContext(user.id);
  const ownerId = workspace.ownerId;
  const billingOrderMatch = path.match(/^\/api\/v1\/billing\/orders\/([^/]+)$/);
  if (request.method === 'GET' && billingOrderMatch) {
    if (workspace.role !== 'owner') { sendJson(response, 403, { error: 'Chỉ chủ sở hữu mới có thể xem giao dịch thanh toán.' }); return; }
    const order = await store.billingOrder(ownerId, decodeURIComponent(billingOrderMatch[1]));
    if (!order) { sendJson(response, 404, { error: 'Không tìm thấy giao dịch thanh toán.' }); return; }
    sendJson(response, 200, { data: { id: order.id, planId: order.planId, status: order.status } });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/billing') {
    const [subscription, usage] = await Promise.all([store.billingSubscription(ownerId), store.billingUsage(ownerId)]);
    const currentPlanId = effectivePlanId(subscription);
    sendJson(response, 200, { data: {
      subscription, plan: planCatalog[currentPlanId], plans: Object.values(planCatalog), usage,
      availableProviders: momoProviderAvailable() ? ['momo'] : [],
    } });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/workspace/members') {
    const [subscription, usage] = await Promise.all([store.billingSubscription(ownerId), store.billingUsage(ownerId)]);
    const planId = effectivePlanId(subscription);
    const plan = planCatalog[planId];
    sendJson(response, 200, { data: {
      enabled: plan.features.teamManagement, limit: plan.limits.seats, used: usage.seats, workspaceRole: workspace.role,
      items: await store.workspaceMembers(ownerId),
    } });
    return;
  }
  if (!['GET', 'HEAD'].includes(request.method ?? '') && !requestHasValidOrigin(request)) {
    sendJson(response, 403, { error: 'Nguồn yêu cầu không hợp lệ.' });
    return;
  }
  if (!['GET', 'HEAD'].includes(request.method ?? '') && workspace.role === 'viewer') {
    sendJson(response, 403, { error: 'Quyền người xem không thể thay đổi dữ liệu.' });
    return;
  }
  if (path === '/api/v1/domains' || path.startsWith('/api/v1/domains/')) {
    if (workspace.role !== 'owner' && workspace.role !== 'admin') {
      sendJson(response, 403, {error: 'Chỉ chủ sở hữu và quản trị viên có thể quản lý tên miền.'}); return;
    }
    try {
      const input = ['POST','PATCH'].includes(request.method ?? '') ? await readJson(request) : {};
      const data = await domainRequest(store, ownerId, request.method ?? '', path.slice('/api/v1/domains'.length), input);
      sendJson(response, 200, data);
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : 'Không thể kết nối Cloudflare.'});
    }
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/billing/checkout') {
    if (workspace.role !== 'owner') { sendJson(response, 403, { error: 'Chỉ chủ sở hữu workspace mới có thể mua gói dịch vụ.' }); return; }
    if (rateLimited(`billing-checkout:${ownerId}`, 10)) { sendJson(response, 429, { error: 'Đã tạo nhiều yêu cầu thanh toán gần đây. Hãy thử lại sau.' }); return; }
    if (!momoProviderAvailable()) { sendJson(response, 503, { error: 'Thanh toán MoMo chưa được cấu hình trên VPScope.' }); return; }
    const input = await readJson(request);
    if (input.provider !== 'momo' || !isPlanId(input.planId) || input.planId === 'free') {
      sendJson(response, 400, { error: 'Chọn gói trả phí và cổng thanh toán hợp lệ.' }); return;
    }
    const planId = input.planId as 'developer' | 'agency' | 'pro';
    const plan = planCatalog[planId];
    const reserved = await store.withQuotaLock(ownerId, async () => {
      const subscription = await store.billingSubscription(ownerId);
      const hasCurrentPaidTerm = subscription.status === 'active'
        && (!subscription.currentPeriodEnd || Date.parse(subscription.currentPeriodEnd) > Date.now());
      const hasPendingMomoRenewal = subscription.provider === 'momo'
        && (subscription.status === 'active' || subscription.status === 'past_due')
        && !subscription.cancelAtPeriodEnd;
      if (hasCurrentPaidTerm || hasPendingMomoRenewal) return { error: 'Gói MoMo hiện tại vẫn còn quyền gia hạn. Hãy hủy gia hạn trước khi đăng ký gói khác.' };
      let pending = await store.pendingBillingOrder(ownerId, '1970-01-01T00:00:00.000Z');
      if (pending && !pending.payUrl && Date.parse(pending.createdAt) < Date.now() - 10 * 60_000) {
        const expired = await store.failBillingOrder(ownerId, pending.id, new Date().toISOString());
        if (!expired) return { error: 'Giao dịch đang được cập nhật. Hãy tải lại trang rồi thử lại.' };
        pending = null;
      }
      if (pending) {
        if (pending.planId !== plan.id) return { error: 'Đang có một giao dịch thanh toán khác chưa hoàn tất. Hãy tiếp tục giao dịch đó trước.' };
        if (!pending.payUrl) return { error: 'Giao dịch thanh toán đang được khởi tạo. Hãy đợi một lát rồi thử lại.' };
        return { pending };
      }
      const orderId = randomBytes(18).toString('hex');
      const requestId = randomBytes(18).toString('hex');
      const tokenRequestId = randomBytes(18).toString('hex');
      const order = await store.createBillingOrder(ownerId, {
        id: orderId, planId, amount: plan.monthlyPriceVnd, requestId, tokenRequestId,
      });
      return { order };
    });
    if ('error' in reserved) { sendJson(response, 409, { error: reserved.error }); return; }
    if ('pending' in reserved && reserved.pending) {
      sendJson(response, 200, { data: { order: reserved.pending, payUrl: reserved.pending.payUrl, reused: true } });
      return;
    }
    if (!('order' in reserved)) { sendJson(response, 409, { error: 'Không thể khởi tạo giao dịch thanh toán.' }); return; }
    try {
      const { payUrl } = await createMomoCheckout({
        orderId: reserved.order.id,
        requestId: reserved.order.requestId!,
        tokenRequestId: reserved.order.tokenRequestId!,
        ownerId,
        ownerEmail: user.email,
        planId,
        planName: plan.name,
        amount: plan.monthlyPriceVnd,
      });
      await store.setBillingOrderPayUrl(ownerId, reserved.order.id, payUrl);
      sendJson(response, 201, { data: { order: reserved.order, payUrl, reused: false } });
    } catch (error) {
      await store.failBillingOrder(ownerId, reserved.order.id, new Date().toISOString());
      logger.error('billing.momo.checkout.failed', error, { ownerId, orderId: reserved.order.id });
      sendJson(response, 502, { error: 'MoMo chưa tạo được giao dịch. Hãy thử lại sau.' });
    }
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/billing/subscription/cancel') {
    if (workspace.role !== 'owner') { sendJson(response, 403, { error: 'Chỉ chủ sở hữu workspace mới có thể hủy gia hạn.' }); return; }
    const cancellation = await store.withQuotaLock(ownerId, async () => {
      const details = await store.momoSubscription(ownerId);
      if (!details || (details.subscription.status !== 'active' && details.subscription.status !== 'past_due') || details.subscription.cancelAtPeriodEnd) {
        return { error: 'Không có gói MoMo đang tự gia hạn để hủy.' };
      }
      await cancelMomoAuthorization({
        orderId: details.subscription.providerSubscriptionId ?? details.token.initialOrderId,
        requestId: randomBytes(18).toString('hex'),
        partnerClientId: ownerId,
        token: details.token,
      });
      const cancelledAt = new Date().toISOString();
      const updated = await store.cancelMomoSubscription(ownerId, cancelledAt);
      if (!updated) return { error: 'Trạng thái gói vừa thay đổi. Tải lại trang để kiểm tra.' };
      return { subscription: await store.billingSubscription(ownerId) };
    });
    if ('error' in cancellation) { sendJson(response, 409, { error: cancellation.error }); return; }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: cancellation.subscription });
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/workspace/members') {
    if (workspace.role !== 'owner' && workspace.role !== 'admin') { sendJson(response, 403, { error: 'Chỉ chủ sở hữu hoặc quản trị viên mới có thể mời thành viên.' }); return; }
    const subscription = await store.billingSubscription(ownerId);
    const planId = effectivePlanId(subscription);
    if (!planCatalog[planId].features.teamManagement) { sendJson(response, 402, { error: 'Quản lý thành viên có trong gói Agency và Pro.' }); return; }
    const input = await readJson(request);
    const email = normalizeEmail(String(input.email ?? ''));
    const role = ['admin', 'member', 'viewer'].includes(String(input.role)) ? input.role as 'admin' | 'member' | 'viewer' : null;
    if (!isValidEmail(email) || !role) { sendJson(response, 400, { error: 'Nhập email tài khoản VPScope và chọn quyền hợp lệ.' }); return; }
    const account = await store.accountByEmail(email);
    if (!account) { sendJson(response, 404, { error: 'Email này chưa đăng ký tài khoản VPScope.' }); return; }
    if (account.user.id === ownerId) { sendJson(response, 409, { error: 'Chủ sở hữu đã có trong workspace.' }); return; }
    if (workspace.role === 'admin' && role === 'admin') { sendJson(response, 403, { error: 'Chỉ chủ sở hữu mới có thể cấp quyền quản trị viên.' }); return; }
      const created = await store.withQuotaLocks([ownerId, account.user.id], async () => {
      const [hasPersonalData, personalSubscription] = await Promise.all([store.workspaceHasData(account.user.id), store.billingSubscription(account.user.id)]);
      if (hasPersonalData || effectivePlanId(personalSubscription) !== 'free') {
        return { error: 'Tài khoản này đã có dữ liệu hoặc gói riêng. Hãy dùng một tài khoản workspace chưa quản lý tài nguyên để tránh mất quyền truy cập không gian hiện tại.', status: 409 };
      }
      try {
          const result = await createWithinQuotaLocked(ownerId, store, 'seats', () => store.addWorkspaceMember(ownerId, { userId: account.user.id, email, role }), 'teamManagement', user.id);
        return 'error' in result ? { error: result.error, status: 402 } : result;
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) return { error: 'Tài khoản này đã thuộc một workspace khác.', status: 409 };
        throw error;
      }
    });
    if ('error' in created) { sendJson(response, created.status, { error: created.error }); return; }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 201, { data: created.value });
    return;
  }
  const workspaceMemberMatch = path.match(/^\/api\/v1\/workspace\/members\/([^/]+)$/);
  if (request.method === 'PATCH' && workspaceMemberMatch) {
    if (workspace.role !== 'owner' && workspace.role !== 'admin') { sendJson(response, 403, { error: 'Chỉ chủ sở hữu hoặc quản trị viên mới có thể sửa quyền thành viên.' }); return; }
    const memberId = decodeURIComponent(workspaceMemberMatch[1]);
    const input = await readJson(request);
    const role = ['admin', 'member', 'viewer'].includes(String(input.role)) ? input.role as 'admin' | 'member' | 'viewer' : null;
    if (!role) { sendJson(response, 400, { error: 'Quyền thành viên không hợp lệ.' }); return; }
    if (workspace.role === 'admin' && role === 'admin') { sendJson(response, 403, { error: 'Chỉ chủ sở hữu mới có thể cấp quyền quản trị viên.' }); return; }
    const updated = await store.updateWorkspaceMemberRole(ownerId, memberId, role);
    if (!updated) { sendJson(response, 404, { error: 'Không tìm thấy thành viên.' }); return; }
    closeTerminalSessionsForUser(memberId);
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: updated });
    return;
  }
  if (request.method === 'DELETE' && workspaceMemberMatch) {
    if (workspace.role !== 'owner' && workspace.role !== 'admin') { sendJson(response, 403, { error: 'Chỉ chủ sở hữu hoặc quản trị viên mới có thể xóa thành viên.' }); return; }
    const deleted = await store.removeWorkspaceMember(ownerId, decodeURIComponent(workspaceMemberMatch[1]));
    if (!deleted) { sendJson(response, 404, { error: 'Không tìm thấy thành viên.' }); return; }
    closeTerminalSessionsForUser(decodeURIComponent(workspaceMemberMatch[1]));
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: { deleted: true } });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/deploy-hooks') {
    const [subscription, usage, items] = await Promise.all([store.billingSubscription(ownerId), store.billingUsage(ownerId), store.deploymentHooks(ownerId)]);
    const planId = effectivePlanId(subscription);
    const plan = planCatalog[planId];
    sendJson(response, 200, { data: { enabled: plan.features.ciCdHooks, limit: plan.limits.deployHooks, used: usage.deployHooks, items } });
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/deploy-hooks') {
    if (rateLimited(`deploy-hook-create:${ownerId}`, 10)) { sendJson(response, 429, { error: 'Đã tạo nhiều webhook gần đây. Hãy thử lại sau.' }); return; }
    const input = await readJson(request);
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const serverId = typeof input.serverId === 'string' && input.serverId.trim() ? input.serverId.trim() : undefined;
    if (!name || name.length > 80) { sendJson(response, 400, { error: 'Nhập tên webhook, tối đa 80 ký tự.' }); return; }
    if (serverId && !(await store.servers(ownerId)).some((server) => server.id === serverId)) { sendJson(response, 404, { error: 'Không tìm thấy VPS đã chọn.' }); return; }
    const token = randomBytes(32).toString('base64url');
    const created = await createWithinQuota(ownerId, store, 'deployHooks', () => store.createDeploymentHook(ownerId, {
      name, ...(serverId ? { serverId } : {}), tokenHash: createHash('sha256').update(token).digest('hex'),
    }), 'ciCdHooks', user.id);
    if ('error' in created) { sendJson(response, 402, { error: created.error }); return; }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 201, { data: { hook: created.value, token } });
    return;
  }
  const deleteDeploymentHookMatch = path.match(/^\/api\/v1\/deploy-hooks\/([^/]+)$/);
  if (request.method === 'DELETE' && deleteDeploymentHookMatch) {
    const deleted = await store.deleteDeploymentHook(ownerId, decodeURIComponent(deleteDeploymentHookMatch[1]));
    if (!deleted) { sendJson(response, 404, { error: 'Không tìm thấy webhook.' }); return; }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: { deleted: true } });
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/feedback') {
    if (rateLimited(`feedback:${ownerId}`, 5)) {
      sendJson(response, 429, { error: 'Bạn đã gửi nhiều góp ý trong thời gian ngắn. Hãy thử lại sau 15 phút.' });
      return;
    }
    const input = await readJson(request);
    const kind = input.kind === 'suggestion' || input.kind === 'bug' ? input.kind : null;
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const description = typeof input.description === 'string' ? input.description.trim() : '';
    const page = typeof input.page === 'string' && input.page.startsWith('/') && !input.page.startsWith('//')
      ? input.page.slice(0, 180)
      : '/';
    if (!kind || title.length < 5 || title.length > 120 || description.length < 20 || description.length > 5000) {
      sendJson(response, 400, { error: 'Chọn loại góp ý, nhập tiêu đề 5–120 ký tự và mô tả 20–5000 ký tự.' });
      return;
    }
    const record = await store.createFeedback({ ownerId, userEmail: user.email, kind, title, description, page });
    sendJson(response, 201, { data: record });
    return;
  }
  if (path === '/api/v1/admin/feedback' && request.method === 'GET') {
    if (!user.isAdmin) {
      sendJson(response, 403, { error: 'Bạn không có quyền xem hộp thư góp ý.' });
      return;
    }
    sendJson(response, 200, { data: await store.feedbackInbox(200) });
    return;
  }
  const adminFeedbackMatch = path.match(/^\/api\/v1\/admin\/feedback\/([^/]+)$/);
  if (adminFeedbackMatch && request.method === 'PATCH') {
    if (!user.isAdmin) {
      sendJson(response, 403, { error: 'Bạn không có quyền cập nhật góp ý.' });
      return;
    }
    const input = await readJson(request);
    const status = ['new', 'reviewing', 'planned', 'completed', 'closed'].includes(String(input.status))
      ? String(input.status) as 'new' | 'reviewing' | 'planned' | 'completed' | 'closed'
      : null;
    if (!status) {
      sendJson(response, 400, { error: 'Trạng thái góp ý không hợp lệ.' });
      return;
    }
    const record = await store.updateFeedbackStatus(decodeURIComponent(adminFeedbackMatch[1]), status);
    if (!record) {
      sendJson(response, 404, { error: 'Không tìm thấy góp ý.' });
      return;
    }
    sendJson(response, 200, { data: record });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/events') {
    response.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    response.write('retry: 3000\n\n');
    workspaceEventClients.set(response, ownerId);
    const keepAlive = setInterval(() => response.write(': keep-alive\n\n'), 20_000);
    response.on('close', () => {
      clearInterval(keepAlive);
      workspaceEventClients.delete(response);
    });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/overview') {
    sendJson(response, 200, await store.overview(ownerId));
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/servers') {
    sendJson(response, 200, { data: await store.servers(ownerId) });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/containers') {
    sendJson(response, 200, { data: await store.containers(ownerId) });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/ports') {
    sendJson(response, 200, { data: await store.ports(ownerId) });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/networks') {
    sendJson(response, 200, { data: await store.networks(ownerId) });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/monitors') {
    sendJson(response, 200, { data: await store.monitors(ownerId) });
    return;
  }
  const monitorResultsMatch = path.match(/^\/api\/v1\/monitors\/([^/]+)\/results$/);
  if (request.method === 'GET' && monitorResultsMatch) {
    const subscription = await store.billingSubscription(ownerId);
    const activePlanId = effectivePlanId(subscription);
    sendJson(response, 200, { data: await store.monitorResults(ownerId, decodeURIComponent(monitorResultsMatch[1]), planCatalog[activePlanId].limits.retentionDays) });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/incidents') {
    sendJson(response, 200, { data: await store.incidents(ownerId) });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/maintenance-windows') {
    sendJson(response, 200, { data: await store.maintenanceWindows(ownerId) });
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/maintenance-windows') {
    const [subscription, usage] = await Promise.all([store.billingSubscription(ownerId), store.billingUsage(ownerId)]);
    const planId = effectivePlanId(subscription);
    const plan = planCatalog[planId];
    if (!plan.features.maintenanceWindows) { sendJson(response, 402, { error: 'Gói hiện tại không hỗ trợ lịch bảo trì. Hãy nâng cấp gói để tiếp tục.' }); return; }
    if (plan.limits.activeMaintenanceWindows !== null && usage.activeMaintenanceWindows >= plan.limits.activeMaintenanceWindows) {
      sendJson(response, 402, { error: `Gói ${plan.name} cho phép tối đa ${plan.limits.activeMaintenanceWindows} lịch bảo trì chưa kết thúc.` }); return;
    }
    const input = await readJson(request);
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const serverId = typeof input.serverId === 'string' && input.serverId.trim() ? input.serverId.trim() : undefined;
    const startValue = typeof input.startsAt === 'string' ? input.startsAt : '';
    const endValue = typeof input.endsAt === 'string' ? input.endsAt : '';
    const start = Date.parse(startValue);
    const end = Date.parse(endValue);
    const now = Date.now();
    if (!name || name.length > 100 || !Number.isFinite(start) || !Number.isFinite(end)
      || start < now - 60_000 || end <= start || end - start > 7 * 24 * 60 * 60_000) {
      sendJson(response, 400, { error: 'Nhập tên và khoảng bảo trì hợp lệ (tối đa 7 ngày, không quá khứ).' });
      return;
    }
    if (serverId && !(await store.servers(ownerId)).some((server) => server.id === serverId)) {
      sendJson(response, 404, { error: 'Không tìm thấy VPS đã chọn.' });
      return;
    }
    const startsAt = new Date(start).toISOString();
    const endsAt = new Date(end).toISOString();
    const overlapping = (await store.maintenanceWindows(ownerId)).some((window) => (
      window.status !== 'completed'
      && (!window.serverId || !serverId || window.serverId === serverId)
      && window.startsAt < endsAt
      && window.endsAt > startsAt
    ));
    if (overlapping) {
      sendJson(response, 409, { error: 'Khoảng thời gian này trùng với một lịch bảo trì khác trong cùng phạm vi VPS.' });
      return;
    }
    const created = await createWithinQuota(ownerId, store, 'activeMaintenanceWindows', () => store.createMaintenanceWindow(ownerId, {
      name, ...(serverId ? { serverId } : {}), startsAt, endsAt,
    }), 'maintenanceWindows', user.id);
    if ('error' in created) { sendJson(response, 402, { error: created.error }); return; }
    const record = created.value;
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 201, { data: record });
    return;
  }
  const maintenanceEndMatch = path.match(/^\/api\/v1\/maintenance-windows\/([^/]+)\/end$/);
  if (request.method === 'POST' && maintenanceEndMatch) {
    const record = await store.endMaintenanceWindow(ownerId, decodeURIComponent(maintenanceEndMatch[1]), new Date().toISOString());
    if (!record) { sendJson(response, 404, { error: 'Không tìm thấy lịch bảo trì đang hoạt động.' }); return; }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: record });
    return;
  }
  const maintenanceDeleteMatch = path.match(/^\/api\/v1\/maintenance-windows\/([^/]+)$/);
  if (request.method === 'DELETE' && maintenanceDeleteMatch) {
    const deleted = await store.deleteMaintenanceWindow(ownerId, decodeURIComponent(maintenanceDeleteMatch[1]));
    if (!deleted) { sendJson(response, 409, { error: 'Chỉ có thể hủy lịch bảo trì chưa bắt đầu.' }); return; }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: { deleted: true } });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/status-reports') {
    sendJson(response, 200, { data: await store.statusReports(ownerId) });
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/status-reports') {
    const [subscription, usage] = await Promise.all([store.billingSubscription(ownerId), store.billingUsage(ownerId)]);
    const planId = effectivePlanId(subscription);
    const plan = planCatalog[planId];
    if (plan.limits.reportsPerMonth !== null && usage.reportsThisMonth >= plan.limits.reportsPerMonth) {
      sendJson(response, 402, { error: `Gói ${plan.name} cho phép ${plan.limits.reportsPerMonth} báo cáo mỗi tháng.` }); return;
    }
    if (rateLimited(`status-report-create:${ownerId}`, 10)) {
      sendJson(response, 429, { error: 'Bạn đã tạo nhiều báo cáo gần đây. Hãy thử lại sau 15 phút.' });
      return;
    }
    const input = await readJson(request);
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const serviceName = typeof input.serviceName === 'string' ? input.serviceName.trim() : '';
    const summary = typeof input.summary === 'string' ? input.summary.trim() : '';
    const serverId = typeof input.serverId === 'string' && input.serverId.trim() ? input.serverId.trim() : undefined;
    const brandName = typeof input.brandName === 'string' ? input.brandName.trim() : '';
    const logoUrl = typeof input.logoUrl === 'string' ? input.logoUrl.trim() : '';
    const from = Date.parse(typeof input.fromAt === 'string' ? input.fromAt : '');
    const to = Date.parse(typeof input.toAt === 'string' ? input.toAt : '');
    if (!title || title.length > 120 || !serviceName || serviceName.length > 120 || summary.length > 3000
      || !Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 90 * 24 * 60 * 60_000 || to > Date.now()) {
      sendJson(response, 400, { error: 'Nhập tiêu đề, dịch vụ và khoảng thời gian hợp lệ (tối đa 90 ngày, không vượt hiện tại).' });
      return;
    }
    if (to - from > plan.limits.retentionDays * 24 * 60 * 60_000) {
      sendJson(response, 402, { error: `Gói ${plan.name} chỉ cho phép báo cáo trong phạm vi ${plan.limits.retentionDays} ngày lịch sử.` }); return;
    }
    if (brandName.length > 80 || logoUrl.length > 2048) { sendJson(response, 400, { error: 'Tên thương hiệu tối đa 80 ký tự; logo URL tối đa 2.048 ký tự.' }); return; }
    if ((brandName || logoUrl) && !plan.features.brandedReports) { sendJson(response, 402, { error: 'Tùy chỉnh thương hiệu báo cáo có trong gói Agency và Pro.' }); return; }
    if (logoUrl) {
      try { if (new URL(logoUrl).protocol !== 'https:') throw new Error('https'); }
      catch { sendJson(response, 400, { error: 'Logo cần là đường dẫn HTTPS công khai.' }); return; }
    }
    if (serverId && !(await store.servers(ownerId)).some((server) => server.id === serverId)) {
      sendJson(response, 404, { error: 'Không tìm thấy VPS đã chọn.' });
      return;
    }
    const created = await createWithinQuota(ownerId, store, 'reportsPerMonth', () => store.createStatusReport(ownerId, {
      title, serviceName, summary, fromAt: new Date(from).toISOString(), toAt: new Date(to).toISOString(),
      ...(serverId ? { serverId } : {}),
      ...(brandName ? { brandName } : {}), ...(logoUrl ? { logoUrl } : {}), pdfEnabled: plan.features.pdfReports,
    }), undefined, user.id);
    if ('error' in created) { sendJson(response, 402, { error: created.error }); return; }
    const report = created.value;
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 201, { data: report });
    return;
  }
  const statusReportDeleteMatch = path.match(/^\/api\/v1\/status-reports\/([^/]+)$/);
  if (request.method === 'DELETE' && statusReportDeleteMatch) {
    const deleted = await store.deleteStatusReport(ownerId, decodeURIComponent(statusReportDeleteMatch[1]));
    if (!deleted) { sendJson(response, 404, { error: 'Không tìm thấy báo cáo.' }); return; }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: { deleted: true } });
    return;
  }
  if (request.method === 'GET' && path === '/api/v1/alert-channels') {
    sendJson(response, 200, { data: await store.alertChannels(ownerId) });
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/servers/ssh-preview') {
    if (rateLimited(`ssh-preview:${ownerId}`, 30)) {
      sendJson(response, 429, { error: 'Đã kiểm tra SSH quá nhiều lần. Hãy thử lại sau 15 phút.' });
      return;
    }
    const input = await readJson(request);
    const host = String(input.host ?? '').trim();
    const port = Number(input.port ?? 22);
    try {
      validateSshTarget({ host, port, username: 'vpscope-check' });
      const hostFingerprint = await previewSshFingerprint(host, port);
      sendJson(response, 200, { data: { hostFingerprint } });
    } catch (error) {
      sendJson(response, 400, { error: error instanceof Error ? error.message : 'Không đọc được fingerprint SSH.' });
    }
    return;
  }
  const deleteContainerMatch = path.match(/^\/api\/v1\/servers\/([^/]+)\/containers\/([^/]+)$/);
  if (request.method === 'DELETE' && deleteContainerMatch) {
    const serverId = decodeURIComponent(deleteContainerMatch[1]);
    const containerId = decodeURIComponent(deleteContainerMatch[2]);
    if (!/^[a-f\d]{12,64}$/i.test(containerId)) {
      sendJson(response, 400, { error: 'Container ID không hợp lệ.' });
      return;
    }
    if (!await store.containerBelongsToServer(ownerId, serverId, containerId)) {
      sendJson(response, 404, { error: 'Không tìm thấy container trên VPS này.' });
      return;
    }
    const connection = await store.sshConnection(ownerId, serverId);
    if (!connection) {
      sendJson(response, 409, { error: 'VPS chưa có kết nối SSH để xóa container.' });
      return;
    }
    try {
      await removeDockerResourceOverSsh(connection, 'container', containerId);
      await store.forgetContainer(ownerId, serverId, containerId);
      publishWorkspaceUpdate(ownerId);
      sendJson(response, 200, { data: { deleted: true } });
    } catch (error) {
      sendJson(response, 502, { error: error instanceof Error ? error.message : 'Không thể xóa container trên VPS.' });
    }
    return;
  }
  const deleteNetworkMatch = path.match(/^\/api\/v1\/servers\/([^/]+)\/networks\/([^/]+)$/);
  if (request.method === 'DELETE' && deleteNetworkMatch) {
    const serverId = decodeURIComponent(deleteNetworkMatch[1]);
    const networkId = decodeURIComponent(deleteNetworkMatch[2]);
    if (!/^[a-f\d]{12,64}$/i.test(networkId)) {
      sendJson(response, 400, { error: 'Network ID không hợp lệ.' });
      return;
    }
    if (!await store.networkBelongsToServer(ownerId, serverId, networkId)) {
      sendJson(response, 404, { error: 'Không tìm thấy mạng Docker trên VPS này.' });
      return;
    }
    const connection = await store.sshConnection(ownerId, serverId);
    if (!connection) {
      sendJson(response, 409, { error: 'VPS chưa có kết nối SSH để xóa mạng Docker.' });
      return;
    }
    try {
      await removeDockerResourceOverSsh(connection, 'network', networkId);
      await store.forgetNetwork(ownerId, serverId, networkId);
      publishWorkspaceUpdate(ownerId);
      sendJson(response, 200, { data: { deleted: true } });
    } catch (error) {
      sendJson(response, 502, { error: error instanceof Error ? error.message : 'Không thể xóa mạng Docker trên VPS.' });
    }
    return;
  }
  const deleteServerMatch = path.match(/^\/api\/v1\/servers\/([^/]+)$/);
  if (request.method === 'DELETE' && deleteServerMatch) {
    const deleted = await store.deleteServer(ownerId, decodeURIComponent(deleteServerMatch[1]));
    if (!deleted) {
      sendJson(response, 404, { error: 'Không tìm thấy VPS trong VPScope.' });
      return;
    }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: { deleted: true } });
    return;
  }
  const checkServerMatch = path.match(/^\/api\/v1\/servers\/([^/]+)\/check$/);
  if (request.method === 'POST' && checkServerMatch) {
    const serverId = decodeURIComponent(checkServerMatch[1]);
    const connection = await store.sshConnection(ownerId, serverId);
    if (!connection) {
      sendJson(response, 404, { error: 'Không tìm thấy cấu hình SSH cho VPS này.' });
      return;
    }
    try {
      const result = await collectOverSsh(connection);
      const incidents = await store.saveSshSnapshot(ownerId, serverId, result.snapshot, result.warning, result.containersAvailable);
      await sendIncidentNotifications(store, ownerId, incidents);
      publishWorkspaceUpdate(ownerId);
      sendJson(response, 200, { data: { connected: true, warning: result.warning ?? null } });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không thể kiểm tra kết nối SSH.';
      await store.markSshFailure(ownerId, serverId, message);
      publishWorkspaceUpdate(ownerId);
      sendJson(response, 502, { error: message });
    }
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/servers') {
    const [subscription, usage] = await Promise.all([store.billingSubscription(ownerId), store.billingUsage(ownerId)]);
    const planId = effectivePlanId(subscription);
    const plan = planCatalog[planId];
    if (usage.servers >= plan.limits.servers) { sendJson(response, 402, { error: `Gói ${plan.name} cho phép tối đa ${plan.limits.servers} VPS.` }); return; }
    const input = await readJson(request);
    const name = String(input.name ?? '').trim();
    const host = String(input.host ?? '').trim();
    const port = Number(input.port ?? 22);
    const username = String(input.username ?? '').trim();
    const privateKey = String(input.privateKey ?? '').trim();
    const passphrase = String(input.passphrase ?? '');
    const hostFingerprint = String(input.hostFingerprint ?? '').trim();
    if (!name || !host || !username || !privateKey || !hostFingerprint
      || name.length > 80 || privateKey.length > 64 * 1024 || passphrase.length > 4096
      || !/^-----BEGIN (?:OPENSSH|RSA|EC|DSA|ENCRYPTED)? PRIVATE KEY-----/.test(privateKey)
      || !/^SHA256:[A-Za-z0-9+/]{20,}=?$/.test(hostFingerprint)) {
      sendJson(response, 400, { error: 'Vui lòng nhập tên VPS, HOST, SSH USER, SSH KEY hợp lệ và xác nhận fingerprint của máy chủ.' });
      return;
    }
    try {
      validateSshTarget({ host, port, username });
      const created = await createWithinQuota(ownerId, store, 'servers', () => store.createSshServer(ownerId, { name, host, port, username, privateKey, passphrase, hostFingerprint }), undefined, user.id);
      if ('error' in created) { sendJson(response, 402, { error: created.error }); return; }
      const server = created.value;
      try {
        const result = await collectOverSsh({ name, host, port, username, privateKey, passphrase, hostFingerprint });
        const incidents = await store.saveSshSnapshot(ownerId, server.id, result.snapshot, result.warning, result.containersAvailable);
        await sendIncidentNotifications(store, ownerId, incidents);
      } catch (error) {
        await store.markSshFailure(ownerId, server.id, error instanceof Error ? error.message : 'Không thể kết nối SSH.');
      }
      const updated = (await store.servers(ownerId)).find((entry) => entry.id === server.id) ?? server;
      publishWorkspaceUpdate(ownerId);
      sendJson(response, 201, { data: updated });
    } catch (error) {
      sendJson(response, 400, { error: error instanceof Error ? error.message : 'Không thể lưu cấu hình SSH.' });
    }
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/monitors') {
    const [subscription, usage] = await Promise.all([store.billingSubscription(ownerId), store.billingUsage(ownerId)]);
    const planId = effectivePlanId(subscription);
    const plan = planCatalog[planId];
    if (usage.monitors >= plan.limits.monitors) { sendJson(response, 402, { error: `Gói ${plan.name} cho phép tối đa ${plan.limits.monitors} monitor.` }); return; }
    const input = await readJson(request);
    const name = String(input.name ?? '').trim();
    const target = String(input.target ?? '').trim();
    const type = String(input.type ?? 'http');
    if (!name || name.length > 80 || !target || target.length > 240) {
      sendJson(response, 400, { error: 'Vui lòng nhập tên giám sát và địa chỉ cần kiểm tra.' });
      return;
    }
    try { validateMonitorTarget(type, target); }
    catch (error) { sendJson(response, 400, { error: error instanceof Error ? error.message : 'Đích giám sát không hợp lệ.' }); return; }
    const created = await createWithinQuota(ownerId, store, 'monitors', () => store.createMonitor(ownerId, { name, target, type }), undefined, user.id);
    if ('error' in created) { sendJson(response, 402, { error: created.error }); return; }
    const monitor = created.value;
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 201, { data: monitor });
    return;
  }
  const deleteMonitorMatch = path.match(/^\/api\/v1\/monitors\/([^/]+)$/);
  if (request.method === 'DELETE' && deleteMonitorMatch) {
    const deleted = await store.deleteMonitor(ownerId, decodeURIComponent(deleteMonitorMatch[1]));
    if (!deleted) { sendJson(response, 404, { error: 'Không tìm thấy giám sát.' }); return; }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: { deleted: true } });
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/alert-channels/test') {
    if (rateLimited(`alert-test:${ownerId}`, 5)) {
      sendJson(response, 429, { error: 'Bạn đã gửi thử quá nhiều lần. Hãy đợi 15 phút rồi thử lại.' });
      return;
    }
    const parsed = parseAlertChannelInput(await readJson(request));
    if ('error' in parsed) {
      sendJson(response, 400, { error: parsed.error });
      return;
    }
    if (parsed.value.type === 'telegram') {
      const subscription = await store.billingSubscription(ownerId);
      const planId = effectivePlanId(subscription);
      if (!planCatalog[planId].features.telegramAlerts) {
        sendJson(response, 402, { error: 'Gửi thử Telegram có trong gói Agency và Pro.' }); return;
      }
    }
    try {
      await sendTestNotification(parsed.value);
      sendJson(response, 200, { data: { sent: true } });
    } catch {
      logger.warn('alert.test.failed', { ownerId, type: parsed.value.type });
      const guidance = parsed.value.type === 'telegram'
        ? 'Kiểm tra Bot Token, Chat ID và bảo đảm bot có quyền gửi tin nhắn.'
        : 'Kiểm tra máy chủ SMTP, cổng, thông tin đăng nhập và quyền gửi email.';
      sendJson(response, 502, { error: `Không gửi được tin nhắn thử. ${guidance}` });
    }
    return;
  }
  if (request.method === 'POST' && path === '/api/v1/alert-channels') {
    const [subscription, usage] = await Promise.all([store.billingSubscription(ownerId), store.billingUsage(ownerId)]);
    const planId = effectivePlanId(subscription);
    const plan = planCatalog[planId];
    if (usage.alertChannels >= plan.limits.alertChannels) { sendJson(response, 402, { error: `Gói ${plan.name} cho phép tối đa ${plan.limits.alertChannels} kênh thông báo.` }); return; }
    const parsed = parseAlertChannelInput(await readJson(request));
    if ('error' in parsed) {
      sendJson(response, 400, { error: parsed.error });
      return;
    }
    if (parsed.value.type === 'telegram' && !plan.features.telegramAlerts) {
      sendJson(response, 402, { error: 'Thông báo Telegram có trong gói Agency và Pro.' }); return;
    }
    const created = await createWithinQuota(ownerId, store, 'alertChannels', () => store.createAlertChannel(ownerId, parsed.value), parsed.value.type === 'telegram' ? 'telegramAlerts' : undefined, user.id);
    if ('error' in created) { sendJson(response, 402, { error: created.error }); return; }
    const channel = created.value;
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 201, { data: channel });
    return;
  }
  const deleteChannelMatch = path.match(/^\/api\/v1\/alert-channels\/([^/]+)$/);
  if (request.method === 'DELETE' && deleteChannelMatch) {
    const deleted = await store.deleteAlertChannel(ownerId, decodeURIComponent(deleteChannelMatch[1]));
    if (!deleted) {
      sendJson(response, 404, { error: 'Không tìm thấy kênh thông báo.' });
      return;
    }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: { deleted: true } });
    return;
  }
  const deleteIncidentMatch = path.match(/^\/api\/v1\/incidents\/([^/]+)$/);
  if (request.method === 'DELETE' && deleteIncidentMatch) {
    const deleted = await store.deleteIncident(ownerId, decodeURIComponent(deleteIncidentMatch[1]));
    if (!deleted) {
      sendJson(response, 404, { error: 'Không tìm thấy sự cố.' });
      return;
    }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: { deleted: true } });
    return;
  }
  const resolveMatch = path.match(/^\/api\/v1\/incidents\/([^/]+)\/resolve$/);
  if (request.method === 'POST' && resolveMatch) {
    const incident = await store.resolveIncident(ownerId, resolveMatch[1]);
    if (!incident) {
      sendJson(response, 404, { error: 'Không tìm thấy sự cố.' });
      return;
    }
    publishWorkspaceUpdate(ownerId);
    sendJson(response, 200, { data: incident });
    return;
  }
  sendJson(response, 404, { error: 'Không tìm thấy đường dẫn API.' });
}

async function handleStatic(request: IncomingMessage, response: ServerResponse, url: URL, root = publicRoot): Promise<void> {
  let requestedPath: string;
  try {
    const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    requestedPath = resolve(root, `.${pathname}`);
  } catch {
    response.writeHead(400);
    response.end('Đường dẫn không hợp lệ');
    return;
  }
  const relativePath = relative(root, requestedPath);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    response.writeHead(403);
    response.end('Không có quyền truy cập');
    return;
  }
  const normalizedPath = url.pathname.replace(/\/+$/, '') || '/';
  const isAppRoute = Object.values(pageRoutes).some((route) => route.path === normalizedPath)
    || /^\/report\/[A-Za-z0-9_-]{43}$/.test(normalizedPath);
  try {
    const content = readFileSync(isAppRoute ? join(root, 'index.html') : requestedPath);
    response.writeHead(200, {
      'content-type': isAppRoute ? mimeTypes['.html'] : mimeTypes[extname(requestedPath)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Không tìm thấy');
  }
}


export function closeWorkspaceEventClients(): void {
  for (const client of workspaceEventClients.keys()) client.end();
  workspaceEventClients.clear();
}

export function createHttpHandler(store: VpscopeStore) {
  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    let path = '/';
    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
      path = url.pathname;
      if (url.pathname.startsWith('/api/')) await handleApi(request, response, url, store);
      else if (request.method === 'GET' || request.method === 'HEAD') await handleStatic(request, response, url);
      else sendJson(response, 405, { error: 'Phương thức không được hỗ trợ.' });
    } catch (error) {
      const tooLarge = error instanceof Error && error.message === 'Request body is too large.';
      const invalidObject = error instanceof Error && error.message === 'JSON body must be an object.';
      const quotaLockBusy = error instanceof QuotaLockUnavailableError;
      const status = tooLarge ? 413 : error instanceof SyntaxError || invalidObject ? 400 : quotaLockBusy ? 503 : 500;
      const message = tooLarge || invalidObject ? error.message : status === 400 ? 'Dữ liệu JSON không hợp lệ.' : quotaLockBusy ? 'Đang xử lý thay đổi tài nguyên khác trong workspace. Hãy thử lại sau.' : 'Đã xảy ra lỗi máy chủ.';
      if (status >= 500) logger.error('api.request.failed', error, { method: request.method ?? 'UNKNOWN', path });
      if (response.headersSent || response.destroyed) return;
      sendJson(response, status, { error: message });
    }
  };
}
import { domainRequest } from './domains.js';
