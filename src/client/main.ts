import { mountDomains } from './domains';
import { commandsForCategory, setupCommandGroups, setupCommands, terminalCommandCategories, terminalQuickCommands, validQuickCommandArgument } from './terminal-commands';
import type { SetupOperatingSystem, SetupProvider, TerminalQuickCommand, TerminalQuickCommandArgument } from './terminal-commands';
import { addWorkspaceMember, cancelBillingSubscription, checkSshServer, createBillingCheckout, createDeploymentHook, createMonitor, createServer, createStatusReport, deleteDeploymentHook, deleteMaintenanceWindow, deleteMonitor, deleteStatusReport, endMaintenanceWindow, fetchBilling, fetchBillingOrder, fetchDeploymentHooks, fetchFeedbackInbox, fetchMonitorResults, fetchPublicStatusReport, fetchWorkspace, fetchWorkspaceMembers, getCurrentUser, login as loginAccount, logout as logoutAccount, previewSshFingerprint, registerAccount, removeWorkspaceMember, resolveIncident, setFeedbackStatus, submitFeedback, updateWorkspaceMemberRole, type AuthUser, type DeploymentHookList, type WorkspaceMemberList } from './api';
import { createAlertChannel, createMaintenanceWindow, deleteAlertChannel, deleteContainer, deleteIncident, deleteNetwork, deleteServer, testAlertChannel } from './api';
import { getPathForView, getViewForPath, pageRoutes, type ViewName } from '../shared/routes';
import { initializeLandingPage, landingPageMarkup } from './landing';
import type {
  AlertChannelInput, AlertChannelRecord, BillingSnapshot, ContainerRecord, FeedbackKind, FeedbackRecord, FeedbackStatus, IncidentRecord, MaintenanceWindowRecord, MonitorRecord, NetworkRecord, OverviewResponse, PortRecord, PublicStatusReport, ServerRecord, SshServerInput, StatusReportRecord,
} from '../shared/contracts';
import { effectivePlanId, type PlanDefinition } from '../shared/billing';

const app = document.querySelector<HTMLElement>('#app-content')!;
const appShell = document.querySelector<HTMLElement>('#app-shell')!;
const authRoot = document.querySelector<HTMLElement>('#auth-root')!;
const landingRoot = document.querySelector<HTMLElement>('#landing-root')!;
const dialogRoot = document.querySelector<HTMLElement>('#dialog-root')!;
const toastRegion = document.querySelector<HTMLElement>('#toast-region')!;
const state = {
  view: 'overview' as ViewName,
  query: '',
  filter: 'all',
  overview: null as OverviewResponse | null,
  servers: [] as ServerRecord[],
  containers: [] as ContainerRecord[],
  ports: [] as PortRecord[],
  networks: [] as NetworkRecord[],
  monitors: [] as MonitorRecord[],
  incidents: [] as IncidentRecord[],
  alertChannels: [] as AlertChannelRecord[],
  maintenanceWindows: [] as MaintenanceWindowRecord[],
  statusReports: [] as StatusReportRecord[],
  billing: null as BillingSnapshot | null,
  deploymentHookInfo: null as DeploymentHookList | null,
  workspaceMembers: null as WorkspaceMemberList | null,
};
let pendingSshInput: Omit<SshServerInput, 'hostFingerprint'> | null = null;
let pendingConfirmation: ((confirmed: boolean) => void) | null = null;
let confirmationTrigger: HTMLElement | null = null;
let confirmationElement: HTMLElement | null = null;
let activeSessionCleanup: (() => void) | null = null;
let currentUser: AuthUser | null = null;
let workspaceEvents: EventSource | null = null;
let pendingBillingReturnOrderId = new URLSearchParams(window.location.search).get('paymentOrder');

const iconPaths: Record<string, string> = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 17.5h.01M11 7.5h6M11 17.5h6"/>',
  container: '<path d="M4 8.5h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-10Z"/><path d="M8 8.5v-4h8v4M4 12h16M8 12v3m4-3v3m4-3v3"/>',
  ports: '<path d="M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0V8Zm7 10v3"/>',
  network: '<circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="12" cy="18" r="3"/><path d="m8.5 7.5 2 7m5-7-2 7m-4.5 0h6"/>',
  monitor: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8m-4-3v3m-5-9 3-3 3 5 3-4 2 2"/>',
  incident: '<path d="M12 3 2.8 19a1.4 1.4 0 0 0 1.2 2h16a1.4 1.4 0 0 0 1.2-2L12 3Z"/><path d="M12 9v4m0 3h.01"/>',
  reports: '<path d="M6 3h9l4 4v14H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v5h5M8 12h8m-8 4h8"/>',
  plan: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 1 4 16.5v-11Z"/><path d="M4 6h13M8 10h8m-8 4h5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.8-.7a8 8 0 0 1-1.7 1l-.3 1.9h-2.8l-.3-1.9a8 8 0 0 1-1.7-1l-1.8.7-1.4-2.4L7.1 15a8 8 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.8.7a8 8 0 0 1 1.7-1l.3-1.9h2.8l.3 1.9a8 8 0 0 1 1.7 1l1.8-.7 1.4 2.4-1.4 1.1a8 8 0 0 1-.1 2Z" transform="translate(-1 -1) scale(1.08)"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.4 1.6c-.9 1-2 1.2-2 2.9m0 3h.01"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12h4"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
  arrow: '<path d="M5 12h14m-7-7 7 7-7 7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  filter: '<path d="M4 7h16M7 12h10m-7 5h4"/>',
  cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 9h6v6H9zM9 1v4m6-4v4M9 19v4m6-4v4M1 9h4m-4 6h4m14-6h4m-4 6h4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
};

function icon(name: string, className = ''): string {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] ?? iconPaths.overview}</svg>`;
}

function escapeHtml(value: unknown): string {
  const replacements: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  };
  return String(value ?? '').replace(/[&<>"']/g, (character) => replacements[character] ?? character);
}

function showAuthScreen(mode: 'login' | 'register' = 'login', error = ''): void {
  app.replaceChildren();
  currentUser = null;
  document.title = `${mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'} · VPScope`;
  document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.setAttribute('content', 'noindex, nofollow, noarchive');
  workspaceEvents?.close();
  workspaceEvents = null;
  closeActiveSession();
  appShell.hidden = true;
  authRoot.hidden = false;
  authRoot.innerHTML = `<section class="auth-card">
    <div class="auth-brand"><span class="brand-mark"><span></span><span></span><span></span></span><strong>vpscope</strong></div>
    <div class="eyebrow">QUẢN LÝ HẠ TẦNG VPS</div>
    <h1>${mode === 'login' ? 'Đăng nhập VPScope' : 'Tạo tài khoản VPScope'}</h1>
    <p class="auth-description">${mode === 'login' ? 'Đăng nhập để xem các VPS và dữ liệu giám sát của bạn.' : 'Tài khoản đầu tiên sẽ tiếp nhận dữ liệu VPScope hiện có.'}</p>
    <form id="auth-form" data-mode="${mode}">
      <label class="form-field"><span>Email</span><input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="ban@example.com" /></label>
      <label class="form-field"><span>Mật khẩu</span><input name="password" type="password" required minlength="6" maxlength="128" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" placeholder="Tối thiểu 6 ký tự" /></label>
      ${mode === 'register' ? '<label class="form-field"><span>Mã đăng ký (nếu được yêu cầu)</span><input name="registrationToken" type="password" maxlength="256" autocomplete="off" /></label>' : ''}
      ${error ? `<p class="auth-error" role="alert">${escapeHtml(error)}</p>` : ''}
      <button class="button button-primary auth-submit" type="submit">${mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}</button>
    </form>
    <p class="auth-switch">${mode === 'login' ? 'Chưa có tài khoản?' : 'Đã có tài khoản?'} <button id="auth-mode-switch" type="button">${mode === 'login' ? 'Đăng ký' : 'Đăng nhập'}</button></p>
    <a class="auth-back-link ui-press ui-focus" href="/">← Về trang giới thiệu</a>
    <small class="auth-password-note">Mật khẩu cần từ 6 đến 128 ký tự. Kết nối được bảo vệ bằng phiên cookie HttpOnly.</small>
  </section>`;
  authRoot.querySelector<HTMLInputElement>('input[name="email"]')?.focus();
}

function showWorkspace(user: AuthUser): void {
  currentUser = user;
  if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  authRoot.hidden = true;
  appShell.hidden = false;
  const name = user.email.split('@')[0] || 'Tài khoản';
  const profileName = document.querySelector<HTMLElement>('#profile-name');
  const profileEmail = document.querySelector<HTMLElement>('#profile-email');
  const profileAvatar = document.querySelector<HTMLElement>('#profile-avatar');
  if (profileName) profileName.textContent = name;
  if (profileEmail) profileEmail.textContent = user.email;
  if (profileAvatar) profileAvatar.textContent = name.slice(0, 2).toUpperCase();
  workspaceEvents?.close();
  workspaceEvents = new EventSource('/api/v1/events');
  workspaceEvents.onopen = () => setLiveStatus('connected', 'Trực tiếp · cập nhật mỗi 10 giây');
  workspaceEvents.addEventListener('workspace-update', () => {
    setLiveStatus('connected', 'Trực tiếp · cập nhật mỗi 10 giây');
    void refreshData().catch((error: unknown) => showToast(error instanceof Error ? error.message : 'Không tải được dữ liệu mới.', 'error'));
  });
  workspaceEvents.onerror = () => setLiveStatus('disconnected', 'Đang kết nối lại…');
  void refreshData().catch((error: unknown) => showToast(error instanceof Error ? error.message : 'Không thể tải dữ liệu.', 'error'));
  if (pendingBillingReturnOrderId) {
    const orderId = pendingBillingReturnOrderId;
    pendingBillingReturnOrderId = null;
    if (orderId.length <= 64) void handleBillingReturn(orderId);
  }
}

async function initializeAuthentication(): Promise<void> {
  const authMode = new URLSearchParams(window.location.search).get('auth') === 'register' ? 'register' : 'login';
  try {
    const result = await getCurrentUser();
    if (result.data) showWorkspace(result.data);
    else showAuthScreen(authMode);
  } catch {
    showAuthScreen(authMode, 'Không thể kết nối VPScope. Kiểm tra API và thử tải lại trang.');
  }
}

async function refreshData(): Promise<void> {
  const [workspace, billing, deploymentHookInfo, workspaceMembers] = await Promise.all([fetchWorkspace(), fetchBilling(), fetchDeploymentHooks(), fetchWorkspaceMembers()]);
  Object.assign(state, workspace, { billing: billing.data, deploymentHookInfo: deploymentHookInfo.data, workspaceMembers: workspaceMembers.data });
  render();
}

async function handleBillingReturn(orderId: string): Promise<void> {
  try {
    let order = await fetchBillingOrder(orderId);
    for (let attempt = 0; attempt < 4 && order.data.status === 'pending'; attempt += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      order = await fetchBillingOrder(orderId);
    }
    await refreshData();
    if (order.data.status === 'paid') showToast('Thanh toán thành công. Gói VPScope đã được kích hoạt.');
    else if (order.data.status === 'pending') showToast('MoMo đang xác nhận giao dịch. Trang gói dịch vụ sẽ cập nhật khi nhận được kết quả.');
    else showToast('Giao dịch chưa hoàn tất. Bạn có thể chọn lại gói để thử thanh toán.', 'error');
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Không thể kiểm tra giao dịch MoMo.', 'error');
  }
}

const statusLabels: Record<string, string> = {
  online: 'Đang hoạt động', offline: 'Mất kết nối', pending: 'Đang chờ',
  running: 'Đang chạy', exited: 'Đã dừng', created: 'Đã tạo', restarting: 'Đang khởi động lại',
  paused: 'Đã tạm dừng', dead: 'Không hoạt động', unknown: 'Chưa có dữ liệu', unavailable: 'Chưa xác định',
  healthy: 'Ổn định', unhealthy: 'Có lỗi', starting: 'Đang kiểm tra',
  'not-configured': 'Chưa cấu hình', up: 'Đang hoạt động', failing: 'Đang lỗi',
  resolved: 'Đã xử lý', open: 'Đang mở',
};

function statusPill(status: string, label?: string): string {
  const normalized = status.toLowerCase().replaceAll(' ', '-');
  const source = label ?? status;
  const text = statusLabels[source.toLowerCase()] ?? source;
  return `<span class="status-pill status-${escapeHtml(normalized)}"><i></i>${escapeHtml(text)}</span>`;
}

function openIncidentCount(incidents: IncidentRecord[] = state.incidents): number {
  return new Set(incidents.filter((incident) => incident.status === 'open').map((incident) => incident.groupId ?? incident.id)).size;
}

