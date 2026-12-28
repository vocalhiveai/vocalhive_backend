/** Shared Overview module response types and constants (build.md Phase 7). Pure types and constants only. */

export const ACTIVITY_TYPES = [
  'signup',
  'login',
  'generation',
  'gift',
  'livestream_start',
  'bill_payment',
  'withdrawal_request',
  'contest_entry',
  'system',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const ACTIVITY_SEVERITIES = ['info', 'success', 'warning', 'critical'] as const;
export type ActivitySeverity = (typeof ACTIVITY_SEVERITIES)[number];

export interface ActivityItem {
  id: string;
  type: ActivityType;
  severity: ActivitySeverity;
  title: string;
  description: string | null;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ActivityCounters {
  onlineUsers: number;
  eventsPerMinute: number;
}

export type KpiFormat = 'number' | 'currency' | 'coins' | 'percent';

export interface KpiCard {
  key: string;
  label: string;
  value: number;
  format: KpiFormat;
  currency?: string;
  deltaPercent: number | null;
  deltaLabel: string;
  trend: number[];
  href: string;
}

export interface RevenuePoint {
  date: string;
  revenueMinor: number;
  transactions: number;
}

export interface GrowthPoint {
  date: string;
  totalUsers: number;
  signups: number;
  activeUsers: number;
}

export interface PendingAction {
  key: string;
  label: string;
  count: number;
  href: string;
}

export interface DashboardOverview {
  generatedAt: string;
  kpis: KpiCard[];
  revenueSeries: RevenuePoint[];
  growthSeries: GrowthPoint[];
  liveFeed: ActivityItem[];
  pendingActions: PendingAction[];
}

export interface AnalyticsKpi {
  key: string;
  label: string;
  value: number | null;
  format: KpiFormat;
  deltaPercent: number | null;
}

export interface SignupPoint {
  date: string;
  signups: number;
  activeUsers: number;
  previousSignups: number | null;
  previousActiveUsers: number | null;
}

export interface RevenueTrendPoint {
  date: string;
  revenueMinor: number;
  previousRevenueMinor: number | null;
}

export interface RetentionCohort {
  cohort: string;
  size: number;
  d1: number | null;
  d7: number | null;
  d14: number | null;
  d30: number | null;
}

export interface RegionSlice {
  country: string;
  users: number;
}

export interface DeviceSlice {
  device: string;
  events: number;
}

export interface FeatureUsage {
  feature: string;
  label: string;
  events: number;
}

export interface TopCreator {
  id: string;
  displayName: string;
  handle: string;
  creatorType: string;
  status: string;
  followers: number;
  totalEarningsMinor: number;
  currency: string;
}

export interface TopTrack {
  id: string;
  title: string;
  artistName: string | null;
  streamCount: number;
  status: string;
}

export interface AnalyticsOverview {
  generatedAt: string;
  range: { from: string; to: string; days: number; compare: boolean };
  kpis: AnalyticsKpi[];
  signupSeries: SignupPoint[];
  revenueTrend: RevenueTrendPoint[];
  retentionCohorts: RetentionCohort[];
  topRegions: RegionSlice[];
  deviceSplit: DeviceSlice[];
  featureUsage: FeatureUsage[];
  topCreators: TopCreator[];
  topTracks: TopTrack[];
}

export type HealthStatus = 'up' | 'degraded' | 'down';

export interface HealthServiceCard {
  key: string;
  label: string;
  status: HealthStatus;
  latencyMs: number;
  uptime30d: number | null;
  detail: string | null;
}

export interface UptimeDay {
  date: string;
  status: 'up' | 'degraded' | 'down' | 'unknown';
  uptimePercent: number | null;
}

export interface ResponseTimePoint {
  time: string;
  apiMs: number | null;
  databaseMs: number | null;
  redisMs: number | null;
}

export interface IncidentItem {
  id: string;
  title: string;
  description: string | null;
  severity: string;
  status: string;
  startedAt: string;
  resolvedAt: string | null;
}

export interface HealthOverview {
  generatedAt: string;
  status: 'ok' | 'degraded' | 'down';
  services: HealthServiceCard[];
  uptime: UptimeDay[];
  responseTimes: ResponseTimePoint[];
  incidents: IncidentItem[];
}
