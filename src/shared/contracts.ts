export type ServerStatus = 'online' | 'offline' | 'pending';
export type MonitorStatus = 'up' | 'failing' | 'pending';

export interface ServerRecord {
  id: string;
  name: string;
  hostname: string;
  region: string;
  os: string;
  collectorVersion: string;
  status: ServerStatus;
  cpu: number;
  memory: number;
  containers: number;
  lastSeen: string | null;
  sshPort?: number;
  sshUser?: string;
  sshFingerprint?: string;
  connectionError?: string;
  kernelVersion?: string;
  cpuCores?: number;
  memoryTotal?: number;
  memoryUsed?: number;
  diskTotal?: number;
  diskUsed?: number;
}

export interface ContainerRecord {
  id: string;
  serverId: string;
  serverName?: string;
  name: string;
  image: string;
  status: string;
  health: string;
  cpu: number;
  memory: string;
  restarts: number;
  networks: string[];
  uptime: string;
  dockerId?: string;
  networkMode?: string;
  lastObservedAt?: string;
}

export interface PortRecord {
  id: string;
  serverId: string;
  serverName: string;
  hostPort: number;
  containerPort: number;
  protocol: string;
  binding: string;
  bindingScope: 'All interfaces' | 'Loopback only' | 'Specific address' | 'Private address';
  container: string;
  source: string;
}

export interface NetworkRecord {
  id: string;
  serverId: string;
  serverName: string;
  name: string;
  driver: string;
  subnet: string;
  containers: string[];
  internal: boolean;
  networkId?: string;
}

export interface InfrastructureSystemSnapshot {
  hostname: string;
  os: string;
  kernelVersion: string;
  cpuCores: number;
  cpu: number;
  memoryTotal: number;
  memoryUsed: number;
  diskTotal: number;
  diskUsed: number;
}

export interface InfrastructureSnapshot {
  collectorVersion: string;
  capturedAt: string;
  system: InfrastructureSystemSnapshot;
  containers: ContainerRecord[];
  ports: PortRecord[];
  networks: NetworkRecord[];
}

export interface SshServerInput {
  name: string;
  host: string;
  port: number;
  username: string;
  privateKey: string;
  passphrase?: string;
  hostFingerprint: string;
}

export interface MonitorRecord {
  id: string;
  name: string;
  target: string;
  type: string;
  status: MonitorStatus;
  interval: number;
  responseTime: number | null;
  lastChecked: string | null;
  lastError?: string | null;
}

export interface MonitorResultRecord {
  id: string;
  monitorId: string;
  status: Exclude<MonitorStatus, 'pending'>;
  responseTime: number | null;
  errorMessage: string | null;
  checkedAt: string;
}

export interface IncidentRecord {
  id: string;
  type: string;
  severity: string;
  title: string;
  resource: string;
  serverName: string;
  status: 'open' | 'resolved';
  startedAt: string;
  detail: string;
  resolvedAt?: string;
  monitorId?: string;
  serverId?: string;
  groupId?: string;
  groupEventCount?: number;
}

export type MaintenanceWindowStatus = 'scheduled' | 'active' | 'completed';

export interface MaintenanceWindowRecord {
  id: string;
  name: string;
  serverId?: string;
  serverName: string;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  status: MaintenanceWindowStatus;
}

export interface StatusReportTimelineItem {
  startedAt: string;
  title: string;
  status: 'open' | 'resolved';
  severity: string;
}

export interface StatusReportRecord {
  id: string;
  title: string;
  serviceName: string;
  summary: string;
  fromAt: string;
  toAt: string;
  eventCount: number;
  createdAt: string;
  sharePath: string;
  brandName?: string;
  logoUrl?: string;
  pdfEnabled?: boolean;
}

export interface PublicStatusReport extends Omit<StatusReportRecord, 'id' | 'sharePath'> {
  events: StatusReportTimelineItem[];
}

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer';

export interface WorkspaceMemberRecord {
  id: string;
  email: string;
  role: WorkspaceRole;
  status: 'active' | 'pending';
  createdAt: string;
}

export interface DeploymentHookRecord {
  id: string;
  name: string;
  serverId?: string;
  serverName?: string;
  enabled: boolean;
  createdAt: string;
  lastTriggeredAt?: string;
}

export interface BillingSubscriptionRecord {
  planId: 'free' | 'developer' | 'agency' | 'pro';
  status: 'free' | 'pending' | 'active' | 'past_due' | 'cancelled';
  provider?: 'momo' | 'payos';
  providerSubscriptionId?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  lastPaymentAt?: string;
  paymentMethodLabel?: string;
  cancelAtPeriodEnd?: boolean;
  updatedAt: string;
}

export interface BillingOrderRecord {
  id: string;
  planId: 'developer' | 'agency' | 'pro';
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  amount?: number;
  requestId?: string;
  tokenRequestId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BillingUsage {
  servers: number;
  monitors: number;
  alertChannels: number;
  activeMaintenanceWindows: number;
  reportsThisMonth: number;
  seats: number;
  deployHooks: number;
}

export interface BillingSnapshot {
  subscription: BillingSubscriptionRecord;
  plan: import('./billing.js').PlanDefinition;
  plans: import('./billing.js').PlanDefinition[];
  usage: BillingUsage;
  availableProviders: Array<'momo' | 'payos'>;
}

export type FeedbackKind = 'suggestion' | 'bug';
export type FeedbackStatus = 'new' | 'reviewing' | 'planned' | 'completed' | 'closed';

export interface FeedbackRecord {
  id: string;
  kind: FeedbackKind;
  title: string;
  description: string;
  page: string;
  userEmail: string;
  status: FeedbackStatus;
  createdAt: string;
  updatedAt: string;
}

export type AlertChannelInput =
  | { type: 'telegram'; name: string; botToken: string; chatId: string }
  | { type: 'email'; name: string; host: string; port: number; secure: boolean; username?: string; password?: string; from: string; to: string };

export type AlertChannelType = AlertChannelInput['type'];

export interface AlertChannelRecord {
  id: string;
  name: string;
  type: AlertChannelType;
  destination: string;
  enabled: boolean;
  createdAt: string;
}

export type AlertChannelConfiguration = AlertChannelInput;

export type AlertChannelForDelivery = AlertChannelRecord & { configuration: AlertChannelConfiguration };

export interface DemoData {
  servers: ServerRecord[];
  containers: ContainerRecord[];
  ports: PortRecord[];
  networks: NetworkRecord[];
  monitors: MonitorRecord[];
  incidents: IncidentRecord[];
}

export interface ApiCollection<T> {
  data: T[];
}

export interface OverviewResponse {
  totals: {
    servers: number;
    onlineServers: number;
    runningContainers: number;
    containers: number;
    allInterfacePorts: number;
    openIncidents: number;
    failingMonitors: number;
  };
  updatedAt: string;
}