function progress(value: number, tone = ''): string {
  return `<div class="progress-track ${tone}"><span style="width:${Math.max(0, Math.min(100, value))}%"></span></div>`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unitIndex = Math.max(0, Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1));
  const value = bytes / (1024 ** unitIndex);
  return `${value.toFixed(value >= 100 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Chưa có dữ liệu';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Chưa xác định';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date);
}

function toLocalDateTimeInput(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function localizedDateTimeField(name: string, label: string, date: Date): string {
  const id = `datetime-${name}`;
  return `<div class="form-field localized-datetime-form-field"><label for="${id}">${escapeHtml(label)}</label><div class="localized-datetime-field">
    <span class="localized-datetime-value" aria-hidden="true">${escapeHtml(formatDateTime(date.toISOString()))}</span>
    <input id="${id}" name="${escapeHtml(name)}" type="datetime-local" lang="vi" step="60" required value="${escapeHtml(toLocalDateTimeInput(date))}" aria-label="${escapeHtml(`${label}, ngày/tháng/năm và giờ 24 tiếng`)}" />
    <button class="localized-datetime-trigger" type="button" data-action="open-date-picker" aria-label="Mở lịch chọn ${escapeHtml(label.toLowerCase())}" title="Mở lịch chọn ngày giờ">${icon('calendar')}</button>
  </div></div>`;
}

function updateLocalizedDateTimeDisplay(input: HTMLInputElement): void {
  const display = input.closest<HTMLElement>('.localized-datetime-field')?.querySelector<HTMLElement>('.localized-datetime-value');
  if (!display) return;
  if (!input.value) {
    display.textContent = 'Chọn ngày giờ';
    return;
  }
  const date = new Date(input.value);
  display.textContent = Number.isNaN(date.getTime()) ? 'Ngày giờ không hợp lệ' : formatDateTime(date.toISOString());
}

function formatDateTimesInText(value: string): string {
  return value.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g, (timestamp) => formatDateTime(timestamp));
}

function metricCard(label: string, value: string, symbol: string, tone: string, href: ViewName): string {
  return `<button class="metric-card ${tone}" data-view="${href}" type="button"><div class="metric-top"><span class="metric-label">${label}</span><span class="metric-icon">${icon(symbol)}</span></div><div class="metric-value">${value}</div></button>`;
}

function serverRows(servers: ServerRecord[], withActions = false): string {
  if (!servers.length) return `<tr><td colspan="${withActions ? 8 : 7}"><div class="empty-inline">Không tìm thấy VPS phù hợp.</div></td></tr>`;
  return servers.map((server) => {
    const diskTotal = server.diskTotal ?? 0;
    const diskUsed = Math.min(server.diskUsed ?? 0, diskTotal);
    const diskPercent = diskTotal > 0 ? Math.round(diskUsed / diskTotal * 100) : 0;
    const cpuCores = server.cpuCores ?? 0;
    const cpuUsed = cpuCores > 0 ? Number((server.cpu * cpuCores / 100).toFixed(1)) : 0;
    const cpuUsage = cpuCores > 0 ? `${cpuUsed} / ${cpuCores} vCPU` : '';
    const memoryTotal = server.memoryTotal ?? 0;
    const memoryUsed = Math.min(server.memoryUsed ?? 0, memoryTotal);
    const memoryUsage = memoryTotal > 0
      ? `${memoryUsed > 0 ? formatBytes(memoryUsed) : '0 B'} / ${formatBytes(memoryTotal)}`
      : '';
    const serverName = withActions && server.sshPort
      ? `<button class="server-name-button" data-action="open-terminal" data-id="${escapeHtml(server.id)}" data-name="${escapeHtml(server.name)}">${escapeHtml(server.name)}</button>`
      : `<strong>${escapeHtml(server.name)}</strong>`;
    return `<tr>
    <td data-label="VPS"><div class="server-cell"><span class="server-glyph">${icon('server')}</span><span>${serverName}<small>${escapeHtml(server.hostname)}</small></span></div></td>
    <td data-label="Khu vực"><span class="region-cell">${escapeHtml(server.region)}</span><small class="cell-subtext">${escapeHtml(server.os)}</small></td><td data-label="SSH">${statusPill(server.status)}</td>
    <td data-label="CPU"><div class="resource-cell"><span>${server.status === 'online' ? `${server.cpu}%` : '—'}</span>${progress(server.status === 'online' ? server.cpu : 0, server.cpu > 70 ? 'progress-warn' : '')}</div>${withActions && cpuUsage ? `<small class="cell-subtext resource-total">${cpuUsage}</small>` : ''}</td>
    <td data-label="RAM"><div class="resource-cell"><span>${server.status === 'online' ? `${server.memory}%` : '—'}</span>${progress(server.status === 'online' ? server.memory : 0, server.memory > 80 ? 'progress-warn' : '')}</div>${withActions && memoryUsage ? `<small class="cell-subtext resource-total">${memoryUsage}</small>` : ''}</td>
    <td data-label="Ổ đĩa / dung lượng"><div class="resource-cell"><span>${server.status === 'online' && diskTotal > 0 ? `${diskPercent}%` : '—'}</span>${progress(server.status === 'online' ? diskPercent : 0, diskPercent > 80 ? 'progress-warn' : '')}</div><small class="cell-subtext">${server.status === 'online' && diskTotal > 0 ? `${formatBytes(diskUsed)} / ${formatBytes(diskTotal)}` : 'Dung lượng ổ đĩa'}</small></td>
    <td data-label="Container"><span class="container-count">${server.containers}</span>${withActions ? '<small class="cell-subtext">container</small>' : ''}</td>
    ${withActions ? `<td data-label="Thao tác"><div class="server-row-actions">${server.sshPort ? `<button class="text-button server-action" type="button" data-action="open-terminal" data-id="${escapeHtml(server.id)}" data-name="${escapeHtml(server.name)}">Mở terminal</button><button class="text-button server-action" type="button" data-action="check-ssh" data-id="${escapeHtml(server.id)}">Kiểm tra SSH</button>` : '<span class="source-label">Dữ liệu mẫu</span>'}<button class="text-button server-action danger-action" type="button" data-action="delete-server" data-id="${escapeHtml(server.id)}" data-name="${escapeHtml(server.name)}">Xóa VPScope</button></div></td>` : ''}
  </tr>`;
  }).join('');
}

function singleIncidentRow(incident: IncidentRecord, compact = false): string {
  return `<article class="incident-row ${compact ? 'incident-row-compact' : ''}">
    <span class="incident-mark incident-${escapeHtml(incident.severity)}">${icon(incident.type === 'container' ? 'container' : incident.type === 'ssh' ? 'server' : 'incident')}</span>
    <div class="incident-copy"><div class="incident-title-line"><strong>${escapeHtml(incident.title)}</strong></div><p>${escapeHtml(formatDateTimesInText(incident.detail))}</p>
      <div class="incident-meta"><span>${escapeHtml(incident.resource)}</span><span class="meta-dot">·</span><span>${escapeHtml(incident.serverName)}</span><span class="meta-dot">·</span><span>${escapeHtml(formatDateTime(incident.startedAt))}</span></div></div>
    <div class="incident-row-controls">${statusPill(incident.status)}${incident.status === 'open' ? `<button class="text-button resolve-button" type="button" data-action="resolve-incident" data-id="${escapeHtml(incident.id)}">${icon('check')}Đánh dấu đã xử lý</button>` : ''}${!compact ? `<button class="text-button danger-action delete-incident-action" type="button" data-action="delete-incident" data-id="${escapeHtml(incident.id)}" data-name="${escapeHtml(incident.title)}">Xóa</button>` : ''}</div>
  </article>`;
}

function incidentRows(incidents: IncidentRecord[], compact = false): string {
  if (!incidents.length) return `<div class="empty-state"><span class="empty-icon">${icon('check')}</span><strong>Không có sự cố</strong><p>Không có sự cố nào phù hợp với bộ lọc này.</p></div>`;
  const groups = new Map<string, IncidentRecord[]>();
  const ungrouped: IncidentRecord[] = [];
  for (const incident of incidents) {
    if (incident.groupId?.startsWith('maintenance:')) groups.set(incident.groupId, [...(groups.get(incident.groupId) ?? []), incident]);
    else ungrouped.push(incident);
  }
  const groupedRows = [...groups.values()].map((records) => {
    const pending = openIncidentCount(records);
    const summary = records.find((incident) => incident.type === 'maintenance-summary');
    const events = records.filter((incident) => incident.type !== 'maintenance-summary');
    const first = summary ?? records[0]!;
    const maintenanceName = state.maintenanceWindows.find((window) => `maintenance:${window.id}` === first.groupId)?.name;
    const heading = summary?.title ?? `${maintenanceName ?? first.serverName} · ${events.length} sự kiện trong thời gian bảo trì`;
    return `<details class="incident-deploy-group" ${compact ? '' : 'open'}><summary><strong>${escapeHtml(heading)}</strong><span>${escapeHtml(formatDateTime(first.startedAt))}</span>${statusPill(pending ? 'open' : 'resolved', pending ? `${pending} đang mở` : 'Đã xử lý')}</summary><div class="incident-deploy-children">${summary ? singleIncidentRow(summary, compact) : ''}${events.map((incident) => singleIncidentRow(incident, compact)).join('')}</div></details>`;
  });
  return [...groupedRows, ...ungrouped.map((incident) => singleIncidentRow(incident, compact))].join('');
}

function renderOverview(): string {
  const totals = state.overview?.totals;
  if (!totals) return '<div class="loading-state">Đang tải dữ liệu…</div>';
  const openIncidents = state.incidents.filter((incident) => incident.status === 'open');
  const running = state.containers.filter((container) => container.status === 'running').length;
  return `<div class="metric-grid">
      ${metricCard('VPS đang kết nối', `${totals.onlineServers}<span class="metric-denominator">/${totals.servers}</span>`, 'server', 'metric-blue', 'servers')}
      ${metricCard('Container đang chạy', String(totals.runningContainers), 'container', 'metric-purple', 'containers')}
      ${metricCard('Port trên mọi giao diện', String(totals.allInterfacePorts), 'ports', 'metric-teal', 'ports')}
      ${metricCard('Sự cố đang mở', String(totals.openIncidents), 'incident', 'metric-orange', 'incidents')}
    </div>
    <div class="overview-grid"><section class="panel server-panel"><div class="panel-heading"><div><h2>Tình trạng VPS</h2></div><button class="subtle-link" data-view="servers">Xem tất cả ${icon('arrow')}</button></div>
      <div class="table-wrap"><table class="data-table server-table overview-server-table"><thead><tr><th>VPS</th><th>KHU VỰC</th><th>SSH</th><th>CPU</th><th>RAM</th><th>Ổ ĐĨA / DUNG LƯỢNG</th><th>DOCKER</th></tr></thead><tbody>${serverRows(state.servers.slice(0, 4))}</tbody></table></div></section>
      <section class="panel incidents-panel"><div class="panel-heading"><div><h2>Cần xử lý <span class="heading-count">${openIncidentCount(openIncidents)}</span></h2></div><button class="icon-plain" data-view="incidents" aria-label="Xem sự cố">${icon('arrow')}</button></div>
        <div class="incident-list incident-list-compact">${incidentRows(openIncidents, true)}</div><div class="panel-bottom-link"><button data-view="incidents">Xem lịch sử sự cố ${icon('arrow')}</button></div></section></div>
    <section class="panel workload-panel"><div class="panel-heading"><div><h2>Hoạt động container</h2></div><button class="subtle-link" data-view="containers">Xem container ${icon('arrow')}</button></div>
      <div class="workload-overview"><div class="workload-summary"><div class="workload-number">${state.containers.length}<span>tổng container</span></div><div class="workload-legend"><span><i class="legend-running"></i>${running} đang chạy</span><span><i class="legend-warning"></i>${state.containers.length - running} cần xử lý</span></div></div>
      <div class="workload-bars">${state.containers.slice(0, 7).map((container, index) => `<div class="workload-bar-item"><span>${escapeHtml(container.name)}</span><i class="${container.status === 'running' ? '' : 'bar-warning'}" style="height:${Math.max(18, Math.min(100, container.cpu * 1.2 + 22))}%;animation-delay:${index * 45}ms"></i></div>`).join('')}</div></div></section>
    `;
}

function toolbar(placeholder: string, filters: { value: string; label: string }[], action = ''): string {
  return `<div class="list-toolbar"><label class="search-field">${icon('search')}<input id="list-search" type="search" value="${escapeHtml(state.query)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" /></label>
    ${filters.length ? `<label class="filter-select">${icon('filter')}<select id="list-filter">${filters.map((item) => `<option value="${escapeHtml(item.value)}" ${state.filter === item.value ? 'selected' : ''}>${escapeHtml(item.label)}</option>`).join('')}</select>${icon('chevron')}</label>` : ''}${action}</div>`;
}

function renderServers(): string {
  const query = state.query.toLowerCase();
  const records = state.servers.filter((server) => `${server.name} ${server.hostname} ${server.region} ${server.os}`.toLowerCase().includes(query) && (state.filter === 'all' || server.status === state.filter));
  const connectionWarnings = state.servers.filter((server) => server.sshPort && server.connectionError);
  const warningPanel = connectionWarnings.length
    ? `<div class="information-note note-warning">${icon('incident')}<span>${connectionWarnings.map((server) => `<strong>${escapeHtml(server.status === 'online' ? 'Thiếu dữ liệu Docker' : 'Lỗi kết nối SSH')} · ${escapeHtml(server.name)}:</strong> ${escapeHtml(server.connectionError)}`).join('<br/>')}</span></div>`
    : '';
  return `${toolbar('Tìm theo tên, host hoặc khu vực', [{ value: 'all', label: 'Tất cả trạng thái SSH' }, { value: 'online', label: 'Đang hoạt động' }, { value: 'offline', label: 'Mất kết nối' }, { value: 'pending', label: 'Đang chờ' }], `<button class="button button-primary toolbar-create" data-action="add-server">${icon('plus')}Thêm VPS</button>`)}${warningPanel}
    <section class="panel list-panel"><div class="list-panel-heading"><div><strong>${records.length} VPS</strong><span> · ${state.servers.filter((server) => server.status === 'online').length} đang hoạt động</span></div></div>
      <div class="table-wrap"><table class="data-table server-table"><thead><tr><th>VPS</th><th>KHU VỰC</th><th>SSH</th><th>CPU</th><th>RAM</th><th>Ổ ĐĨA / DUNG LƯỢNG</th><th>DOCKER</th><th>THAO TÁC</th></tr></thead><tbody>${serverRows(records, true)}</tbody></table></div></section>`;
}

function renderContainers(): string {
  const query = state.query.toLowerCase();
  const records = state.containers.filter((container) => `${container.name} ${container.image} ${container.serverName} ${container.networks.join(' ')}`.toLowerCase().includes(query) && (state.filter === 'all' || container.status === state.filter));
  const rows = records.length ? records.map((container) => `<tr><td data-label="Container / image"><div class="server-cell"><span class="container-glyph">${icon('container')}</span><span><strong>${escapeHtml(container.name)}</strong><small>${escapeHtml(container.image)}</small></span></div></td>
    <td data-label="VPS"><span class="mono-text">${escapeHtml(container.serverName)}</span></td><td data-label="Trạng thái">${statusPill(container.status)}</td><td data-label="Healthcheck">${statusPill(container.health, container.health)}</td>
    <td data-label="CPU / RAM"><div class="container-resource-values"><span class="numeric-cell">${container.cpu.toFixed(1)}%</span><span class="numeric-cell">${escapeHtml(container.memory)}</span></div></td>
    <td data-label="Mạng"><span class="network-chips">${container.networks.map((network) => `<span>${escapeHtml(network)}</span>`).join('')}</span></td>
    <td data-label="Thao tác"><div class="container-row-actions"><button class="text-button log-button" type="button" data-action="open-container-logs" data-server-id="${escapeHtml(container.serverId)}" data-container-id="${escapeHtml(container.dockerId ?? '')}" data-name="${escapeHtml(container.name)}" data-server-name="${escapeHtml(container.serverName)}" ${container.dockerId ? '' : 'disabled'}>Xem log</button><button class="text-button danger-action" type="button" data-action="delete-container" data-server-id="${escapeHtml(container.serverId)}" data-container-id="${escapeHtml(container.dockerId ?? '')}" data-name="${escapeHtml(container.name)}" data-server-name="${escapeHtml(container.serverName)}" ${container.dockerId ? '' : 'disabled'}>Xóa</button></div></td></tr>`).join('') : '<tr><td colspan="7"><div class="empty-inline">Không tìm thấy container phù hợp.</div></td></tr>';
  return `${toolbar('Tìm container, image hoặc VPS', [{ value: 'all', label: 'Tất cả trạng thái' }, { value: 'running', label: 'Đang chạy' }, { value: 'exited', label: 'Đã dừng' }, { value: 'restarting', label: 'Đang khởi động lại' }])}
    <section class="panel list-panel"><div class="list-panel-heading"><div><strong>${records.length} container</strong><span> · ${state.containers.filter((container) => container.status === 'running').length} đang chạy</span></div></div>
      <div class="table-wrap"><table class="data-table container-table"><thead><tr><th>CONTAINER / IMAGE</th><th>VPS</th><th>TRẠNG THÁI</th><th>HEALTHCHECK</th><th>CPU / RAM</th><th>MẠNG</th><th>THAO TÁC</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function renderPorts(): string {
  const query = state.query.toLowerCase();
  const matchingPorts = state.ports.filter((port) => `${port.hostPort} ${port.containerPort} ${port.protocol} ${port.binding} ${port.container} ${port.serverName}`.toLowerCase().includes(query) && (state.filter === 'all' || port.bindingScope === state.filter));
  const grouped = new Map<string, PortRecord[]>();
  for (const port of matchingPorts) {
    const key = JSON.stringify([port.serverId, port.hostPort, port.containerPort, port.protocol.toLowerCase(), port.container, port.source]);
    grouped.set(key, [...(grouped.get(key) ?? []), port]);
  }
  const records = [...grouped.values()];
  const scopeLabels: Record<PortRecord['bindingScope'], string> = {
    'All interfaces': 'Mọi giao diện',
    'Loopback only': 'Chỉ loopback',
    'Private address': 'Địa chỉ riêng',
    'Specific address': 'Địa chỉ cụ thể',
  };
  const rows = records.length ? records.map((group) => {
    const port = group[0]!;
    const bindings = [...new Map(group.map((item) => [JSON.stringify([item.binding, item.bindingScope]), item])).values()];
    const bindingRows = bindings.map((item) => {
      const scopeClass = item.bindingScope === 'All interfaces' ? 'scope-all' : item.bindingScope === 'Loopback only' ? 'scope-loopback' : item.bindingScope === 'Private address' ? 'scope-private' : 'scope-specific';
      return `<div class="port-binding-item"><code>${escapeHtml(item.binding)}</code><span class="port-map-arrow">→</span><strong>${port.containerPort}</strong><span class="scope-pill ${scopeClass}"><i></i>${escapeHtml(scopeLabels[item.bindingScope])}</span></div>`;
    }).join('');
    return `<tr><td data-label="Port trên VPS"><span class="port-number">${port.hostPort}<small>/${escapeHtml(port.protocol.toLowerCase())}</small></span></td>
      <td data-label="Binding → port container"><div class="port-binding-list">${bindingRows}</div></td>
      <td data-label="Container"><span class="mono-text">${escapeHtml(port.container)}</span></td><td data-label="VPS"><span class="mono-text">${escapeHtml(port.serverName)}</span></td>
      <td data-label="Nguồn"><span class="source-label">${escapeHtml(port.source === 'Docker publish' ? 'Docker công bố' : port.source)}</span></td></tr>`;
  }).join('') : '<tr><td colspan="5"><div class="empty-inline">Không tìm thấy port đã công bố phù hợp.</div></td></tr>';
  return `${toolbar('Tìm port, container hoặc VPS', [{ value: 'all', label: 'Tất cả phạm vi địa chỉ' }, { value: 'All interfaces', label: 'Mọi giao diện' }, { value: 'Loopback only', label: 'Chỉ loopback' }, { value: 'Private address', label: 'Địa chỉ riêng' }, { value: 'Specific address', label: 'Địa chỉ cụ thể' }])}
    <section class="panel list-panel"><div class="list-panel-heading"><div><strong>${records.length} port mapping</strong></div></div>
      <div class="table-wrap"><table class="data-table port-table"><thead><tr><th>PORT TRÊN VPS</th><th>BINDING → PORT CONTAINER</th><th>CONTAINER</th><th>VPS</th><th>NGUỒN</th></tr></thead><tbody>${rows}</tbody></table></div></section>
    `;
}

function renderNetworks(): string {
  const query = state.query.toLowerCase();
  const records = state.networks.filter((network) => `${network.name} ${network.serverName} ${network.driver} ${network.subnet} ${network.containers.join(' ')}`.toLowerCase().includes(query));
  const cards = records.map((network) => {
    const members = network.containers.map((name) => `<span>${icon('container')}${escapeHtml(name)}</span>`).join('');
    const memberList = network.containers.length > 6
      ? `<details class="network-member-details"><summary>Xem danh sách container</summary><div class="member-list">${members}</div></details>`
      : `<div class="member-list">${members}</div>`;
    return `<article class="network-card"><div class="network-card-top"><span class="network-card-icon">${icon('network')}</span><div><h3>${escapeHtml(network.name)}</h3><p>${escapeHtml(network.serverName)}</p></div><span class="network-driver">${escapeHtml(network.driver)}</span><button class="text-button danger-action network-delete-action" type="button" data-action="delete-network" data-server-id="${escapeHtml(network.serverId)}" data-network-id="${escapeHtml(network.networkId ?? '')}" data-name="${escapeHtml(network.name)}" data-server-name="${escapeHtml(network.serverName)}" ${network.networkId ? '' : 'disabled'}>Xóa</button></div>
    <div class="network-details"><span>DẢI MẠNG</span><code>${escapeHtml(network.subnet)}</code><span>PHẠM VI</span><span class="network-visibility"><i class="${network.internal ? 'visibility-private' : 'visibility-shared'}"></i>${network.internal ? 'Mạng nội bộ' : 'Mạng kết nối'}</span></div>
    <div class="network-members"><div class="network-members-head"><strong>Container được kết nối</strong><span>${network.containers.length}</span></div>${memberList}</div></article>`;
  }).join('');
  return `${toolbar('Tìm mạng, container hoặc VPS', [])}<div class="network-grid">${cards || '<div class="empty-state network-empty"><span class="empty-icon">⌕</span><strong>Không tìm thấy mạng</strong><p>Thử từ khóa khác.</p></div>'}</div>`;
}

