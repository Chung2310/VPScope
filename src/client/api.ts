import type {
  ApiCollection,
  AlertChannelInput,
  AlertChannelRecord,
  ContainerRecord,
  FeedbackKind,
  FeedbackRecord,
  FeedbackStatus,
  IncidentRecord,
  MaintenanceWindowRecord,
  MonitorRecord,
  MonitorResultRecord,
  NetworkRecord,
  OverviewResponse,
  PortRecord,
  ServerRecord,
  SshServerInput,
  PublicStatusReport,
  StatusReportRecord,
  BillingSnapshot,
  BillingOrderRecord,
  DeploymentHookRecord,
  WorkspaceMemberRecord,
  WorkspaceRole,
} from '../shared/contracts';

export interface WorkspaceData {
  overview: OverviewResponse;
  servers: ServerRecord[];
  containers: ContainerRecord[];
  ports: PortRecord[];
  networks: NetworkRecord[];
  monitors: MonitorRecord[];
  incidents: IncidentRecord[];
  alertChannels: AlertChannelRecord[];
  maintenanceWindows: MaintenanceWindowRecord[];
  statusReports: StatusReportRecord[];
}

export interface AuthUser {
  id: string;
  email: string;
  createdAt: string;
  isAdmin: boolean;
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('content-type', 'application/json');
  const response = await fetch(path, { ...init, headers });
  const payload = await response.json() as T & { error?: string };
  if (response.status === 401 && !path.includes('/auth/')) window.dispatchEvent(new Event('vpscope-auth-expired'));
  if (!response.ok) throw new Error(payload.error ?? `Yêu cầu thất bại (${response.status})`);
  return payload;
}

export function getCurrentUser(): Promise<{ data: AuthUser | null }> {
  return request('/api/v1/auth/me');
}

export function fetchBilling(): Promise<{ data: BillingSnapshot }> {
  return request('/api/v1/billing');
}

export function createBillingCheckout(input: { planId: Exclude<import('../shared/billing').PlanId, 'free'>; provider: 'momo' }): Promise<{ data: { order: BillingOrderRecord; payUrl: string; reused: boolean } }> {
  return request('/api/v1/billing/checkout', { method: 'POST', body: JSON.stringify(input) });
}

export function fetchBillingOrder(orderId: string): Promise<{ data: Pick<BillingOrderRecord, 'id' | 'planId' | 'status'> }> {
  return request(`/api/v1/billing/orders/${encodeURIComponent(orderId)}`);
}

export function cancelBillingSubscription(): Promise<{ data: import('../shared/contracts').BillingSubscriptionRecord }> {
  return request('/api/v1/billing/subscription/cancel', { method: 'POST', body: '{}' });
}

export interface DeploymentHookList {
  enabled: boolean;
  limit: number;
  used: number;
  items: DeploymentHookRecord[];
}

export function fetchDeploymentHooks(): Promise<{ data: DeploymentHookList }> {
  return request('/api/v1/deploy-hooks');
}

export function createDeploymentHook(input: { name: string; serverId?: string }): Promise<{ data: { hook: DeploymentHookRecord; token: string } }> {
  return request('/api/v1/deploy-hooks', { method: 'POST', body: JSON.stringify(input) });
}

export function deleteDeploymentHook(id: string): Promise<{ data: { deleted: boolean } }> {
  return request(`/api/v1/deploy-hooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface WorkspaceMemberList {
  enabled: boolean;
  limit: number;
  used: number;
  workspaceRole: WorkspaceRole;
  items: WorkspaceMemberRecord[];
}

export function fetchWorkspaceMembers(): Promise<{ data: WorkspaceMemberList }> {
  return request('/api/v1/workspace/members');
}

export function addWorkspaceMember(input: { email: string; role: Exclude<WorkspaceRole, 'owner'> }): Promise<{ data: WorkspaceMemberRecord }> {
  return request('/api/v1/workspace/members', { method: 'POST', body: JSON.stringify(input) });
}

export function updateWorkspaceMemberRole(id: string, role: Exclude<WorkspaceRole, 'owner'>): Promise<{ data: WorkspaceMemberRecord }> {
  return request(`/api/v1/workspace/members/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ role }) });
}

