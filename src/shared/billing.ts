export type PlanId = 'free' | 'developer' | 'agency' | 'pro';

export interface PlanLimits {
  servers: number;
  monitors: number;
  alertChannels: number;
  activeMaintenanceWindows: number | null;
  reportsPerMonth: number | null;
  seats: number;
  retentionDays: number;
  deployHooks: number;
}

export interface PlanFeatures {
  telegramAlerts: boolean;
  maintenanceWindows: boolean;
  ciCdHooks: boolean;
  brandedReports: boolean;
  pdfReports: boolean;
  teamManagement: boolean;
  auditLog: boolean;
  customDomain: boolean;
}

export interface PlanDefinition {
  id: PlanId;
  name: string;
  monthlyPriceVnd: number;
  description: string;
  limits: PlanLimits;
  features: PlanFeatures;
}

export function effectivePlanId(
  subscription: { planId: PlanId; status: string; currentPeriodEnd?: string },
  now = Date.now(),
): PlanId {
  if (subscription.planId === 'free' || subscription.status !== 'active') return 'free';
  if (subscription.currentPeriodEnd && !(Date.parse(subscription.currentPeriodEnd) > now)) return 'free';
  return subscription.planId;
}

export function addBillingMonth(date: Date, anchorDay = date.getUTCDate()): Date {
  const next = new Date(date);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.max(1, Math.min(anchorDay, lastDay)));
  return next;
}

const noFeatures: PlanFeatures = {
  telegramAlerts: false,
  maintenanceWindows: true,
  ciCdHooks: false,
  brandedReports: false,
  pdfReports: false,
  teamManagement: false,
  auditLog: false,
  customDomain: false,
};

export const planCatalog: Record<PlanId, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Free',
    monthlyPriceVnd: 0,
    description: 'Dùng thử VPScope cho một VPS.',
    limits: { servers: 1, monitors: 5, alertChannels: 1, activeMaintenanceWindows: 1, reportsPerMonth: 1, seats: 1, retentionDays: 1, deployHooks: 0 },
    features: noFeatures,
  },
  developer: {
    id: 'developer',
    name: 'Developer',
    monthlyPriceVnd: 99_000,
    description: 'Cho freelancer quản lý một vài VPS.',
    limits: { servers: 3, monitors: 30, alertChannels: 3, activeMaintenanceWindows: 5, reportsPerMonth: 10, seats: 1, retentionDays: 7, deployHooks: 3 },
    features: { ...noFeatures, ciCdHooks: true },
  },
  agency: {
    id: 'agency',
    name: 'Agency',
    monthlyPriceVnd: 399_000,
    description: 'Cho agency quản lý hạ tầng của nhiều khách hàng.',
    limits: { servers: 15, monitors: 200, alertChannels: 15, activeMaintenanceWindows: null, reportsPerMonth: null, seats: 5, retentionDays: 30, deployHooks: 15 },
    features: { ...noFeatures, telegramAlerts: true, ciCdHooks: true, brandedReports: true, pdfReports: true, teamManagement: true },
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    monthlyPriceVnd: 999_000,
    description: 'Hạn mức cao cho đội ngũ vận hành nhiều VPS.',
    limits: { servers: 50, monitors: 1_000, alertChannels: 50, activeMaintenanceWindows: null, reportsPerMonth: null, seats: 20, retentionDays: 90, deployHooks: 50 },
    features: { ...noFeatures, telegramAlerts: true, ciCdHooks: true, brandedReports: true, pdfReports: true, teamManagement: true },
  },
};

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && Object.hasOwn(planCatalog, value);
}

export function formatPlanPrice(price: number): string {
  return price === 0 ? 'Miễn phí' : `${new Intl.NumberFormat('vi-VN').format(price)}đ/tháng`;
}