function renderMonitors(): string {
  const query = state.query.toLowerCase();
  const records = state.monitors.filter((monitor) => `${monitor.name} ${monitor.target} ${monitor.type}`.toLowerCase().includes(query) && (state.filter === 'all' || monitor.status === state.filter));
  const emptyState = state.query || state.filter !== 'all'
    ? '<div class="empty-state network-empty"><span class="empty-icon">⌕</span><strong>Không có giám sát phù hợp</strong><p>Thử từ khóa hoặc trạng thái khác.</p></div>'
    : `<div class="empty-state monitor-empty-state"><span class="empty-icon">${icon('monitor')}</span><strong>Chưa có giám sát nào</strong><p>Tạo HTTP, HTTPS hoặc TCP monitor để theo dõi dịch vụ.</p><button class="button button-primary monitor-empty-action" type="button" data-action="add-monitor">${icon('plus')}Tạo giám sát đầu tiên</button></div>`;
  const cards = records.map((monitor) => `<article class="monitor-card"><div class="monitor-card-heading"><span class="monitor-type-icon">${icon(monitor.type === 'http' ? 'globe' : monitor.type === 'tcp' ? 'ports' : 'container')}</span>
    <div><strong>${escapeHtml(monitor.name)}</strong><small>${escapeHtml(monitor.target)}</small></div></div>
    <div class="monitor-status-row">${statusPill(monitor.status, monitor.status === 'up' ? 'Đang hoạt động' : monitor.status === 'failing' ? 'Đang lỗi' : 'Chờ kiểm tra')}<span class="monitor-response">${monitor.responseTime === null ? '—' : `${monitor.responseTime} ms`}</span></div>
    ${monitor.lastError ? `<p class="monitor-last-error">${escapeHtml(monitor.lastError)}</p>` : ''}
    <div class="monitor-card-footer"><span>Mỗi ${monitor.interval} giây</span><span>${monitor.lastChecked ? `Kiểm tra lúc ${escapeHtml(formatDateTime(monitor.lastChecked))}` : 'Đang chờ kiểm tra'}</span></div>
    <div class="monitor-card-actions"><button class="text-button" type="button" data-action="monitor-history" data-id="${escapeHtml(monitor.id)}" data-name="${escapeHtml(monitor.name)}">Lịch sử</button><button class="text-button danger-action" type="button" data-action="delete-monitor" data-id="${escapeHtml(monitor.id)}" data-name="${escapeHtml(monitor.name)}">Xóa</button></div></article>`).join('');
  return `${toolbar('Tìm giám sát theo tên hoặc địa chỉ', [{ value: 'all', label: 'Tất cả trạng thái' }, { value: 'up', label: 'Đang hoạt động' }, { value: 'failing', label: 'Đang lỗi' }, { value: 'pending', label: 'Chờ kiểm tra' }], `<button class="button button-primary toolbar-create" data-action="add-monitor">${icon('plus')}Tạo giám sát</button>`)}
    <div class="monitor-grid">${cards || emptyState}</div>`;
}

async function openMonitorHistory(monitorId: string, monitorName: string): Promise<void> {
  dialogRoot.innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal monitor-history-modal" role="dialog" aria-modal="true" aria-labelledby="monitor-history-title">
    <div class="modal-heading"><div><div class="eyebrow">KẾT QUẢ KIỂM TRA</div><h2 id="monitor-history-title">${escapeHtml(monitorName)}</h2></div><button class="icon-plain" type="button" data-action="close-modal" aria-label="Đóng">${icon('close')}</button></div>
    <div class="monitor-history-content">Đang tải lịch sử…</div><div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Đóng</button></div>
  </section></div>`;
  try {
    const response = await fetchMonitorResults(monitorId);
    const content = dialogRoot.querySelector<HTMLElement>('.monitor-history-content');
    if (!content) return;
    content.innerHTML = response.data.length ? `<div class="monitor-results-list">${response.data.map((result) => `<article class="monitor-result-row">
      <span>${statusPill(result.status, result.status === 'up' ? 'Đang hoạt động' : 'Đang lỗi')}</span><time>${escapeHtml(formatDateTime(result.checkedAt))}</time>
      <span>${result.responseTime === null ? '—' : `${result.responseTime} ms`}</span>${result.errorMessage ? `<p>${escapeHtml(result.errorMessage)}</p>` : ''}
    </article>`).join('')}</div>` : '<div class="alert-channel-empty">Chưa có kết quả kiểm tra.</div>';
  } catch (error) {
    const content = dialogRoot.querySelector<HTMLElement>('.monitor-history-content');
    if (content) content.textContent = error instanceof Error ? error.message : 'Không thể tải lịch sử monitor.';
  }
}

function renderIncidents(): string {
  const query = state.query.toLowerCase();
  const records = state.incidents.filter((incident) => `${incident.title} ${incident.resource} ${incident.serverName} ${incident.detail}`.toLowerCase().includes(query) && (state.filter === 'all' || incident.status === state.filter));
  const now = Date.now();
  const activeWindows = state.maintenanceWindows.filter((window) => window.status !== 'completed');
  const serverOptions = state.servers.map((server) => `<option value="${escapeHtml(server.id)}">${escapeHtml(server.name)}</option>`).join('');
  const windows = activeWindows.length ? activeWindows.map((window) => `<article class="maintenance-row"><div><strong>${escapeHtml(window.name)}</strong><small>${escapeHtml(window.serverName)} · ${window.status === 'active' ? 'Đang bảo trì' : 'Đã lên lịch'} · ${escapeHtml(formatDateTime(window.startsAt))} – ${escapeHtml(formatDateTime(window.endsAt))}</small></div>${window.status === 'active' ? `<button class="text-button" type="button" data-action="end-maintenance" data-id="${escapeHtml(window.id)}">Kết thúc</button>` : `<button class="text-button danger-action" type="button" data-action="cancel-maintenance" data-id="${escapeHtml(window.id)}" data-name="${escapeHtml(window.name)}">Hủy</button>`}</article>`).join('') : '<p class="maintenance-empty">Chưa có lịch bảo trì sắp tới.</p>';
  return `${toolbar('Tìm sự cố hoặc tài nguyên liên quan', [{ value: 'all', label: 'Tất cả sự cố' }, { value: 'open', label: 'Đang mở' }, { value: 'resolved', label: 'Đã xử lý' }])}
    <section class="panel maintenance-panel"><div class="list-panel-heading"><div><strong>Bảo trì và triển khai</strong><span> · Gộp cảnh báo container trong khoảng này</span></div></div>
      <form id="maintenance-form" class="maintenance-form"><label class="form-field"><span>Tên đợt</span><input name="name" required maxlength="100" placeholder="Triển khai bản production" /></label><label class="form-field"><span>VPS</span><select name="serverId"><option value="">Tất cả VPS</option>${serverOptions}</select></label>
        ${localizedDateTimeField('startsAt', 'Bắt đầu', new Date(now + 60_000))}${localizedDateTimeField('endsAt', 'Kết thúc', new Date(now + 31 * 60_000))}
        <button class="button button-secondary" type="submit">Đặt lịch bảo trì</button></form><div class="maintenance-list">${windows}</div></section>
    <section class="panel incident-history"><div class="list-panel-heading"><div><strong>${records.length} sự cố</strong><span> · ${openIncidentCount(state.incidents)} đang mở</span></div></div><div class="incident-list">${incidentRows(records)}</div></section>`;
}

function renderReports(): string {
  const now = new Date();
  const from = new Date(now.getTime() - (state.billing?.plan.limits.retentionDays ?? 1) * 24 * 60 * 60_000);
  const serverOptions = state.servers.map((server) => `<option value="${escapeHtml(server.id)}">${escapeHtml(server.name)}</option>`).join('');
  const brandingFields = state.billing?.plan.features.brandedReports
    ? '<label class="form-field"><span>Tên thương hiệu agency</span><input name="brandName" maxlength="80" placeholder="Tên công ty của bạn" /></label><label class="form-field"><span>Logo HTTPS (không bắt buộc)</span><input name="logoUrl" type="url" placeholder="https://example.com/logo.png" /></label>'
    : '';
  const reports = state.statusReports.length ? state.statusReports.map((report) => `<article class="status-report-row"><div class="status-report-copy"><strong>${escapeHtml(report.title)}</strong><small>${escapeHtml(report.serviceName)} · ${report.eventCount} mốc · tạo ${escapeHtml(formatDateTime(report.createdAt))}</small><code>${escapeHtml(new URL(report.sharePath, window.location.origin).href)}</code></div><button class="text-button" type="button" data-action="copy-status-report" data-url="${escapeHtml(report.sharePath)}">Sao chép liên kết</button><button class="text-button danger-action" type="button" data-action="delete-status-report" data-id="${escapeHtml(report.id)}" data-name="${escapeHtml(report.title)}">Xóa</button></article>`).join('') : '<p class="maintenance-empty">Chưa tạo báo cáo chia sẻ.</p>';
  return `<section class="panel status-report-panel"><div class="list-panel-heading"><div><strong>Tạo báo cáo sự cố</strong><span> · Liên kết công khai dành cho khách hàng</span></div></div>
    <form id="status-report-form" class="status-report-form"><label class="form-field"><span>Tiêu đề báo cáo</span><input name="title" required maxlength="120" placeholder="Báo cáo tình trạng dịch vụ tháng 12" /></label><label class="form-field"><span>Tên dịch vụ hiển thị</span><input name="serviceName" required maxlength="120" placeholder="Website khách hàng A" /></label>${brandingFields}
      <label class="form-field"><span>VPS (tùy chọn)</span><select name="serverId"><option value="">Tất cả VPS</option>${serverOptions}</select></label><label class="form-field"><span>Tóm tắt gửi khách hàng</span><textarea name="summary" maxlength="3000" rows="3" placeholder="Tình hình dịch vụ, nguyên nhân và biện pháp đã xử lý…"></textarea></label>
      ${localizedDateTimeField('fromAt', 'Từ ngày', from)}${localizedDateTimeField('toAt', 'Đến ngày', now)}
      <p class="public-report-note">Báo cáo là ảnh chụp tại thời điểm tạo. Trang chia sẻ chỉ hiển thị tên dịch vụ, nội dung bạn nhập và dòng thời gian sự cố tổng quát; tên VPS, container và host được lược bỏ.</p><button class="button button-primary" type="submit">Tạo liên kết báo cáo</button></form></section>
    <section class="panel status-report-panel"><div class="list-panel-heading"><div><strong>Báo cáo đã tạo</strong><span> · ${state.statusReports.length}</span></div></div><div class="status-report-list">${reports}</div></section>`;
}

function alertChannelInputFromForm(form: HTMLFormElement): AlertChannelInput {
  const values = new FormData(form);
  const type = String(values.get('type') ?? 'telegram');
  const name = String(values.get('name') ?? '').trim();
  return type === 'telegram'
    ? { type: 'telegram', name, botToken: String(values.get('botToken') ?? '').trim(), chatId: String(values.get('chatId') ?? '').trim() }
    : {
      type: 'email', name, host: String(values.get('host') ?? '').trim(), port: Number(values.get('port') ?? 587),
      secure: values.get('secure') === 'on', username: String(values.get('username') ?? '').trim(),
      password: String(values.get('password') ?? ''), from: String(values.get('from') ?? '').trim(), to: String(values.get('to') ?? '').trim(),
    };
}

function planLimitText(value: number | null, unit: string): string {
  return value === null ? `Không giới hạn ${unit}` : `${value} ${unit}`;
}

function planPriceText(plan: PlanDefinition): string {
  return plan.monthlyPriceVnd === 0 ? 'Miễn phí' : `${new Intl.NumberFormat('vi-VN').format(plan.monthlyPriceVnd)}đ/tháng`;
}

function renderBilling(): string {
  const billing = state.billing;
  if (!billing) return '<div class="loading-state">Đang tải thông tin gói dịch vụ…</div>';
  const { plan: current, plans, usage, subscription } = billing;
  const usageRows: Array<[string, number, number | null]> = [
    ['VPS', usage.servers, current.limits.servers],
    ['Monitor', usage.monitors, current.limits.monitors],
    ['Kênh thông báo', usage.alertChannels, current.limits.alertChannels],
    ['Bảo trì đang mở', usage.activeMaintenanceWindows, current.limits.activeMaintenanceWindows],
    ['Báo cáo tháng này', usage.reportsThisMonth, current.limits.reportsPerMonth],
    ['Tài khoản workspace', usage.seats, current.limits.seats],
    ['Webhook CI/CD', usage.deployHooks, current.limits.deployHooks],
  ];
  const overQuotaRows = usageRows.filter(([, value, limit]) => limit !== null && value > limit);
  const overQuotaNotice = overQuotaRows.length
    ? `<div class="billing-usage-warning" role="alert"><strong>Đang vượt giới hạn gói ${escapeHtml(current.name)}</strong><p>${overQuotaRows.map(([label, value, limit]) => `${escapeHtml(label)} ${value} / ${limit}`).join(' · ')}. Nâng cấp gói để tạo thêm tài nguyên; dữ liệu hiện có vẫn được giữ.</p></div>`
    : '';
  const hasCurrentPaidTerm = (subscription.status === 'active'
    && (!subscription.currentPeriodEnd || Date.parse(subscription.currentPeriodEnd) > Date.now()))
    || (subscription.provider === 'momo'
      && (subscription.status === 'active' || subscription.status === 'past_due')
      && !subscription.cancelAtPeriodEnd);
  const renewalOverdue = subscription.status === 'past_due'
    || (subscription.provider === 'momo' && Boolean(subscription.currentPeriodEnd) && Date.parse(subscription.currentPeriodEnd!) <= Date.now());
  const canCancelSubscription = state.workspaceMembers?.workspaceRole === 'owner'
    && (subscription.status === 'active' || subscription.status === 'past_due')
    && subscription.provider === 'momo' && !subscription.cancelAtPeriodEnd;
  const planCards = plans.map((item) => {
    const features = [
      `${planLimitText(item.limits.servers, 'VPS')}`,
      `${planLimitText(item.limits.monitors, 'monitor')}`,
      `${planLimitText(item.limits.alertChannels, 'kênh thông báo')}`,
      `${planLimitText(item.limits.retentionDays, 'ngày lưu lịch sử')}`,
      `${planLimitText(item.limits.activeMaintenanceWindows, 'lịch bảo trì đang mở')}`,
      `${planLimitText(item.limits.reportsPerMonth, 'báo cáo mỗi tháng')}`,
      `${planLimitText(item.limits.seats, 'tài khoản workspace')}`,
      ...(item.features.telegramAlerts ? ['Cảnh báo Telegram'] : []),
      ...(item.features.ciCdHooks ? [`${planLimitText(item.limits.deployHooks, 'webhook CI/CD')}`] : []),
      ...(item.features.brandedReports ? ['Báo cáo mang thương hiệu agency'] : []),
      ...(item.features.pdfReports ? ['In / lưu báo cáo PDF'] : []),
    ];
    const isCurrent = current.id === item.id;
    const planAction = isCurrent
      ? '<button class="button button-secondary" type="button" disabled>Gói hiện tại</button>'
      : item.id === 'free'
        ? '<button class="button button-secondary" type="button" disabled>Miễn phí</button>'
        : hasCurrentPaidTerm
          ? `<button class="button button-secondary" type="button" disabled>${renewalOverdue ? 'Hủy gia hạn trước khi đổi' : 'Chọn sau khi hết hạn'}</button>`
          : billing.availableProviders.includes('momo')
            ? `<button class="button button-primary" type="button" data-action="select-plan" data-plan="${item.id}">Chọn gói</button>`
            : '<button class="button button-secondary" type="button" disabled>Chưa mở đăng ký</button>';
    return `<article class="billing-plan-card ${isCurrent ? 'billing-plan-current' : ''}">
      <div class="billing-plan-heading"><div><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(item.description)}</p></div>${isCurrent ? '<span class="billing-current-tag">Đang dùng</span>' : ''}</div>
      <div class="billing-price">${escapeHtml(planPriceText(item))}</div>
      <ul>${features.map((feature) => `<li>${icon('check')}${escapeHtml(feature)}</li>`).join('')}</ul>
      ${planAction}
    </article>`;
  }).join('');
  const providerText = billing.availableProviders.length ? `Thanh toán định kỳ qua ${billing.availableProviders.map((item) => item === 'momo' ? 'MoMo' : 'PayOS').join(' hoặc ')}.` : 'Chưa kết nối cổng thanh toán. Hiện tại tài khoản mới dùng được gói Free; chọn gói trả phí chưa thu tiền hoặc kích hoạt quyền.';
  const entitledPlanId = effectivePlanId(subscription);
  const subscriptionText = subscription.cancelAtPeriodEnd
    ? subscription.currentPeriodEnd && Date.parse(subscription.currentPeriodEnd) > Date.now()
      ? `Đã hủy gia hạn · còn dùng đến ${formatDateTime(subscription.currentPeriodEnd)}`
      : 'Đã hủy gia hạn · kỳ thanh toán đã kết thúc'
    : subscription.provider === 'momo' && subscription.status === 'active' && renewalOverdue
      ? 'Đang chờ gia hạn'
    : entitledPlanId !== 'free'
      ? `Đang hoạt động${subscription.currentPeriodEnd ? ` đến ${formatDateTime(subscription.currentPeriodEnd)}` : ''}`
      : subscription.status === 'pending' ? 'Đang chờ thanh toán'
        : subscription.status === 'past_due' ? 'Thanh toán đang quá hạn'
          : subscription.status === 'cancelled' ? 'Đã kết thúc'
            : subscription.status === 'active' ? 'Thời hạn gói đã kết thúc' : 'Gói miễn phí';
  return `<div class="page-heading"><div><div class="eyebrow">TÀI KHOẢN</div><h1>Gói dịch vụ</h1><p>Giới hạn và tính năng được kiểm tra ở phía máy chủ.</p></div></div>
    <section class="panel billing-status-panel"><div><span>Gói hiện tại</span><strong>${escapeHtml(current.name)}</strong></div><div><span>Trạng thái</span><strong>${escapeHtml(subscriptionText)}</strong>${subscription.paymentMethodLabel ? `<small>${escapeHtml(subscription.paymentMethodLabel)}</small>` : ''}</div><div><span>Lịch sử lưu</span><strong>${current.limits.retentionDays} ngày</strong></div>${canCancelSubscription ? '<div class="billing-status-actions"><button class="button button-secondary" type="button" data-action="cancel-billing-subscription">Hủy gia hạn</button></div>' : ''}</section>
    <section class="panel billing-usage-panel"><div class="billing-section-heading"><div><h2>Mức sử dụng</h2><p>Quota chỉ chặn tạo tài nguyên mới; dữ liệu hiện có được giữ nguyên khi gói thay đổi.</p></div></div>${overQuotaNotice}<div class="billing-usage-grid">${usageRows.map(([label, value, limit]) => {
      const isOver = limit !== null && value > limit;
      const isAtLimit = limit !== null && limit > 0 && value >= limit;
      return `<div class="billing-usage-item${isOver ? ' billing-usage-over-limit' : isAtLimit ? ' billing-usage-at-limit' : ''}"><span>${escapeHtml(label)}</span><strong>${value}${limit === null ? ' / ∞' : ` / ${limit}`}</strong>${isOver ? '<small>Vượt giới hạn</small>' : isAtLimit ? '<small>Đã đạt giới hạn</small>' : ''}</div>`;
    }).join('')}</div></section>
    <div class="billing-plan-grid">${planCards}</div>
    <p class="billing-provider-note">${icon('help')}${escapeHtml(providerText)}</p>`;
}

function renderSettings(): string {
  const channels = state.alertChannels.map((channel) => `<article class="alert-channel-card"><span class="alert-channel-kind">${channel.type === 'telegram' ? 'Telegram' : 'Email'}</span><div class="alert-channel-copy"><strong>${escapeHtml(channel.name)}</strong><small>${escapeHtml(channel.destination)}</small></div><button class="text-button" type="button" data-action="delete-alert-channel" data-id="${escapeHtml(channel.id)}">Xóa</button></article>`).join('');
  const hasPausedTelegram = Boolean(state.billing && !state.billing.plan.features.telegramAlerts && state.alertChannels.some((channel) => channel.type === 'telegram'));
  const telegramAlertsAvailable = state.billing?.plan.features.telegramAlerts === true;
  const hookInfo = state.deploymentHookInfo;
  const teamInfo = state.workspaceMembers;
  const canManageTeam = teamInfo?.workspaceRole === 'owner' || teamInfo?.workspaceRole === 'admin';
  const hooks = hookInfo?.items.map((hook) => `<article class="alert-channel-card"><span class="alert-channel-kind">CI/CD</span><div class="alert-channel-copy"><strong>${escapeHtml(hook.name)}</strong><small>${hook.serverName ? `VPS ${escapeHtml(hook.serverName)} · ` : ''}${hook.lastTriggeredAt ? `Gọi lần cuối ${escapeHtml(formatDateTime(hook.lastTriggeredAt))}` : `Tạo ${escapeHtml(formatDateTime(hook.createdAt))}`}</small></div><button class="text-button danger-action" type="button" data-action="delete-deployment-hook" data-id="${escapeHtml(hook.id)}" data-name="${escapeHtml(hook.name)}">Thu hồi</button></article>`).join('') ?? '';
  const teamMembers = teamInfo?.items.map((member) => `<article class="workspace-member-row"><div class="workspace-member-copy"><strong>${escapeHtml(member.email)}</strong><small>${member.role === 'owner' ? 'Chủ sở hữu' : escapeHtml(formatDateTime(member.createdAt))}</small></div>${member.role === 'owner' ? '<span class="workspace-role-pill">Chủ sở hữu</span>' : canManageTeam ? `<div class="workspace-member-actions"><select id="workspace-role-${escapeHtml(member.id)}" aria-label="Quyền của ${escapeHtml(member.email)}"><option value="admin" ${member.role === 'admin' ? 'selected' : ''}>Quản trị viên</option><option value="member" ${member.role === 'member' ? 'selected' : ''}>Thành viên</option><option value="viewer" ${member.role === 'viewer' ? 'selected' : ''}>Chỉ xem</option></select><button class="text-button" type="button" data-action="save-workspace-role" data-id="${escapeHtml(member.id)}">Lưu</button><button class="text-button danger-action" type="button" data-action="remove-workspace-member" data-id="${escapeHtml(member.id)}" data-name="${escapeHtml(member.email)}">Xóa</button></div>` : `<span class="workspace-role-pill">${member.role === 'admin' ? 'Quản trị viên' : member.role === 'member' ? 'Thành viên' : 'Chỉ xem'}</span>`}</article>`).join('') ?? '';
  const canAddTeamMember = Boolean(teamInfo?.enabled && canManageTeam);
  const showTeamMembers = Boolean(teamInfo && (teamInfo.enabled || teamInfo.items.length > 1));
  const memberForm = canAddTeamMember ? `<form id="workspace-member-form" class="workspace-member-form"><label class="form-field"><span>Email tài khoản đã đăng ký</span><input name="email" type="email" required maxlength="254" placeholder="dev@example.com" /></label><label class="form-field"><span>Quyền truy cập</span><select name="role"><option value="member">Thành viên</option><option value="viewer">Chỉ xem</option>${teamInfo?.workspaceRole === 'owner' ? '<option value="admin">Quản trị viên</option>' : ''}</select></label><button class="button button-primary" type="submit" ${teamInfo && teamInfo.used >= teamInfo.limit ? 'disabled' : ''}>Thêm thành viên</button></form>` : '';
  const teamNotice = teamInfo?.enabled
    ? canManageTeam ? 'Chỉ tài khoản VPScope đã đăng ký mới có thể được thêm. Quyền chỉ xem không thể chỉnh sửa dữ liệu hoặc mở terminal.' : 'Chỉ chủ sở hữu hoặc quản trị viên mới có thể thay đổi thành viên.'
    : 'Gói hiện tại không cho thêm thành viên. Thành viên hiện có vẫn được giữ; chủ sở hữu và quản trị viên có thể thu hồi quyền truy cập.';
  const workspaceTeamPanel = `<section class="panel settings-panel"><div class="settings-section-heading"><div><h2>Thành viên workspace</h2><p>Chia sẻ quyền truy cập VPS và dữ liệu giám sát trong một không gian.</p></div><span class="coming-soon">${teamInfo?.enabled ? `${teamInfo.used} / ${teamInfo.limit}` : 'Agency trở lên'}</span></div><div class="settings-divider"></div>${showTeamMembers ? `<div class="workspace-member-list">${teamMembers}</div>${memberForm}<p class="ssh-explanation">${escapeHtml(teamNotice)}</p>` : '<p class="ssh-explanation">Quản lý thành viên có trong gói Agency và Pro. Hạn mức tính cả chủ sở hữu workspace.</p>'}</section>`;
  const serverOptions = state.servers.map((server) => `<option value="${escapeHtml(server.id)}">${escapeHtml(server.name)}</option>`).join('');
  const deploymentHooksPanel = `<section class="panel settings-panel"><div class="settings-section-heading"><div><h2>Webhook CI/CD</h2><p>Tự đặt khoảng bảo trì khi pipeline triển khai để gộp cảnh báo do thay container.</p></div><span class="coming-soon">${hookInfo?.enabled ? `${hookInfo.used} / ${hookInfo.limit}` : 'Developer trở lên'}</span></div><div class="settings-divider"></div>
      ${hookInfo?.enabled ? `<div class="alert-channel-list">${hooks || '<div class="alert-channel-empty">Chưa tạo webhook CI/CD.</div>'}</div><form id="deploy-hook-form" class="deploy-hook-form"><label class="form-field"><span>Tên pipeline / ứng dụng</span><input name="name" required maxlength="80" placeholder="Triển khai ERP staging" /></label><label class="form-field"><span>VPS liên quan (không bắt buộc)</span><select name="serverId"><option value="">Tất cả VPS</option>${serverOptions}</select></label><button class="button button-primary" type="submit" ${hookInfo.used >= hookInfo.limit ? 'disabled' : ''}>Tạo webhook</button></form><p class="ssh-explanation">Sau khi tạo, VPScope hiển thị token đúng một lần. Lưu token trong secrets của CI/CD và gửi sự kiện <code>started</code>, sau đó <code>finished</code> hoặc <code>failed</code>.</p>` : '<p class="ssh-explanation">Webhook CI/CD có trong gói Developer, Agency và Pro. Khi bật, mỗi pipeline sẽ nhận token riêng có thể thu hồi.</p>'}
    </section>`;
  return `<div class="settings-layout">
    <section class="panel settings-panel billing-settings-entry"><div class="settings-section-heading"><div><h2>Gói dịch vụ: ${escapeHtml(state.billing?.plan.name ?? 'Free')}</h2><p>Xem quota, tính năng và trạng thái thanh toán.</p></div><button class="button button-secondary" type="button" data-view="billing">Quản lý gói</button></div></section>
    ${deploymentHooksPanel}
    ${workspaceTeamPanel}
    ${currentUser?.isAdmin ? `<section class="panel settings-panel"><div class="settings-section-heading"><div><h2>Phản hồi người dùng</h2><p>Xem và phân loại đề xuất, báo lỗi gửi về VPScope.</p></div><button class="button button-secondary" type="button" data-action="open-feedback-inbox">Mở hộp thư</button></div></section>` : ''}
    <section class="panel settings-panel"><div class="settings-section-heading"><span class="settings-icon">${icon('server')}</span><h2>Kết nối SSH</h2></div><div class="settings-divider"></div>
      <div class="setting-row"><strong>Lịch kiểm tra</strong><span class="settings-value">10 giây</span></div>
      <div class="setting-row"><strong>Xác thực</strong><span class="settings-value">Khóa SSH</span></div>
      <div class="setting-row"><strong>Mã hóa khóa</strong><span class="settings-value">AES-256-GCM</span></div></section>
    <section class="panel settings-panel alert-channel-panel"><div class="settings-section-heading"><span class="settings-icon settings-icon-blue">${icon('bell')}</span><div><h2>Kênh thông báo</h2><p>Nhận cảnh báo khi container dừng hoặc bị xóa.</p></div></div><div class="settings-divider"></div>
      <div class="alert-channel-list">${channels || '<div class="alert-channel-empty">Chưa có kênh thông báo.</div>'}</div>
      ${hasPausedTelegram ? '<p class="ssh-explanation">Kênh Telegram đang được giữ trong cài đặt nhưng tạm dừng gửi ở gói hiện tại. Email vẫn hoạt động; Telegram sẽ tiếp tục sau khi gói hỗ trợ tính năng này được kích hoạt.</p>' : ''}
      <form id="alert-channel-form"><div class="alert-channel-form-grid">
        <label class="form-field"><span>Tên kênh</span><input name="name" required maxlength="80" placeholder="Cảnh báo hạ tầng" /></label>
        <label class="form-field"><span>Loại kênh</span><select name="type" id="alert-channel-type" aria-describedby="alert-channel-plan-note"><option value="telegram" ${telegramAlertsAvailable ? 'selected' : 'disabled'}>${telegramAlertsAvailable ? 'Telegram' : 'Telegram · Agency trở lên'}</option><option value="email" ${telegramAlertsAvailable ? '' : 'selected'}>Email qua SMTP</option></select>${telegramAlertsAvailable ? '' : '<small class="alert-plan-note" id="alert-channel-plan-note">Telegram có trong gói Agency và Pro.</small>'}</label>
      </div>
      <div class="alert-channel-fields" data-channel-fields="telegram" ${telegramAlertsAvailable ? '' : 'hidden'}><label class="form-field"><span>Bot Token</span><input name="botToken" ${telegramAlertsAvailable ? 'required' : ''} autocomplete="off" placeholder="123456:ABC..." /></label><label class="form-field"><span>Chat ID</span><input name="chatId" ${telegramAlertsAvailable ? 'required' : ''} placeholder="-1001234567890" /></label></div>
      <div class="alert-channel-fields" data-channel-fields="email" ${telegramAlertsAvailable ? 'hidden' : ''}><div class="alert-channel-form-grid"><label class="form-field"><span>Máy chủ SMTP</span><input name="host" ${telegramAlertsAvailable ? '' : 'required'} placeholder="smtp.example.com" /></label><label class="form-field"><span>Cổng SMTP</span><input name="port" type="number" min="1" max="65535" value="587" ${telegramAlertsAvailable ? '' : 'required'} /></label></div>
        <label class="alert-secure-field"><input name="secure" type="checkbox" /> Dùng TLS trực tiếp (thường là cổng 465)</label>
        <div class="alert-channel-form-grid"><label class="form-field"><span>Tài khoản SMTP (nếu cần)</span><input name="username" autocomplete="username" /></label><label class="form-field"><span>Mật khẩu SMTP (nếu cần)</span><input name="password" type="password" autocomplete="new-password" /></label></div>
        <div class="alert-channel-form-grid"><label class="form-field"><span>Email người gửi</span><input name="from" type="email" ${telegramAlertsAvailable ? '' : 'required'} placeholder="alerts@example.com" /></label><label class="form-field"><span>Email nhận cảnh báo</span><input name="to" type="email" ${telegramAlertsAvailable ? '' : 'required'} placeholder="you@example.com" /></label></div>
      </div>
      <div class="alert-channel-actions"><button class="button button-secondary" type="button" data-action="test-alert-channel">Gửi thử</button><button class="button button-primary" type="submit">Lưu kênh thông báo</button></div></form>
    </section></div>`;
}

function openFeedbackDialog(): void {
  if (!currentUser) return;
  dialogRoot.innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal feedback-modal" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
    <div class="modal-heading"><div><div class="eyebrow">GÓP Ý SẢN PHẨM</div><h2 id="feedback-title">Gửi góp ý hoặc báo lỗi</h2></div><button class="icon-plain" type="button" data-action="close-modal" aria-label="Đóng">${icon('close')}</button></div>
    <form id="feedback-form">
      <label class="form-field"><span>Loại phản hồi</span><select name="kind"><option value="suggestion">Đề xuất cải thiện</option><option value="bug">Báo lỗi</option></select></label>
      <label class="form-field"><span>Tiêu đề</span><input name="title" required minlength="5" maxlength="120" placeholder="Tóm tắt nội dung" /></label>
      <label class="form-field"><span>Mô tả</span><textarea name="description" required minlength="20" maxlength="5000" placeholder="Mô tả các bước, kết quả mong đợi hoặc cách lỗi xảy ra…"></textarea></label>
      <p class="modal-note">Không gửi mật khẩu, SSH key, token hoặc thông tin nhạy cảm. Phản hồi được gắn với tài khoản ${escapeHtml(currentUser.email)} và trang ${escapeHtml(window.location.pathname)}.</p>
      <p class="feedback-form-error" id="feedback-form-error" role="alert"></p>
      <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Hủy</button><button class="button button-primary" type="submit">Gửi phản hồi</button></div>
    </form>
  </section></div>`;
  dialogRoot.querySelector<HTMLInputElement>('input[name="title"]')?.focus();
}