export function removeWorkspaceMember(id: string): Promise<{ data: { deleted: boolean } }> {
  return request(`/api/v1/workspace/members/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function registerAccount(input: { email: string; password: string; registrationToken?: string }): Promise<{ data: AuthUser }> {
  return request('/api/v1/auth/register', { method: 'POST', body: JSON.stringify(input) });
}

export function login(input: { email: string; password: string }): Promise<{ data: AuthUser }> {
  return request('/api/v1/auth/login', { method: 'POST', body: JSON.stringify(input) });
}

export function logout(): Promise<{ data: { loggedOut: boolean } }> {
  return request('/api/v1/auth/logout', { method: 'POST', body: '{}' });
}

export function submitFeedback(input: { kind: FeedbackKind; title: string; description: string; page: string }): Promise<{ data: FeedbackRecord }> {
  return request('/api/v1/feedback', { method: 'POST', body: JSON.stringify(input) });
}

export function fetchFeedbackInbox(): Promise<{ data: FeedbackRecord[] }> {
  return request('/api/v1/admin/feedback');
}

export function setFeedbackStatus(id: string, status: FeedbackStatus): Promise<{ data: FeedbackRecord }> {
  return request(`/api/v1/admin/feedback/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

export async function fetchWorkspace(): Promise<WorkspaceData> {
  const [overview, servers, containers, ports, networks, monitors, incidents, alertChannels, maintenanceWindows, statusReports] = await Promise.all([
    request<OverviewResponse>('/api/v1/overview'),
    request<ApiCollection<ServerRecord>>('/api/v1/servers'),
    request<ApiCollection<ContainerRecord>>('/api/v1/containers'),
    request<ApiCollection<PortRecord>>('/api/v1/ports'),
    request<ApiCollection<NetworkRecord>>('/api/v1/networks'),
    request<ApiCollection<MonitorRecord>>('/api/v1/monitors'),
    request<ApiCollection<IncidentRecord>>('/api/v1/incidents'),
    request<ApiCollection<AlertChannelRecord>>('/api/v1/alert-channels'),
    request<ApiCollection<MaintenanceWindowRecord>>('/api/v1/maintenance-windows'),
    request<ApiCollection<StatusReportRecord>>('/api/v1/status-reports'),
  ]);
  return {
    overview,
    servers: servers.data,
    containers: containers.data,
    ports: ports.data,
    networks: networks.data,
    monitors: monitors.data,
    incidents: incidents.data,
    alertChannels: alertChannels.data,
    maintenanceWindows: maintenanceWindows.data,
    statusReports: statusReports.data,
  };
}

export function createMaintenanceWindow(input: { name: string; serverId?: string; startsAt: string; endsAt: string }): Promise<{ data: MaintenanceWindowRecord }> {
  return request('/api/v1/maintenance-windows', { method: 'POST', body: JSON.stringify(input) });
}

export function endMaintenanceWindow(id: string): Promise<{ data: MaintenanceWindowRecord }> {
  return request(`/api/v1/maintenance-windows/${encodeURIComponent(id)}/end`, { method: 'POST', body: '{}' });
}

export function deleteMaintenanceWindow(id: string): Promise<{ data: { deleted: boolean } }> {
  return request(`/api/v1/maintenance-windows/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function createStatusReport(input: { title: string; serviceName: string; summary: string; fromAt: string; toAt: string; serverId?: string; brandName?: string; logoUrl?: string }): Promise<{ data: StatusReportRecord }> {
  return request('/api/v1/status-reports', { method: 'POST', body: JSON.stringify(input) });
}

export function deleteStatusReport(id: string): Promise<{ data: { deleted: boolean } }> {
  return request(`/api/v1/status-reports/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchPublicStatusReport(token: string): Promise<{ data: PublicStatusReport }> {
  return request(`/api/v1/public/status-reports/${encodeURIComponent(token)}`);
}

export function createServer(input: SshServerInput): Promise<{ data: ServerRecord }> {
  return request<{ data: ServerRecord }>('/api/v1/servers', { method: 'POST', body: JSON.stringify(input) });
}

export function previewSshFingerprint(input: { host: string; port: number }): Promise<{ data: { hostFingerprint: string } }> {
  return request<{ data: { hostFingerprint: string } }>('/api/v1/servers/ssh-preview', {
    method: 'POST', body: JSON.stringify(input),
  });
}

export function checkSshServer(serverId: string): Promise<{ data: { connected: boolean; warning: string | null } }> {
  return request(`/api/v1/servers/${encodeURIComponent(serverId)}/check`, { method: 'POST', body: '{}' });
}

export function deleteServer(serverId: string): Promise<{ data: { deleted: boolean } }> {
  return request(`/api/v1/servers/${encodeURIComponent(serverId)}`, { method: 'DELETE' });
}

export function deleteContainer(serverId: string, containerId: string): Promise<{ data: { deleted: boolean } }> {
  return request(`/api/v1/servers/${encodeURIComponent(serverId)}/containers/${encodeURIComponent(containerId)}`, { method: 'DELETE' });
}

export function deleteNetwork(serverId: string, networkId: string): Promise<{ data: { deleted: boolean } }> {
  return request(`/api/v1/servers/${encodeURIComponent(serverId)}/networks/${encodeURIComponent(networkId)}`, { method: 'DELETE' });
}

export function createMonitor(input: { name: string; target: string; type: string }): Promise<{ data: MonitorRecord }> {
  return request<{ data: MonitorRecord }>('/api/v1/monitors', { method: 'POST', body: JSON.stringify(input) });
}

export function fetchMonitorResults(monitorId: string): Promise<ApiCollection<MonitorResultRecord>> {
  return request(`/api/v1/monitors/${encodeURIComponent(monitorId)}/results`);
}

export function deleteMonitor(monitorId: string): Promise<{ data: { deleted: boolean } }> {
  return request(`/api/v1/monitors/${encodeURIComponent(monitorId)}`, { method: 'DELETE' });
}

export function resolveIncident(id: string): Promise<{ data: IncidentRecord }> {
  return request<{ data: IncidentRecord }>(`/api/v1/incidents/${encodeURIComponent(id)}/resolve`, { method: 'POST' });
}

export function deleteIncident(id: string): Promise<{ data: { deleted: boolean } }> {
  return request(`/api/v1/incidents/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function createAlertChannel(input: AlertChannelInput): Promise<{ data: AlertChannelRecord }> {
  return request<{ data: AlertChannelRecord }>('/api/v1/alert-channels', { method: 'POST', body: JSON.stringify(input) });
}

export function testAlertChannel(input: AlertChannelInput): Promise<{ data: { sent: boolean } }> {
  return request<{ data: { sent: boolean } }>('/api/v1/alert-channels/test', { method: 'POST', body: JSON.stringify(input) });
}

export function deleteAlertChannel(id: string): Promise<{ data: { deleted: boolean } }> {
  return request<{ data: { deleted: boolean } }>(`/api/v1/alert-channels/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