function openDeploymentHookTokenDialog(hookId: string, hookName: string, token: string): void {
  const endpoint = new URL(`/api/v1/deploy-hooks/${encodeURIComponent(hookId)}/events`, window.location.origin).href;
  const startCommand = `curl -fsS -X POST '${endpoint}' -H 'Authorization: Bearer ${token}' -H 'Content-Type: application/json' -d '{"event":"started","durationMinutes":30}'`;
  const finishCommand = `curl -fsS -X POST '${endpoint}' -H 'Authorization: Bearer ${token}' -H 'Content-Type: application/json' -d '{"event":"finished"}'`;
  const command = `${startCommand}\n# Chạy sau khi deploy thành công\n${finishCommand}`;
  dialogRoot.innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal deploy-hook-token-modal" role="dialog" aria-modal="true" aria-labelledby="deploy-hook-token-title">
    <div class="modal-heading"><div><div class="eyebrow">WEBHOOK ĐÃ TẠO</div><h2 id="deploy-hook-token-title">${escapeHtml(hookName)}</h2></div><button class="icon-plain" type="button" data-action="close-modal" aria-label="Đóng">${icon('close')}</button></div>
    <p class="ssh-explanation">Token chỉ hiển thị lần này. Hãy lưu vào secrets của hệ thống CI/CD, không đưa token vào mã nguồn.</p>
    <label class="form-field"><span>Webhook token</span><input readonly value="${escapeHtml(token)}" /></label>
    <div class="deploy-hook-command-heading"><strong>Lệnh mẫu cho pipeline</strong><button class="button button-secondary" type="button" data-action="copy-deployment-hook-command" data-command="${escapeHtml(command)}">Sao chép lệnh</button></div>
    <pre class="deploy-hook-command">${escapeHtml(command)}</pre>
    <div class="modal-actions"><button class="button button-primary" type="button" data-action="close-modal">Đã lưu token</button></div>
  </section></div>`;
}

const feedbackStatuses: FeedbackStatus[] = ['new', 'reviewing', 'planned', 'completed', 'closed'];
function feedbackStatusLabel(status: FeedbackStatus): string {
  return ({ new: 'Mới', reviewing: 'Đang xem xét', planned: 'Đã lên kế hoạch', completed: 'Đã hoàn thành', closed: 'Đã đóng' })[status];
}

async function openFeedbackInbox(): Promise<void> {
  if (!currentUser?.isAdmin) return;
  dialogRoot.innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal feedback-inbox-modal" role="dialog" aria-modal="true" aria-labelledby="feedback-inbox-title">
    <div class="modal-heading"><div><div class="eyebrow">QUẢN TRỊ</div><h2 id="feedback-inbox-title">Hộp thư góp ý</h2></div><button class="icon-plain" type="button" data-action="close-modal" aria-label="Đóng">${icon('close')}</button></div>
    <div class="feedback-inbox-content">Đang tải phản hồi…</div>
  </section></div>`;
  try {
    const result = await fetchFeedbackInbox();
    const content = dialogRoot.querySelector<HTMLElement>('.feedback-inbox-content');
    if (!content) return;
    content.innerHTML = result.data.length ? `<div class="feedback-list">${result.data.map((feedback) => `<article class="feedback-item">
      <div class="feedback-item-heading"><span class="feedback-kind feedback-kind-${feedback.kind}">${feedback.kind === 'bug' ? 'Báo lỗi' : 'Đề xuất'}</span><time>${escapeHtml(formatDateTime(feedback.createdAt))}</time></div>
      <h3>${escapeHtml(feedback.title)}</h3><p>${escapeHtml(feedback.description)}</p>
      <div class="feedback-item-meta"><span>${escapeHtml(feedback.userEmail)}</span><code>${escapeHtml(feedback.page)}</code></div>
      <div class="feedback-item-actions"><select id="feedback-status-${escapeHtml(feedback.id)}" aria-label="Trạng thái phản hồi">${feedbackStatuses.map((status) => `<option value="${status}" ${feedback.status === status ? 'selected' : ''}>${feedbackStatusLabel(status)}</option>`).join('')}</select><button class="button button-secondary" type="button" data-action="save-feedback-status" data-id="${escapeHtml(feedback.id)}">Lưu trạng thái</button></div>
    </article>`).join('')}</div>` : '<div class="feedback-empty">Chưa có góp ý hoặc báo lỗi nào.</div>';
  } catch (error) {
    const content = dialogRoot.querySelector<HTMLElement>('.feedback-inbox-content');
    if (content) content.textContent = error instanceof Error ? error.message : 'Không tải được hộp thư góp ý.';
  }
}

function render(): void {
  const page = pageRoutes[state.view];
  document.querySelector('#breadcrumb-current')!.textContent = page.title;
  document.title = `${page.title} · VPScope`;
  document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.setAttribute('content', 'noindex, nofollow, noarchive');
  document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute('content', page.description);
  document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.setAttribute('content', `${page.title} · VPScope`);
  document.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.setAttribute('content', page.description);
  let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.append(canonical);
  }
  canonical.href = new URL(getPathForView(state.view), window.location.origin).href;
  let ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (!ogUrl) {
    ogUrl = document.createElement('meta');
    ogUrl.setAttribute('property', 'og:url');
    document.head.append(ogUrl);
  }
  ogUrl.content = canonical.href;
  document.querySelector('#nav-server-count')!.textContent = String(state.servers.length);
  document.querySelector('#nav-incident-count')!.textContent = String(openIncidentCount());
  const sidebarPlanName = document.querySelector<HTMLElement>('#sidebar-plan-name');
  if (sidebarPlanName) sidebarPlanName.textContent = state.billing?.plan.name ?? 'Free';
  const workspaceContextLabel = document.querySelector<HTMLElement>('#workspace-context-label');
  if (workspaceContextLabel) workspaceContextLabel.textContent = (state.workspaceMembers?.used ?? 1) > 1 ? 'Workspace nhóm' : 'Không gian cá nhân';
  document.querySelectorAll<HTMLElement>('.nav-link[data-view]').forEach((element) => element.classList.toggle('active', element.dataset.view === state.view));
  if (state.view === 'domains' && app.querySelector('[data-domains]')) return;
  const pages: Record<ViewName, () => string> = { domains: () => '<section class="panel domain-panel" data-domains></section>', overview: renderOverview, servers: renderServers, containers: renderContainers, ports: renderPorts, networks: renderNetworks, monitors: renderMonitors, incidents: renderIncidents, reports: renderReports, billing: renderBilling, settings: renderSettings };
  app.innerHTML = `<h1 class="visually-hidden">${page.title}</h1>${pages[state.view]()}`;
  if (state.view === 'domains') mountDomains(app.querySelector<HTMLElement>('[data-domains]')!, escapeHtml, state.servers);
}

function setView(view: ViewName): void {
  if (!pageRoutes[view]) return;
  const nextPath = getPathForView(view);
  if (window.location.pathname !== nextPath || window.location.hash) window.history.pushState(null, '', nextPath);
  state.view = view; state.query = ''; state.filter = 'all'; render(); window.scrollTo({ top: 0, behavior: 'smooth' });
  void refreshData().catch((error: unknown) => showToast(error instanceof Error ? error.message : 'Không thể làm mới dữ liệu.', 'error'));
}

function showToast(message: string, kind: 'success' | 'error' = 'success'): void {
  const toast = document.createElement('div');
  toast.className = `toast toast-${kind}`;
  toast.innerHTML = `<span>${icon(kind === 'success' ? 'check' : 'incident')}</span>${escapeHtml(message)}`;
  toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 3400);
}

function settleConfirmation(confirmed: boolean): void {
  const resolve = pendingConfirmation;
  pendingConfirmation = null;
  confirmationElement?.remove();
  confirmationElement = null;
  if (confirmationTrigger?.isConnected) confirmationTrigger.focus();
  confirmationTrigger = null;
  resolve?.(confirmed);
}

function requestConfirmation(title: string, message: string, confirmLabel = 'Xóa'): Promise<boolean> {
  return new Promise((resolve) => {
    confirmationTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    pendingConfirmation = resolve;
    const popup = document.createElement('div');
    popup.className = 'modal-backdrop confirmation-backdrop';
    popup.dataset.action = 'cancel-confirmation';
    popup.innerHTML = `<section class="modal confirmation-modal" role="dialog" aria-modal="true" aria-labelledby="confirmation-title" aria-describedby="confirmation-message">
      <div class="modal-heading"><div><div class="eyebrow">XÁC NHẬN THAO TÁC</div><h2 id="confirmation-title">${escapeHtml(title)}</h2></div><button class="icon-plain" type="button" data-action="cancel-confirmation" aria-label="Đóng">${icon('close')}</button></div>
      <p class="confirmation-message" id="confirmation-message">${escapeHtml(message)}</p>
      <div class="modal-actions confirmation-actions"><button class="button button-secondary" type="button" data-action="cancel-confirmation">Hủy</button><button class="button button-danger" type="button" data-action="confirm-confirmation">${escapeHtml(confirmLabel)}</button></div>
    </section>`;
    confirmationElement = popup;
    dialogRoot.append(popup);
    popup.querySelector<HTMLButtonElement>('.confirmation-actions [data-action="cancel-confirmation"]')?.focus();
  });
}

function setLiveStatus(state: 'connecting' | 'connected' | 'disconnected', label: string): void {
  const indicator = document.querySelector<HTMLElement>('#live-status');
  if (!indicator) return;
  indicator.classList.remove('live-connecting', 'live-connected', 'live-disconnected');
  indicator.classList.add(`live-${state}`);
  const text = indicator.querySelector('span');
  if (text) text.textContent = label;
}

function closeActiveSession(): void {
  const cleanup = activeSessionCleanup;
  activeSessionCleanup = null;
  cleanup?.();
}

async function openTerminal(serverId: string, serverName: string): Promise<void> {
  closeActiveSession();
  const server = state.servers.find((record) => record.id === serverId);
  const renderSetupSidebar = () => `<div class="terminal-command-sidebar-heading"><strong>Cài đặt VPS</strong><span>Chọn thao tác cần thực hiện</span></div>
    ${setupCommandGroups.map((group) => {
      const groupCommands = setupCommands.filter((command) => command.setupGroup === group);
      return groupCommands.length ? `<section class="terminal-command-category"><h3>${escapeHtml(group ?? '')}</h3><div class="terminal-command-grid">${groupCommands.map((command) => `<button class="terminal-command-tile" type="button" data-setup-command="${command.id}" title="${escapeHtml(command.label)}" disabled><span>${escapeHtml(command.shortLabel)}</span></button>`).join('')}</div></section>` : '';
    }).join('')}`;
  dialogRoot.innerHTML = `<div class="modal-backdrop terminal-backdrop" data-action="close-modal"><section class="modal terminal-modal" role="dialog" aria-modal="true" aria-labelledby="terminal-title">
    <header class="terminal-modal-header"><div><div class="eyebrow">TERMINAL SSH</div><h2 id="terminal-title">${escapeHtml(serverName)}</h2></div><button class="button button-secondary terminal-copy-button" id="terminal-copy-selection" type="button" title="Sao chép phần đã chọn; nếu chưa chọn, sao chép màn hình đang hiển thị">Sao chép</button><div class="terminal-connection-state"><i></i><span id="terminal-status">Đang khởi tạo terminal…</span></div><button class="icon-plain" type="button" data-action="close-modal" aria-label="Đóng terminal">${icon('close')}</button></header>
    <aside class="terminal-setup-sidebar" id="terminal-setup-sidebar" aria-label="Cài đặt VPS">${renderSetupSidebar()}</aside>
    <div class="terminal-screen" id="terminal-screen"></div>
    <aside class="terminal-command-sidebar" aria-label="Lệnh nhanh"><div class="terminal-command-sidebar-heading"><strong>Lệnh nhanh</strong><span>Chọn một ô để mở lệnh</span></div>
      ${terminalCommandCategories.map((category) => `<section class="terminal-command-category"><h3>${escapeHtml(category)}</h3><div class="terminal-command-grid">${commandsForCategory(category).map((command) => `<button class="terminal-command-tile" type="button" data-quick-command="${command.id}" title="${escapeHtml(command.label)}" disabled><span>${escapeHtml(command.shortLabel)}</span></button>`).join('')}</div></section>`).join('')}
    </aside>
  </section></div>`;
  const screen = dialogRoot.querySelector<HTMLElement>('#terminal-screen');
  if (!screen) return;
  const setupSidebar = dialogRoot.querySelector<HTMLElement>('#terminal-setup-sidebar');
  let terminalReady = false;
  let updateCommandPopup: (() => void) | null = null;
  const refreshSetupSidebar = () => {
    if (!setupSidebar) return;
    setupSidebar.innerHTML = renderSetupSidebar();
    setupSidebar.querySelectorAll<HTMLButtonElement>('[data-setup-command]').forEach((tile) => { tile.disabled = !terminalReady; });
  };
  const setTerminalReady = (ready: boolean) => {
    terminalReady = ready;
    dialogRoot.querySelectorAll<HTMLButtonElement>('[data-quick-command], [data-setup-command]').forEach((tile) => { tile.disabled = !ready; });
    updateCommandPopup?.();
  };
  const setTerminalStatus = (label: string, connected = false) => {
    const status = dialogRoot.querySelector<HTMLElement>('#terminal-status');
    const stateIndicator = dialogRoot.querySelector<HTMLElement>('.terminal-connection-state');
    if (status) status.textContent = label;
    stateIndicator?.classList.toggle('terminal-connected', connected);
  };
  try {
    const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
    if (!screen.isConnected) return;
    const terminal = new Terminal({
      cursorBlink: true,
      convertEol: true,
      fontFamily: 'Cascadia Code, SFMono-Regular, Consolas, monospace',
      fontSize: 13,
      scrollback: 10000,
      theme: { background: '#0d1220', foreground: '#e8edf5', cursor: '#9eafff', selectionBackground: '#526cf166' },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(screen);
    terminal.options.disableStdin = true;
    const copySelectionButton = dialogRoot.querySelector<HTMLButtonElement>('#terminal-copy-selection');
    const setCopyButtonLabel = (label: string) => {
      if (!copySelectionButton) return;
      copySelectionButton.textContent = label;
      window.setTimeout(() => {
        if (copySelectionButton.isConnected) copySelectionButton.textContent = 'Sao chép';
      }, 1600);
    };
    const copyTerminalOutput = async () => {
      const selection = terminal.getSelection();
      const buffer = terminal.buffer.active;
      const visibleLines = Array.from({ length: terminal.rows }, (_, offset) => buffer.getLine(buffer.viewportY + offset)?.translateToString(true) ?? '');
      const content = selection || visibleLines.join('\n').replace(/\n+$/, '');
      if (!content.trim()) {
        setCopyButtonLabel('Chưa có nội dung');
        return;
      }
      try {
        if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(content);
        else throw new Error('Clipboard API is unavailable');
      } catch {
        const textarea = document.createElement('textarea');
        textarea.value = content;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.append(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) {
          setCopyButtonLabel('Không sao chép được');
          return;
        }
      }
      setCopyButtonLabel('Đã sao chép');
    };
    copySelectionButton?.addEventListener('click', () => { void copyTerminalOutput(); });
    terminal.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true;
      const key = event.key.toLowerCase();
      const copyShortcut = (event.ctrlKey && event.shiftKey && key === 'c')
        || ((event.ctrlKey || event.metaKey) && key === 'c' && terminal.hasSelection());
      if (!copyShortcut) return true;
      event.preventDefault();
      void copyTerminalOutput();
      return false;
    });
    fit.fit();
    let terminalWorkingDirectory = '';
    const workingDirectoryHandler = terminal.parser.registerOscHandler(777, (data) => {
      const prefix = 'VPSCOPE_CWD;';
      if (!data.startsWith(prefix)) return false;
      const path = data.slice(prefix.length);
      if (path.startsWith('/') && !/[\0\r\n]/.test(path)) terminalWorkingDirectory = path;
      return true;
    });
    const writeTerminalOutput = (data: string) => {
      const followOutput = terminal.buffer.active.viewportY >= terminal.buffer.active.baseY;
      terminal.write(data, () => {
        if (followOutput) terminal.scrollToBottom();
      });
    };
    terminal.write('Đang kết nối SSH tới VPS…\r\n');
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/api/v1/servers/${encodeURIComponent(serverId)}/terminal`);
    let terminalSecretQueue: Array<{ prompt: string; value: string }> = [];
    let terminalSecretPromptBuffer = '';
    let terminalSecretTimeout: number | undefined;
    const sendQueuedSecretForPrompt = (data: string) => {
      if (!terminalSecretQueue.length) return;
      terminalSecretPromptBuffer = `${terminalSecretPromptBuffer}${data}`.slice(-2048);
      while (terminalSecretQueue.length) {
        const nextSecret = terminalSecretQueue[0];
        const promptPosition = terminalSecretPromptBuffer.indexOf(nextSecret.prompt);
        if (promptPosition < 0) break;
        terminalSecretPromptBuffer = terminalSecretPromptBuffer.slice(promptPosition + nextSecret.prompt.length);
        if (socket.readyState !== WebSocket.OPEN) break;
        socket.send(JSON.stringify({ type: 'input', data: `${nextSecret.value}\r` }));
        terminalSecretQueue.shift();
      }
      if (!terminalSecretQueue.length) {
        terminalSecretPromptBuffer = '';
        if (terminalSecretTimeout !== undefined) window.clearTimeout(terminalSecretTimeout);
        terminalSecretTimeout = undefined;
      }
    };
    const openQuickCommandPopup = (command: TerminalQuickCommand, trigger: HTMLButtonElement) => {
      const currentDirectory = terminalWorkingDirectory.replace(/\/+$/, '') || '/';
      const pathDefault = (prefill?: 'current-directory' | 'child-path') => {
        if (!prefill || !terminalWorkingDirectory) return '';
        return prefill === 'current-directory'
          ? terminalWorkingDirectory
          : `${currentDirectory}${currentDirectory.endsWith('/') ? '' : '/'}`;
      };
      let selectedDockerOS: SetupOperatingSystem = server?.os.toLowerCase().includes('debian') ? 'debian' : 'ubuntu';
      let selectedDockerProvider: SetupProvider = 'other';
      const availableNetworks = [...new Set([
        'default_network',
        ...state.networks.filter((network) => network.serverId === serverId && !['bridge', 'host', 'none'].includes(network.name)).map((network) => network.name),
      ])];
      const renderCommandArgumentField = (id: string, label: string, type: TerminalQuickCommandArgument['type'] | undefined, value: string, placeholder = '') => {
        if (type === 'os') {
          return `<label class="form-field terminal-command-argument"><span>${escapeHtml(label)}</span><select id="${id}"><option value="ubuntu" ${value === 'ubuntu' ? 'selected' : ''}>Ubuntu</option><option value="debian" ${value === 'debian' ? 'selected' : ''}>Debian</option></select></label>`;
        }
        if (type === 'provider') {
          return `<label class="form-field terminal-command-argument"><span>${escapeHtml(label)}</span><select id="${id}"><option value="other" ${value === 'other' ? 'selected' : ''}>Khác / mặc định</option><option value="vietnix" ${value === 'vietnix' ? 'selected' : ''} ${selectedDockerOS === 'debian' ? 'disabled' : ''}>Vietnix</option></select></label>`;
        }
        if (type === 'route-profile') {
          return `<label class="form-field terminal-command-argument"><span>${escapeHtml(label)}</span><select id="${id}"><option value="igen-erp" ${value === 'igen-erp' ? 'selected' : ''}>iGen ERP · API và Socket.IO</option><option value="basic" ${value === 'basic' ? 'selected' : ''}>Proxy cơ bản</option></select></label>`;
        }
        if (type === 'toggle') {
          return `<label class="form-field terminal-command-argument"><span>${escapeHtml(label)}</span><select id="${id}"><option value="no" ${value === 'no' ? 'selected' : ''}>Không</option><option value="yes" ${value === 'yes' ? 'selected' : ''}>Có</option></select></label>`;
        }
        if (type === 'client-ip-header') {
          return `<label class="form-field terminal-command-argument"><span>${escapeHtml(label)}</span><select id="${id}"><option value="x-forwarded-for" ${value === 'x-forwarded-for' ? 'selected' : ''}>X-Forwarded-For</option><option value="cf-connecting-ip" ${value === 'cf-connecting-ip' ? 'selected' : ''}>CF-Connecting-IP</option></select></label>`;
        }
        if (type === 'network') {
          const options = [...new Set([value || 'default_network', ...availableNetworks])];
          return `<label class="form-field terminal-command-argument"><span>${escapeHtml(label)}</span><select id="${id}">${options.map((network) => `<option value="${escapeHtml(network)}" ${network === value ? 'selected' : ''}>${escapeHtml(network === 'default_network' ? 'default_network · mặc định' : network)}</option>`).join('')}</select></label>`;
        }
        if (type === 'container') {
          const listId = `${id}-container-options`;
          const availableContainers = state.containers
            .filter((container) => container.serverId === serverId)
            .sort((left, right) => left.name.localeCompare(right.name, 'vi'));
          const options = availableContainers.flatMap((container) => {
            const shortId = container.dockerId?.slice(0, 12);
            return [
              `<option value="${escapeHtml(container.name)}" label="${escapeHtml(shortId ? `${container.name} · ${shortId}` : container.name)}"></option>`,
              ...(container.dockerId && container.dockerId !== container.name
                ? [`<option value="${escapeHtml(container.dockerId)}" label="Docker ID · ${escapeHtml(container.name)}"></option>`]
                : []),
            ];
          }).join('');
          return `<label class="form-field terminal-command-argument"><span>${escapeHtml(label)}</span><input id="${id}" type="text" list="${listId}" maxlength="512" autocomplete="off" spellcheck="false" placeholder="Tìm theo tên hoặc Docker ID" value="${escapeHtml(value)}" /><datalist id="${listId}">${options}</datalist>${availableContainers.length ? '<small class="terminal-container-hint">Chọn container trên VPS này hoặc nhập tên/ID.</small>' : '<small class="terminal-container-hint">Chưa có container trong lần đồng bộ gần nhất; bạn vẫn có thể nhập tên/ID.</small>'}</label>`;
        }
        const inputType = type === 'password' ? 'password' : type === 'email' ? 'email' : 'text';
        return `<label class="form-field terminal-command-argument"><span>${escapeHtml(label)}</span><input id="${id}" type="${inputType}" maxlength="${type === 'password' ? 128 : type === 'cidrs' ? 2048 : 512}" autocomplete="${type === 'password' ? 'new-password' : 'off'}" spellcheck="false" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(value)}" /></label>`;
      };
      const initialArgument = command.argumentType === 'path' ? pathDefault(command.pathPrefill) : command.defaultValue ?? '';
      const initialSecondaryArgument = command.secondaryArgumentType === 'path' ? pathDefault(command.secondaryPathPrefill) : command.secondaryDefaultValue ?? '';
      const initialAdditionalArgument = (field: TerminalQuickCommandArgument) => field.type === 'os' ? selectedDockerOS : field.type === 'provider' ? selectedDockerProvider : field.defaultValue ?? '';
      const popup = document.createElement('div');
      popup.className = 'modal-backdrop terminal-command-backdrop';
      popup.innerHTML = `<section class="modal terminal-command-dialog" role="dialog" aria-modal="true" aria-labelledby="quick-dialog-title" aria-describedby="quick-dialog-description">
        <div class="modal-heading"><div><div class="eyebrow">${command.category === 'Cài đặt' ? 'THIẾT LẬP VPS' : 'LỆNH NHANH · VPS'}</div><h2 id="quick-dialog-title">${escapeHtml(command.label)}</h2></div><button class="icon-plain" type="button" data-command-cancel aria-label="Đóng">${icon('close')}</button></div>
        <p class="terminal-command-description" id="quick-dialog-description">${escapeHtml(command.description)}</p>
        ${command.argumentLabel ? renderCommandArgumentField('quick-dialog-argument', command.argumentLabel, command.argumentType, initialArgument, command.placeholder) : ''}
        ${command.secondaryArgumentLabel ? renderCommandArgumentField('quick-dialog-secondary-argument', command.secondaryArgumentLabel, command.secondaryArgumentType, initialSecondaryArgument, command.secondaryPlaceholder) : ''}
        ${(command.additionalArguments ?? []).map((field, index) => renderCommandArgumentField(`quick-dialog-extra-${index}`, field.label, field.type, initialAdditionalArgument(field), field.placeholder)).join('')}
        ${command.warning ? `<div class="terminal-command-warning">${escapeHtml(command.warning)}</div>` : ''}
        <div class="terminal-command-preview"><span>LỆNH SẼ CHẠY</span><code id="quick-dialog-preview">${escapeHtml(command.example)}</code></div>
        <p class="terminal-command-error" id="quick-dialog-error" aria-live="polite"></p>
        <div class="modal-actions terminal-command-actions"><button class="button button-secondary" type="button" data-command-cancel>Hủy</button><button class="button button-primary" type="button" data-command-run>Chạy lệnh</button></div>
      </section>`;
      dialogRoot.append(popup);
      const argumentInput = popup.querySelector<HTMLInputElement | HTMLSelectElement>('#quick-dialog-argument');
      const secondaryArgumentInput = popup.querySelector<HTMLInputElement | HTMLSelectElement>('#quick-dialog-secondary-argument');
      const extraArgumentInputs = (command.additionalArguments ?? []).map((_, index) => popup.querySelector<HTMLInputElement | HTMLSelectElement>(`#quick-dialog-extra-${index}`));
      const preview = popup.querySelector<HTMLElement>('#quick-dialog-preview');
      const errorMessage = popup.querySelector<HTMLElement>('#quick-dialog-error');
      const runButton = popup.querySelector<HTMLButtonElement>('[data-command-run]');
      const extraArgumentValues = () => extraArgumentInputs.map((input) => input?.value ?? '');
      const nginxOptionIndex = (type: TerminalQuickCommandArgument['type']) => (command.additionalArguments ?? []).findIndex((field) => field.type === type);
      const nginxToggleIndices = (command.additionalArguments ?? []).map((field, index) => field.type === 'toggle' ? index : -1).filter((index) => index >= 0);
      const syncNginxOptions = () => {
        if (command.id !== 'setup-nginx-project') return;
        const subdomainsInput = extraArgumentInputs[nginxToggleIndices[1]];
        const preloadInput = extraArgumentInputs[nginxToggleIndices[2]];
        const hstsEnabled = extraArgumentInputs[nginxToggleIndices[0]]?.value === 'yes';
        if (!hstsEnabled) {
          if (subdomainsInput) subdomainsInput.value = 'no';
          if (preloadInput) preloadInput.value = 'no';
        } else if (subdomainsInput?.value !== 'yes' && preloadInput) {
          preloadInput.value = 'no';
        }
        if (subdomainsInput) subdomainsInput.disabled = !hstsEnabled;
        if (preloadInput) preloadInput.disabled = !hstsEnabled || subdomainsInput?.value !== 'yes';
        const cdnEnabled = nginxToggleIndices.length >= 4 && extraArgumentInputs[nginxToggleIndices[3]]?.value === 'yes';
        const headerIndex = nginxOptionIndex('client-ip-header');
        const cidrIndex = nginxOptionIndex('cidrs');
        if (headerIndex >= 0 && extraArgumentInputs[headerIndex]) extraArgumentInputs[headerIndex]!.disabled = !cdnEnabled;
        if (cidrIndex >= 0 && extraArgumentInputs[cidrIndex]) extraArgumentInputs[cidrIndex]!.disabled = !cdnEnabled;
      };
      const isExtraArgumentValid = (field: TerminalQuickCommandArgument, value: string) => {
        if (field.type === 'cidrs' && command.id === 'setup-nginx-project') {
          if (nginxToggleIndices.length >= 4 && extraArgumentInputs[nginxToggleIndices[3]]?.value === 'yes' && !value) return false;
        }
        return (field.optional && !value) || validQuickCommandArgument({ ...command, argumentType: field.type }, value);
      };
      const hasValidArguments = () => (!command.argumentLabel || validQuickCommandArgument(command, argumentInput?.value.trim() ?? ''))
        && (!command.secondaryArgumentLabel || validQuickCommandArgument(command, secondaryArgumentInput?.value.trim() ?? '', true))
        && (command.additionalArguments ?? []).every((field, index) => {
          const value = extraArgumentInputs[index]?.value.trim() ?? '';
          const osIndex = (command.additionalArguments ?? []).findIndex((item) => item.type === 'os');
          const selectedOS = osIndex >= 0 ? extraArgumentInputs[osIndex]?.value : '';
          if (field.type === 'provider' && value === 'vietnix' && selectedOS === 'debian') return false;
          return isExtraArgumentValid(field, value);
        });
      const updatePopup = () => {
        const argument = argumentInput?.value.trim() ?? '';
        const secondaryArgument = secondaryArgumentInput?.value.trim() ?? '';
        if (preview) preview.textContent = hasValidArguments() ? command.build(argument, secondaryArgument, extraArgumentValues().map((value) => value.trim())) : command.example;
        if (runButton) runButton.disabled = !terminalReady || !hasValidArguments();
      };
      const closePopup = () => {
        popup.remove();
        if (updateCommandPopup === updatePopup) updateCommandPopup = null;
        if (trigger.isConnected) trigger.focus();
      };
      updateCommandPopup = updatePopup;
      syncNginxOptions();
      updatePopup();
      argumentInput?.addEventListener('input', updatePopup);
      secondaryArgumentInput?.addEventListener('input', updatePopup);
      extraArgumentInputs.forEach((input, index) => {
        input?.addEventListener('input', updatePopup);
        input?.addEventListener('change', () => {
          const fieldType = command.additionalArguments?.[index]?.type;
          if (fieldType === 'os') {
            selectedDockerOS = input.value === 'debian' ? 'debian' : 'ubuntu';
            const providerIndex = (command.additionalArguments ?? []).findIndex((field) => field.type === 'provider');
            const providerInput = extraArgumentInputs[providerIndex];
            const vietnixOption = providerInput instanceof HTMLSelectElement ? providerInput.querySelector<HTMLOptionElement>('option[value="vietnix"]') : null;
            if (vietnixOption) vietnixOption.disabled = selectedDockerOS === 'debian';
            if (selectedDockerOS === 'debian' && providerInput instanceof HTMLSelectElement && providerInput.value === 'vietnix') providerInput.value = 'other';
            selectedDockerProvider = providerInput?.value === 'vietnix' ? 'vietnix' : 'other';
          } else if (fieldType === 'provider') {
            selectedDockerProvider = input.value === 'vietnix' ? 'vietnix' : 'other';
          }
          syncNginxOptions();
          updatePopup();
        });
      });
      popup.querySelectorAll<HTMLButtonElement>('[data-command-cancel]').forEach((button) => button.addEventListener('click', closePopup));
      popup.addEventListener('click', (event) => { if (event.target === popup) closePopup(); });
      popup.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') { event.stopPropagation(); closePopup(); }
      });
      runButton?.addEventListener('click', async () => {
        const argument = argumentInput?.value.trim() ?? '';
        const secondaryArgument = secondaryArgumentInput?.value.trim() ?? '';
        const additionalArguments = extraArgumentValues().map((value) => value.trim());
        if (!hasValidArguments()) {
          const invalidExtraIndex = (command.additionalArguments ?? []).findIndex((field, index) => {
            const value = additionalArguments[index] ?? '';
            return !isExtraArgumentValid(field, value);
          });
          const invalidPrimary = Boolean(command.argumentLabel && !validQuickCommandArgument(command, argument, false));
          const invalidSecondary = !invalidPrimary && Boolean(command.secondaryArgumentLabel && !validQuickCommandArgument(command, secondaryArgument, true));
          const invalidType = invalidPrimary ? command.argumentType : invalidSecondary ? command.secondaryArgumentType : command.additionalArguments?.[invalidExtraIndex]?.type;
          if (errorMessage) errorMessage.textContent = invalidType === 'host' ? 'Nhập hostname hoặc IPv4 hợp lệ.' : invalidType === 'domain' ? 'Nhập domain hợp lệ, ví dụ app.example.com.' : invalidType === 'cert-path' ? 'Nhập đường dẫn tuyệt đối của file chứng chỉ, không dùng dấu cách hoặc .. .' : invalidType === 'email' ? 'Nhập địa chỉ email hợp lệ.' : invalidType === 'memory' ? 'Nhập giới hạn RAM, ví dụ 512m hoặc 1g.' : invalidType === 'password' ? 'Mật khẩu cần dài 12–128 ký tự và chỉ dùng chữ, số, ._!@#%^&*+=-.' : invalidType === 'provider' ? 'Vietnix chỉ dùng với Ubuntu.' : invalidType === 'cidrs' ? 'Nhập CIDR IPv4/IPv6 hợp lệ của proxy được tin cậy, ví dụ 203.0.113.0/24.' : invalidType === 'port' ? 'Nhập cổng từ 1 đến 65535.' : invalidType === 'path' ? 'Nhập đường dẫn hợp lệ; file và thư mục đích cần có tên.' : invalidType === 'mode' ? 'Nhập quyền dạng số gồm 3 hoặc 4 chữ số từ 0 đến 7.' : invalidType === 'owner' ? 'Nhập user hoặc user:group hợp lệ.' : invalidType === 'pattern' || invalidType === 'text' ? 'Nhập giá trị tìm kiếm hợp lệ, không chứa ký tự xuống dòng.' : 'Nhập giá trị hợp lệ.';
          if (invalidPrimary) argumentInput?.focus();
          else if (invalidSecondary) secondaryArgumentInput?.focus();
          else if (invalidExtraIndex >= 0) extraArgumentInputs[invalidExtraIndex]?.focus();
          return;
        }
        if (!terminalReady || socket.readyState !== WebSocket.OPEN) {
          if (errorMessage) errorMessage.textContent = 'Phiên terminal chưa kết nối. Hãy chờ kết nối rồi thử lại.';
          return;
        }
        if (command.confirmTitle) {
          const confirmationMessage = command.id === 'setup-docker'
            ? `Cài Docker cho ${additionalArguments[0] === 'debian' ? 'Debian' : 'Ubuntu'}${additionalArguments[0] === 'ubuntu' && additionalArguments[1] === 'vietnix' ? ' trên VPS Vietnix (đổi mirror APT)' : ''} trên ${serverName}?`
            : command.confirmMessage?.(argument, serverName, secondaryArgument) ?? `Chạy lệnh này trên ${serverName}?`;
          const accepted = await requestConfirmation(
            command.confirmTitle,
            confirmationMessage,
            command.confirmLabel ?? 'Xác nhận',
          );
          if (!accepted || !popup.isConnected || !terminalReady || socket.readyState !== WebSocket.OPEN) return;
        }
        terminalSecretQueue = (command.additionalArguments ?? []).flatMap((field, index) => field.secretPrompt ? [{ prompt: field.secretPrompt, value: additionalArguments[index] ?? '' }] : []);
        terminalSecretPromptBuffer = '';
        if (terminalSecretTimeout !== undefined) window.clearTimeout(terminalSecretTimeout);
        if (terminalSecretQueue.length) {
          terminalSecretTimeout = window.setTimeout(() => {
            terminalSecretQueue = [];
            terminalSecretPromptBuffer = '';
            terminalSecretTimeout = undefined;
          }, 60_000);
        }
        socket.send(JSON.stringify({ type: 'input', data: `${command.build(argument, secondaryArgument, additionalArguments)}\r` }));
        closePopup();
        terminal.focus();
      });
      if (argumentInput) {
        argumentInput.focus();
        if (argumentInput instanceof HTMLInputElement) argumentInput.setSelectionRange(argumentInput.value.length, argumentInput.value.length);
      }
      else if (extraArgumentInputs[0]) extraArgumentInputs[0].focus();
      else runButton?.focus();
    };
    dialogRoot.querySelectorAll<HTMLButtonElement>('[data-quick-command]').forEach((tile) => tile.addEventListener('click', () => {
      const command = terminalQuickCommands.find((entry) => entry.id === tile.dataset.quickCommand)
      if (command && terminalReady) openQuickCommandPopup(command, tile);
    }));
    setupSidebar?.addEventListener('click', (event) => {
      if (!(event.target instanceof Element)) return;
      const tile = event.target.closest<HTMLButtonElement>('[data-setup-command]');
      if (!tile || !terminalReady) return;
      const command = setupCommands.find((entry) => entry.id === tile.dataset.setupCommand);
      if (command) openQuickCommandPopup(command, tile);
    });
    const resizeObserver = new ResizeObserver(() => { if (screen.isConnected) fit.fit(); });
    resizeObserver.observe(screen);
    let disposed = false;
    activeSessionCleanup = () => {
      if (disposed) return;
      disposed = true;
      terminalSecretQueue = [];
      terminalSecretPromptBuffer = '';
      if (terminalSecretTimeout !== undefined) window.clearTimeout(terminalSecretTimeout);
      resizeObserver.disconnect();
      workingDirectoryHandler.dispose();
      terminal.dispose();
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close(1000, 'User closed terminal.');
    };
    const sendResize = (cols: number, rows: number) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'resize', cols, rows }));
    };
    terminal.onData((data) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'input', data }));
    });
    terminal.onResize(({ cols, rows }) => sendResize(cols, rows));
    socket.addEventListener('open', () => {
      setTerminalStatus('Đã xác thực · đang mở shell');
      sendResize(terminal.cols, terminal.rows);
    });
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      try {
        const message = JSON.parse(event.data) as { type?: string; data?: string; message?: string; code?: number | null; cwd?: string };
        if (message.type === 'ready') {
          if (message.cwd?.startsWith('/') && !/[\0\r\n]/.test(message.cwd)) terminalWorkingDirectory = message.cwd;
          setTerminalReady(true);
          terminal.options.disableStdin = false;
          setTerminalStatus('Đã kết nối', true);
          sendResize(terminal.cols, terminal.rows);
          terminal.focus();
        } else if (message.type === 'output' && typeof message.data === 'string') {
          sendQueuedSecretForPrompt(message.data);
          writeTerminalOutput(message.data);
        }
        else if (message.type === 'error' && typeof message.message === 'string') {
          setTerminalReady(false);
          setTerminalStatus('Lỗi terminal');
          writeTerminalOutput(`\r\n\x1b[31m${message.message}\x1b[0m\r\n`);
        } else if (message.type === 'exit') {
          terminalSecretQueue = [];
          terminalSecretPromptBuffer = '';
          if (terminalSecretTimeout !== undefined) window.clearTimeout(terminalSecretTimeout);
          terminalSecretTimeout = undefined;
          setTerminalReady(false);
          terminal.options.disableStdin = true;
          setTerminalStatus(`Shell đã đóng${message.code === null || message.code === undefined ? '' : ` (mã ${message.code})`}`);
        }
      } catch {
        writeTerminalOutput('\r\n\x1b[31mDữ liệu terminal không hợp lệ.\x1b[0m\r\n');
      }
    });
    socket.addEventListener('close', () => {
      terminalSecretQueue = [];
      terminalSecretPromptBuffer = '';
      if (terminalSecretTimeout !== undefined) window.clearTimeout(terminalSecretTimeout);
      terminalSecretTimeout = undefined;
      setTerminalReady(false);
      terminal.options.disableStdin = true;
      if (dialogRoot.contains(screen)) setTerminalStatus('Phiên SSH đã đóng');
    });
    socket.addEventListener('error', () => {
      setTerminalReady(false);
      setTerminalStatus('Không thể kết nối terminal');
    });
    terminal.focus();
  } catch (error) {
    setTerminalStatus(error instanceof Error ? error.message : 'Không thể tải terminal.');
  }
}

function openContainerLogs(serverId: string, containerId: string, containerName: string, serverName: string): void {
  closeActiveSession();
  dialogRoot.innerHTML = `<div class="modal-backdrop terminal-backdrop" data-action="close-modal"><section class="modal container-logs-modal" role="dialog" aria-modal="true" aria-labelledby="container-logs-title">
    <header class="terminal-modal-header"><div><div class="eyebrow">LOG CONTAINER · ${escapeHtml(serverName)}</div><h2 id="container-logs-title">${escapeHtml(containerName)}</h2></div><div class="terminal-connection-state"><i></i><span id="container-logs-status">Đang kết nối...</span></div><button class="icon-plain" type="button" data-action="close-modal" aria-label="Đóng log">${icon('close')}</button></header>
    <pre class="container-log-output" id="container-log-output" aria-live="polite"></pre>
    <footer class="terminal-modal-footer"><span>200 dòng gần nhất · cập nhật trực tiếp</span><div><button class="button button-secondary" type="button" data-action="clear-container-logs">Xóa nội dung</button><button class="button button-secondary" type="button" data-action="close-modal">Đóng</button></div></footer>
  </section></div>`;
  const output = dialogRoot.querySelector<HTMLPreElement>('#container-log-output');
  if (!output) return;
  const setStatus = (label: string, connected = false) => {
    const status = dialogRoot.querySelector<HTMLElement>('#container-logs-status');
    const indicator = dialogRoot.querySelector<HTMLElement>('.terminal-connection-state');
    if (status) status.textContent = label;
    indicator?.classList.toggle('terminal-connected', connected);
  };
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(`${protocol}//${window.location.host}/api/v1/servers/${encodeURIComponent(serverId)}/containers/${encodeURIComponent(containerId)}/logs`);
  let disposed = false;
  activeSessionCleanup = () => {
    if (disposed) return;
    disposed = true;
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close(1000, 'User closed log viewer.');
  };
  const appendOutput = (value: string) => {
    const combined = `${output.textContent ?? ''}${value}`;
    output.textContent = combined.length > 250_000 ? combined.slice(-250_000) : combined;
    output.scrollTop = output.scrollHeight;
  };
  socket.addEventListener('open', () => setStatus('Đang mở luồng log...'));
  socket.addEventListener('message', (event) => {
    if (typeof event.data !== 'string') return;
    try {
      const message = JSON.parse(event.data) as { type?: string; data?: string; message?: string; code?: number | null };
      if (message.type === 'ready') setStatus('Đang nhận log trực tiếp', true);
      else if (message.type === 'output' && typeof message.data === 'string') appendOutput(message.data);
      else if (message.type === 'error' && typeof message.message === 'string') {
        setStatus('Không thể đọc log');
        appendOutput(`${message.message}\n`);
      } else if (message.type === 'exit') {
        setStatus(message.code === null || message.code === undefined || message.code === 0 ? 'Luồng log đã kết thúc' : `Luồng log kết thúc với mã ${message.code}`);
      }
    } catch {
      appendOutput('Không đọc được dữ liệu log.\n');
    }
  });
  socket.addEventListener('close', () => {
    if (!disposed) setStatus('Luồng log đã đóng');
  });
  socket.addEventListener('error', () => setStatus('Không thể kết nối luồng log'));
}

function showDialog(kind: 'server' | 'monitor'): void {
  const isServer = kind === 'server';
  dialogRoot.innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal ssh-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <div class="modal-heading"><div><div class="eyebrow">${isServer ? 'KẾT NỐI VPS' : 'TÌNH TRẠNG DỊCH VỤ'}</div><h2 id="modal-title">${isServer ? 'Thêm VPS qua SSH' : 'Tạo giám sát'}</h2></div><button class="icon-plain" type="button" data-action="close-modal" aria-label="Đóng">${icon('close')}</button></div>
    <form id="create-form" data-kind="${kind}"><label class="form-field"><span>${isServer ? 'Tên VPS' : 'Tên giám sát'}</span><input name="name" required maxlength="80" placeholder="${isServer ? 'production-api-01' : 'API công khai'}" /></label>
      ${isServer ? `<label class="form-field"><span>ĐỊA CHỈ VPS</span><input name="host" required maxlength="253" placeholder="203.0.113.10 hoặc vps.example.com" /></label>
      <div class="ssh-form-grid"><label class="form-field"><span>CỔNG SSH</span><input name="port" type="number" required min="1" max="65535" value="22" /></label><label class="form-field"><span>TÀI KHOẢN SSH</span><input name="username" required maxlength="32" placeholder="ubuntu" /></label></div>
      <label class="form-field"><span>KHÓA RIÊNG SSH</span><textarea name="privateKey" required rows="6" autocomplete="off" spellcheck="false" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"></textarea></label>
      <label class="form-field"><span>Mật khẩu mở khóa SSH key (nếu có)</span><input name="passphrase" type="password" maxlength="4096" autocomplete="off" /></label>` : '<label class="form-field"><span>Loại kiểm tra</span><select name="type" id="monitor-type"><option value="http">HTTP / HTTPS</option><option value="tcp">Cổng TCP</option><option value="container">Trạng thái container</option></select></label><label class="form-field"><span id="monitor-target-label">URL HTTP/HTTPS</span><input name="target" id="monitor-target" required maxlength="240" placeholder="https://api.example.com/health" /></label>'}
      <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Hủy</button><button class="button button-primary" type="submit">${isServer ? 'Kiểm tra fingerprint' : 'Lưu giám sát'}</button></div>
    </form></section></div>`;
  dialogRoot.querySelector<HTMLInputElement>('input[name="name"]')?.focus();
}

function showSshFingerprintDialog(fingerprint: string): void {
  dialogRoot.innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal ssh-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <div class="modal-heading"><div><div class="eyebrow">XÁC MINH MÁY CHỦ</div><h2 id="modal-title">Đối chiếu fingerprint SSH</h2></div><button class="icon-plain" type="button" data-action="close-modal" aria-label="Đóng">${icon('close')}</button></div>
    <label class="form-field"><span>Fingerprint máy chủ SSH</span><input readonly value="${escapeHtml(fingerprint)}" /></label>
    <label class="ssh-confirm-label"><input id="confirm-host-fingerprint" type="checkbox" /> Tôi đã đối chiếu fingerprint với nhà cung cấp VPS.</label>
    <div class="modal-actions"><button class="button button-secondary" type="button" data-action="close-modal">Hủy</button><button class="button button-primary" type="button" data-action="confirm-ssh-host" disabled>Thêm VPS và kết nối</button></div>
  </section></div>`;
}

document.querySelectorAll<HTMLElement>('[data-icon]').forEach((element) => { element.innerHTML = icon(element.dataset.icon ?? 'overview'); });
document.querySelector('#today-label')!.textContent = new Intl.DateTimeFormat('vi-VN', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date());

function initialViewFromLocation(): ViewName {
  if (/^\/report\/[A-Za-z0-9_-]{43}$/.test(window.location.pathname)) return 'overview';
  const legacyHash = window.location.hash.slice(1);
  if (Object.hasOwn(pageRoutes, legacyHash)) {
    const legacyView = legacyHash as ViewName;
    window.history.replaceState(null, '', getPathForView(legacyView));
    return legacyView;
  }

  const pathView = getViewForPath(window.location.pathname);
  if (pathView) {
    const cleanPath = getPathForView(pathView);
    if (window.location.pathname !== cleanPath) window.history.replaceState(null, '', cleanPath);
    return pathView;
  }

  window.history.replaceState(null, '', getPathForView('overview'));
  return 'overview';
}

window.addEventListener('popstate', () => {
  if (!landingRoot.hidden) return;
  state.view = getViewForPath(window.location.pathname) ?? 'overview';
  state.query = '';
  state.filter = 'all';
  render();
  void refreshData().catch((error: unknown) => showToast(error instanceof Error ? error.message : 'Không thể làm mới dữ liệu.', 'error'));
});

let mobileNavPressTimer: number | null = null;
let mobileNavTooltipTimer: number | null = null;
let mobileNavSuppressClickTimer: number | null = null;
let mobileNavPressedTarget: HTMLButtonElement | null = null;
let mobileNavSuppressClick: HTMLButtonElement | null = null;
let mobileNavLongPressActivated = false;

document.addEventListener('pointerdown', (event) => {
  if (event.pointerType !== 'touch' || !window.matchMedia('(max-width: 700px)').matches) return;
  const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.nav-link[data-view]') : null;
  if (!target) return;

  if (mobileNavPressTimer !== null) window.clearTimeout(mobileNavPressTimer);
  if (mobileNavTooltipTimer !== null) window.clearTimeout(mobileNavTooltipTimer);
  if (mobileNavSuppressClickTimer !== null) window.clearTimeout(mobileNavSuppressClickTimer);
  mobileNavSuppressClickTimer = null;
  mobileNavSuppressClick = null;
  document.querySelectorAll<HTMLElement>('.nav-link[data-label-open="true"]').forEach((link) => link.removeAttribute('data-label-open'));
  mobileNavPressedTarget = target;
  mobileNavLongPressActivated = false;
  mobileNavPressTimer = window.setTimeout(() => {
    if (mobileNavPressedTarget !== target || !target.isConnected) return;
    mobileNavLongPressActivated = true;
    target.dataset.labelOpen = 'true';
  }, 450);
});

document.addEventListener('pointerup', (event) => {
  if (mobileNavPressTimer !== null) window.clearTimeout(mobileNavPressTimer);
  mobileNavPressTimer = null;
  const releasedTarget = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.nav-link[data-view]') : null;
  const pressedTarget = mobileNavPressedTarget;
  if (pressedTarget && mobileNavLongPressActivated && releasedTarget === pressedTarget) {
    mobileNavSuppressClick = pressedTarget;
    mobileNavSuppressClickTimer = window.setTimeout(() => {
      mobileNavSuppressClick = null;
      mobileNavSuppressClickTimer = null;
    }, 700);
    mobileNavTooltipTimer = window.setTimeout(() => {
      pressedTarget.removeAttribute('data-label-open');
      mobileNavTooltipTimer = null;
    }, 1600);
  } else {
    pressedTarget?.removeAttribute('data-label-open');
  }
  mobileNavPressedTarget = null;
  mobileNavLongPressActivated = false;
});

document.addEventListener('pointercancel', () => {
  if (mobileNavPressTimer !== null) window.clearTimeout(mobileNavPressTimer);
  mobileNavPressTimer = null;
  mobileNavPressedTarget?.removeAttribute('data-label-open');
  mobileNavPressedTarget = null;
  mobileNavLongPressActivated = false;
});

document.addEventListener('click', async (event) => {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-view], [data-action]') : null;
  if (!target) return;
  const navTarget = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.nav-link[data-view]') : null;
  if (navTarget && mobileNavSuppressClick === navTarget) {
    mobileNavSuppressClick = null;
    if (mobileNavSuppressClickTimer !== null) window.clearTimeout(mobileNavSuppressClickTimer);
    mobileNavSuppressClickTimer = null;
    event.preventDefault();
    return;
  }
  if (target.dataset.view && Object.hasOwn(pageRoutes, target.dataset.view)) { event.preventDefault(); setView(target.dataset.view as ViewName); return; }
  const action = target.dataset.action;
  if (action === 'print-status-report') { window.print(); return; }
  if (action === 'open-date-picker') {
    const input = target.closest('.localized-datetime-field')?.querySelector<HTMLInputElement>('input[type="datetime-local"]');
    if (!input) return;
    input.focus();
    try { input.showPicker(); } catch { /* Focus remains available if the browser has no native picker API. */ }
    return;
  }
  if (action === 'open-feedback') openFeedbackDialog();
  else if (action === 'open-feedback-inbox') { void openFeedbackInbox(); }
  else if (action === 'test-alert-channel') {
    const form = app.querySelector<HTMLFormElement>('#alert-channel-form');
    if (!form || !form.reportValidity()) return;
    target.setAttribute('disabled', 'true');
    try {
      await testAlertChannel(alertChannelInputFromForm(form));
      showToast('Đã gửi tin nhắn thử. Hãy kiểm tra email hoặc Telegram.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Không gửi được tin nhắn thử.', 'error');
    } finally {
      target.removeAttribute('disabled');
    }
  }
  else if (action === 'save-feedback-status' && target.dataset.id && currentUser?.isAdmin) {
    const select = document.getElementById(`feedback-status-${target.dataset.id}`) as HTMLSelectElement | null;
    if (!select) return;
    target.setAttribute('disabled', 'true');
    try {
      await setFeedbackStatus(target.dataset.id, select.value as FeedbackStatus);
      showToast('Đã cập nhật trạng thái phản hồi.');
      await openFeedbackInbox();
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không cập nhật được trạng thái phản hồi.', 'error');
    }
  }
  else if (action === 'logout') {
    target.setAttribute('disabled', 'true');
    try {
      await logoutAccount();
      showAuthScreen('login');
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể đăng xuất.', 'error');
    }
  }
  else if (action === 'add-server') showDialog('server');
  else if (action === 'add-monitor') showDialog('monitor');
  else if (action === 'monitor-history' && target.dataset.id) { void openMonitorHistory(target.dataset.id, target.dataset.name ?? 'Monitor'); }
  else if (action === 'delete-monitor' && target.dataset.id) {
    const name = target.dataset.name ?? 'monitor này';
    if (!await requestConfirmation('Xóa monitor?', `Xóa monitor “${name}” và lịch sử kiểm tra? Các sự cố đã ghi nhận vẫn được giữ lại.`)) return;
    target.setAttribute('disabled', 'true');
    try {
      await deleteMonitor(target.dataset.id);
      await refreshData();
      showToast(`Đã xóa monitor ${name}.`);
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể xóa monitor.', 'error');
    }
  }
  else if (action === 'open-terminal' && target.dataset.id) { void openTerminal(target.dataset.id, target.dataset.name ?? 'VPS'); }
  else if (action === 'open-container-logs' && target.dataset.serverId && target.dataset.containerId) {
    openContainerLogs(target.dataset.serverId, target.dataset.containerId, target.dataset.name ?? 'Container', target.dataset.serverName ?? 'VPS');
  }
  else if (action === 'clear-container-logs') {
    const output = dialogRoot.querySelector<HTMLPreElement>('#container-log-output');
    if (output) output.textContent = '';
  }
  else if (action === 'delete-container' && target.dataset.serverId && target.dataset.containerId) {
    const name = target.dataset.name ?? 'container này';
    const serverName = target.dataset.serverName ?? 'VPS này';
    if (!await requestConfirmation('Xóa container?', `Xóa "${name}" trên ${serverName}? Container đang chạy sẽ bị dừng và xóa khỏi VPS.`, 'Xóa container')) return;
    target.setAttribute('disabled', 'true');
    try {
      await deleteContainer(target.dataset.serverId, target.dataset.containerId);
      await refreshData();
      showToast(`Đã xóa container ${name} khỏi VPS.`);
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể xóa container trên VPS.', 'error');
    }
  }
  else if (action === 'delete-network' && target.dataset.serverId && target.dataset.networkId) {
    const name = target.dataset.name ?? 'mạng Docker này';
    const serverName = target.dataset.serverName ?? 'VPS này';
    if (!await requestConfirmation('Xóa mạng Docker?', `Xóa "${name}" trên ${serverName}? Docker sẽ từ chối nếu mạng còn container kết nối.`)) return;
    target.setAttribute('disabled', 'true');
    try {
      await deleteNetwork(target.dataset.serverId, target.dataset.networkId);
      await refreshData();
      showToast(`Đã xóa mạng Docker ${name} khỏi VPS.`);
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể xóa mạng Docker trên VPS.', 'error');
    }
  }
  else if (action === 'delete-server' && target.dataset.id) {
    const name = target.dataset.name ?? 'VPS này';
    if (!await requestConfirmation('Gỡ VPS khỏi VPScope?', `Gỡ "${name}" cùng cấu hình SSH và dữ liệu theo dõi? Máy chủ VPS thật sẽ không bị ảnh hưởng.`, 'Gỡ VPS')) return;
    target.setAttribute('disabled', 'true');
    try {
      await deleteServer(target.dataset.id);
      await refreshData();
      showToast(`Đã gỡ ${name} khỏi VPScope.`);
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể gỡ VPS khỏi VPScope.', 'error');
    }
  }
  else if (action === 'delete-incident' && target.dataset.id) {
    const name = target.dataset.name ?? 'sự cố này';
    if (!await requestConfirmation('Xóa sự cố?', `Xóa vĩnh viễn "${name}" khỏi lịch sử?`)) return;
    target.setAttribute('disabled', 'true');
    try {
      await deleteIncident(target.dataset.id);
      await refreshData();
      showToast('Đã xóa sự cố khỏi lịch sử.');
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể xóa sự cố.', 'error');
    }
  }
  else if (action === 'check-ssh' && target.dataset.id) {
    target.setAttribute('disabled', 'true');
    try {
      const result = await checkSshServer(target.dataset.id);
      await refreshData();
      showToast(result.data.warning ?? 'Đã kiểm tra SSH và cập nhật dữ liệu VPS.', result.data.warning ? 'error' : 'success');
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể kiểm tra SSH.', 'error');
    }
  }
  else if (action === 'confirm-ssh-host' && pendingSshInput) {
    const checkbox = dialogRoot.querySelector<HTMLInputElement>('#confirm-host-fingerprint');
    if (!checkbox?.checked) return;
    target.setAttribute('disabled', 'true');
    try {
      const result = await createServer({ ...pendingSshInput, hostFingerprint: dialogRoot.querySelector<HTMLInputElement>('.form-field input[readonly]')?.value ?? '' });
      pendingSshInput = null;
      dialogRoot.innerHTML = '';
      await refreshData();
      const server = state.servers.find((entry) => entry.id === result.data.id);
      if (server?.connectionError) showToast(`VPS đã lưu nhưng cần kiểm tra SSH/Docker: ${server.connectionError}`, 'error');
      else showToast('Đã kết nối SSH và lưu dữ liệu VPS.');
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể kết nối VPS qua SSH.', 'error');
    }
  }
  else if (action === 'confirm-confirmation') settleConfirmation(true);
  else if (action === 'cancel-confirmation' && (target.tagName === 'BUTTON' || event.target === target)) settleConfirmation(false);
  else if (action === 'close-modal' && (target.tagName === 'BUTTON' || event.target === target)) { pendingSshInput = null; closeActiveSession(); dialogRoot.innerHTML = ''; }
  else if (action === 'plan-info') setView('billing');
  else if (action === 'select-plan' && target.dataset.plan) {
    const planId = target.dataset.plan;
    if (!['developer', 'agency', 'pro'].includes(planId)) return;
    target.setAttribute('disabled', 'true');
    try {
      const result = await createBillingCheckout({ planId: planId as 'developer' | 'agency' | 'pro', provider: 'momo' });
      window.location.assign(result.data.payUrl);
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể tạo giao dịch thanh toán.', 'error');
    }
  }
  else if (action === 'cancel-billing-subscription') {
    const paidThrough = state.billing?.subscription.currentPeriodEnd;
    const currentSubscription = state.billing?.subscription;
    const renewalOverdue = currentSubscription?.status === 'past_due'
      || (currentSubscription?.provider === 'momo' && Boolean(currentSubscription.currentPeriodEnd) && Date.parse(currentSubscription.currentPeriodEnd!) <= Date.now());
    const endText = renewalOverdue
      ? 'Gói đã hết hạn. Hủy để dừng các lần thử thu phí tiếp theo.'
      : paidThrough ? `Gói vẫn hoạt động đến ${formatDateTime(paidThrough)}.` : 'Gói vẫn hoạt động đến hết kỳ hiện tại.';
    if (!await requestConfirmation('Hủy gia hạn gói?', `${endText} VPScope sẽ không thu khoản thanh toán định kỳ tiếp theo.`, 'Hủy gia hạn')) return;
    target.setAttribute('disabled', 'true');
    try {
      await cancelBillingSubscription();
      await refreshData();
      showToast('Đã hủy gia hạn. Quyền lợi gói còn hiệu lực đến hết kỳ đã thanh toán.');
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể hủy gia hạn.', 'error');
    }
  }
  else if (action === 'delete-deployment-hook' && target.dataset.id) {
    if (!await requestConfirmation('Thu hồi webhook?', `Token của “${target.dataset.name ?? 'webhook này'}” sẽ mất hiệu lực ngay.` , 'Thu hồi')) return;
    target.setAttribute('disabled', 'true');
    try { await deleteDeploymentHook(target.dataset.id); await refreshData(); showToast('Đã thu hồi webhook CI/CD.'); }
    catch (error) { target.removeAttribute('disabled'); showToast(error instanceof Error ? error.message : 'Không thể thu hồi webhook.', 'error'); }
  }
  else if (action === 'copy-deployment-hook-command' && target.dataset.command) {
    try { await navigator.clipboard.writeText(target.dataset.command); showToast('Đã sao chép lệnh webhook.'); }
    catch { showToast('Trình duyệt không cho phép sao chép lệnh.', 'error'); }
  }
  else if (action === 'save-workspace-role' && target.dataset.id) {
    const select = document.getElementById(`workspace-role-${target.dataset.id}`) as HTMLSelectElement | null;
    if (!select) return;
    target.setAttribute('disabled', 'true');
    try { await updateWorkspaceMemberRole(target.dataset.id, select.value as 'admin' | 'member' | 'viewer'); await refreshData(); showToast('Đã cập nhật quyền thành viên.'); }
    catch (error) { target.removeAttribute('disabled'); showToast(error instanceof Error ? error.message : 'Không thể cập nhật quyền.', 'error'); }
  }
  else if (action === 'remove-workspace-member' && target.dataset.id) {
    if (!await requestConfirmation('Xóa thành viên?', `${target.dataset.name ?? 'Thành viên'} sẽ mất quyền truy cập workspace ngay.`, 'Xóa thành viên')) return;
    target.setAttribute('disabled', 'true');
    try { await removeWorkspaceMember(target.dataset.id); await refreshData(); showToast('Đã xóa thành viên khỏi workspace.'); }
    catch (error) { target.removeAttribute('disabled'); showToast(error instanceof Error ? error.message : 'Không thể xóa thành viên.', 'error'); }
  }
  else if (action === 'delete-alert-channel' && target.dataset.id) {
    target.setAttribute('disabled', 'true');
    try {
      await deleteAlertChannel(target.dataset.id);
      await refreshData();
      showToast('Đã xóa kênh thông báo.');
    } catch (error) {
      target.removeAttribute('disabled');
      showToast(error instanceof Error ? error.message : 'Không thể xóa kênh thông báo.', 'error');
    }
  }
  else if (action === 'resolve-incident' && target.dataset.id) {
    target.setAttribute('disabled', 'true');
    try { await resolveIncident(target.dataset.id); await refreshData(); showToast('Đã đánh dấu sự cố đã xử lý.'); }
    catch (error) { target.removeAttribute('disabled'); showToast(error instanceof Error ? error.message : 'Không thể cập nhật sự cố.', 'error'); }
  }
  else if (action === 'end-maintenance' && target.dataset.id) {
    target.setAttribute('disabled', 'true');
    try { await endMaintenanceWindow(target.dataset.id); await refreshData(); showToast('Đã kết thúc bảo trì. VPScope sẽ gửi một thông báo tổng hợp nếu có sự cố phát sinh.'); }
    catch (error) { target.removeAttribute('disabled'); showToast(error instanceof Error ? error.message : 'Không thể kết thúc bảo trì.', 'error'); }
  }
  else if (action === 'cancel-maintenance' && target.dataset.id) {
    if (!await requestConfirmation('Hủy lịch bảo trì?', `Lịch “${target.dataset.name ?? ''}” chưa bắt đầu và sẽ bị xóa.`)) return;
    target.setAttribute('disabled', 'true');
    try { await deleteMaintenanceWindow(target.dataset.id); await refreshData(); showToast('Đã hủy lịch bảo trì.'); }
    catch (error) { target.removeAttribute('disabled'); showToast(error instanceof Error ? error.message : 'Không thể hủy lịch bảo trì.', 'error'); }
  }
  else if (action === 'copy-status-report' && target.dataset.url) {
    try {
      await navigator.clipboard.writeText(new URL(target.dataset.url, window.location.origin).href);
      showToast('Đã sao chép liên kết báo cáo.');
    } catch { showToast('Trình duyệt không cho phép sao chép liên kết.', 'error'); }
  }
  else if (action === 'delete-status-report' && target.dataset.id) {
    if (!await requestConfirmation('Xóa báo cáo?', `Liên kết công khai “${target.dataset.name ?? ''}” sẽ không còn truy cập được.`)) return;
    target.setAttribute('disabled', 'true');
    try { await deleteStatusReport(target.dataset.id); await refreshData(); showToast('Đã xóa báo cáo và thu hồi liên kết.'); }
    catch (error) { target.removeAttribute('disabled'); showToast(error instanceof Error ? error.message : 'Không thể xóa báo cáo.', 'error'); }
  }
});

authRoot.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('#auth-mode-switch') : null;
  if (!target) return;
  const currentMode = authRoot.querySelector<HTMLFormElement>('#auth-form')?.dataset.mode;
  showAuthScreen(currentMode === 'login' ? 'register' : 'login');
});

authRoot.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.id !== 'auth-form') return;
  event.preventDefault();
  const values = new FormData(form);
  const email = String(values.get('email') ?? '').trim();
  const password = String(values.get('password') ?? '');
  const registrationToken = String(values.get('registrationToken') ?? '');
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const mode = form.dataset.mode === 'register' ? 'register' : 'login';
  if (submit) submit.disabled = true;
  try {
    const result = mode === 'register'
      ? await registerAccount({ email, password, registrationToken })
      : await loginAccount({ email, password });
    showWorkspace(result.data);
  } catch (error) {
    showAuthScreen(mode, error instanceof Error ? error.message : 'Không thể đăng nhập.');
  }
});

window.addEventListener('vpscope-auth-expired', () => showAuthScreen('login', 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'));

dialogRoot.addEventListener('change', (event) => {
  const input = event.target;
  if (input instanceof HTMLSelectElement && input.id === 'monitor-type') {
    const target = dialogRoot.querySelector<HTMLInputElement>('#monitor-target');
    const label = dialogRoot.querySelector<HTMLElement>('#monitor-target-label');
    const type = input.value;
    if (label) label.textContent = type === 'http' ? 'URL HTTP/HTTPS' : type === 'tcp' ? 'Hostname:cổng' : 'Tên hoặc ID container';
    if (target) target.placeholder = type === 'http' ? 'https://api.example.com/health' : type === 'tcp' ? 'api.example.com:443' : 'api-container';
    return;
  }
  if (!(input instanceof HTMLInputElement) || input.id !== 'confirm-host-fingerprint') return;
  const button = dialogRoot.querySelector<HTMLButtonElement>('[data-action="confirm-ssh-host"]');
  if (button) button.disabled = !input.checked;
});

app.addEventListener('input', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  if (input.type === 'datetime-local') { updateLocalizedDateTimeDisplay(input); return; }
  if (input.id !== 'list-search') return;
  const cursor = input.selectionStart ?? input.value.length;
  state.query = input.value; render();
  const replacement = app.querySelector<HTMLInputElement>('#list-search');
  replacement?.focus(); replacement?.setSelectionRange(cursor, cursor);
});

app.addEventListener('change', (event) => {
  const select = event.target;
  if (!(select instanceof HTMLSelectElement)) return;
  if (select.id === 'list-filter') {
    state.filter = select.value; render();
  } else if (select.id === 'alert-channel-type') {
    const selectedType = select.value;
    app.querySelectorAll<HTMLElement>('[data-channel-fields]').forEach((fields) => {
      const visible = fields.dataset.channelFields === selectedType;
      fields.hidden = !visible;
      fields.querySelectorAll<HTMLInputElement>('input').forEach((input) => {
        input.required = visible && ['botToken', 'chatId', 'host', 'port', 'from', 'to'].includes(input.name);
      });
    });
  }
});

app.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.id !== 'alert-channel-form') return;
  event.preventDefault();
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    await createAlertChannel(alertChannelInputFromForm(form));
    await refreshData();
    showToast('Đã lưu kênh thông báo.');
  } catch (error) {
    if (submit) submit.disabled = false;
    showToast(error instanceof Error ? error.message : 'Không thể lưu kênh thông báo.', 'error');
  }
});

app.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !['maintenance-form', 'status-report-form', 'deploy-hook-form', 'workspace-member-form'].includes(form.id)) return;
  event.preventDefault();
  const values = new FormData(form);
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    const serverId = String(values.get('serverId') ?? '').trim() || undefined;
    if (form.id === 'maintenance-form') {
      const startsAt = new Date(String(values.get('startsAt') ?? '')).toISOString();
      const endsAt = new Date(String(values.get('endsAt') ?? '')).toISOString();
      await createMaintenanceWindow({
        name: String(values.get('name') ?? '').trim(),
        ...(serverId ? { serverId } : {}),
        startsAt,
        endsAt,
      });
      await refreshData();
      showToast('Đã đặt lịch bảo trì. Sự cố container trong khoảng này sẽ được gộp và gửi sau khi kết thúc.');
    } else if (form.id === 'status-report-form') {
      const fromAt = new Date(String(values.get('fromAt') ?? '')).toISOString();
      const toAt = new Date(String(values.get('toAt') ?? '')).toISOString();
      await createStatusReport({
        title: String(values.get('title') ?? '').trim(),
        serviceName: String(values.get('serviceName') ?? '').trim(),
        summary: String(values.get('summary') ?? '').trim(),
        fromAt,
        toAt,
        ...(serverId ? { serverId } : {}),
        ...(String(values.get('brandName') ?? '').trim() ? { brandName: String(values.get('brandName') ?? '').trim() } : {}),
        ...(String(values.get('logoUrl') ?? '').trim() ? { logoUrl: String(values.get('logoUrl') ?? '').trim() } : {}),
      });
      await refreshData();
      showToast('Đã tạo báo cáo và liên kết chia sẻ.');
    } else if (form.id === 'deploy-hook-form') {
      const result = await createDeploymentHook({ name: String(values.get('name') ?? '').trim(), ...(serverId ? { serverId } : {}) });
      await refreshData();
      openDeploymentHookTokenDialog(result.data.hook.id, result.data.hook.name, result.data.token);
    } else {
      await addWorkspaceMember({ email: String(values.get('email') ?? '').trim(), role: String(values.get('role') ?? 'member') as 'admin' | 'member' | 'viewer' });
      await refreshData();
      showToast('Đã thêm tài khoản vào workspace.');
    }
  } catch (error) {
    if (submit) submit.disabled = false;
    showToast(error instanceof Error ? error.message : 'Không thể lưu thông tin.', 'error');
  }
});

dialogRoot.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === 'feedback-form') {
    event.preventDefault();
    const values = new FormData(form);
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const error = dialogRoot.querySelector<HTMLElement>('#feedback-form-error');
    if (submit) submit.disabled = true;
    try {
      await submitFeedback({
        kind: values.get('kind') === 'bug' ? 'bug' : 'suggestion',
        title: String(values.get('title') ?? '').trim(),
        description: String(values.get('description') ?? '').trim(),
        page: window.location.pathname,
      });
      dialogRoot.innerHTML = '';
      showToast('Đã nhận phản hồi. Cảm ơn bạn đã giúp VPScope tốt hơn.');
    } catch (submitError) {
      if (submit) submit.disabled = false;
      if (error) error.textContent = submitError instanceof Error ? submitError.message : 'Không gửi được phản hồi.';
    }
    return;
  }
  if (form.id !== 'create-form') return;
  event.preventDefault();
  const values = new FormData(form);
  const isServer = form.dataset.kind === 'server';
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    if (isServer) {
      pendingSshInput = {
        name: String(values.get('name') ?? '').trim(),
        host: String(values.get('host') ?? '').trim(),
        port: Number(values.get('port') ?? 22),
        username: String(values.get('username') ?? '').trim(),
        privateKey: String(values.get('privateKey') ?? '').trim(),
        passphrase: String(values.get('passphrase') ?? ''),
      };
      const preview = await previewSshFingerprint({ host: pendingSshInput.host, port: pendingSshInput.port });
      showSshFingerprintDialog(preview.data.hostFingerprint);
    } else {
      await createMonitor({ name: String(values.get('name') ?? ''), target: String(values.get('target') ?? ''), type: String(values.get('type') ?? 'http') });
      dialogRoot.innerHTML = ''; await refreshData();
      showToast('Đã lưu giám sát, đang chờ lịch kiểm tra.');
    }
  } catch (error) { if (submit) submit.disabled = false; showToast(error instanceof Error ? error.message : 'Không thể lưu thông tin.', 'error'); }
});

function publicStatusReportMarkup(report: PublicStatusReport): string {
  const events = report.events.length ? report.events.map((item) => `<article class="public-report-event"><span class="public-report-event-mark ${item.status === 'open' ? 'event-open' : 'event-resolved'}"></span><div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(formatDateTime(item.startedAt))} · ${item.status === 'open' ? 'Đang theo dõi' : 'Đã xử lý'}</small></div></article>`).join('') : '<div class="public-report-no-events">Không ghi nhận sự cố trong khoảng thời gian này.</div>';
  const brand = report.logoUrl ? `<img class="public-report-logo" src="${escapeHtml(report.logoUrl)}" alt="${escapeHtml(report.brandName ?? 'Logo agency')}" />` : !report.brandName ? '<span class="brand-mark"><span></span><span></span><span></span></span>' : '';
  const brandName = report.brandName ?? (report.logoUrl ? '' : 'vpscope');
  return `${report.pdfEnabled ? '<div class="public-report-actions"><button class="button button-secondary" type="button" data-action="print-status-report">In / Lưu PDF</button></div>' : ''}<section class="public-report-card"><div class="public-report-brand">${brand}<strong>${escapeHtml(brandName)}</strong></div><div class="eyebrow">BÁO CÁO TÌNH TRẠNG DỊCH VỤ</div><h1>${escapeHtml(report.title)}</h1><p class="public-report-service">${escapeHtml(report.serviceName)}</p>
    <div class="public-report-status ${report.events.some((item) => item.status === 'open') ? 'report-status-warning' : ''}"><span></span>${report.events.some((item) => item.status === 'open') ? 'Có sự cố cần theo dõi' : report.eventCount ? 'Các sự cố trong kỳ đã được xử lý' : 'Hoạt động ổn định trong kỳ'}</div>
    <div class="public-report-period">${escapeHtml(formatDateTime(report.fromAt))} – ${escapeHtml(formatDateTime(report.toAt))}</div>${report.summary ? `<p class="public-report-summary">${escapeHtml(report.summary)}</p>` : ''}
    <h2>Dòng thời gian</h2><div class="public-report-timeline">${events}</div><footer>Báo cáo được tạo ${escapeHtml(formatDateTime(report.createdAt))}${report.brandName ? '' : ' bằng VPScope'}.</footer></section>`;
}

async function initializePublicReport(token: string): Promise<void> {
  appShell.hidden = true;
  authRoot.hidden = false;
  authRoot.classList.add('public-report-root');
  authRoot.innerHTML = '<section class="public-report-card"><div class="loading-state">Đang tải báo cáo…</div></section>';
  try {
    const result = await fetchPublicStatusReport(token);
    document.title = `${result.data.title} · Báo cáo VPScope`;
    document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.setAttribute('content', 'noindex, nofollow, noarchive');
    authRoot.innerHTML = publicStatusReportMarkup(result.data);
  } catch {
    document.title = 'Không tìm thấy báo cáo · VPScope';
    authRoot.innerHTML = '<section class="public-report-card"><div class="public-report-brand"><strong>vpscope</strong></div><h1>Không tìm thấy báo cáo</h1><p>Liên kết có thể đã bị thu hồi hoặc không còn hợp lệ.</p></section>';
  }
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (pendingConfirmation) { settleConfirmation(false); return; }
  if (activeSessionCleanup) return;
  pendingSshInput = null;
  dialogRoot.innerHTML = '';
});

const publicReportToken = window.location.pathname.match(/^\/report\/([A-Za-z0-9_-]{43})$/)?.[1];
const interactionKit = (globalThis as typeof globalThis & { BetterUI?: { init(scope?: ParentNode): unknown } }).BetterUI;
interactionKit?.init(document);
if (publicReportToken) {
  document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.setAttribute('content', 'noindex, nofollow, noarchive');
  void initializePublicReport(publicReportToken);
}
else if (window.location.pathname === '/' && !Object.hasOwn(pageRoutes, window.location.hash.slice(1))) {
  const showDesignPicker = new URLSearchParams(window.location.search).get('designs') === '1';
  document.body.classList.add('landing-body');
  landingRoot.innerHTML = landingPageMarkup(showDesignPicker);
  appShell.hidden = true;
  authRoot.hidden = true;
  initializeLandingPage(landingRoot, showDesignPicker);
  landingRoot.hidden = false;
  document.title = showDesignPicker ? 'VPScope — Chọn hướng thiết kế' : 'VPScope — Theo dõi VPS và Docker';
  document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.setAttribute('content', showDesignPicker ? 'noindex, nofollow, noarchive' : 'index, follow');
  const landingDescription = 'Theo dõi VPS, Docker, monitor và sự cố hạ tầng trong một bảng điều khiển. Bắt đầu với gói Free của VPScope.';
  document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute('content', landingDescription);
  document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.setAttribute('content', document.title);
  document.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.setAttribute('content', landingDescription);
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]') ?? document.createElement('link');
  canonical.rel = 'canonical';
  canonical.href = new URL('/', window.location.origin).href;
  if (!canonical.isConnected) document.head.append(canonical);
  const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]') ?? document.createElement('meta');
  ogUrl.setAttribute('property', 'og:url');
  ogUrl.content = canonical.href;
  if (!ogUrl.isConnected) document.head.append(ogUrl);
} else {
  document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.setAttribute('content', 'noindex, nofollow, noarchive');
  state.view = initialViewFromLocation();
  void initializeAuthentication();
}


