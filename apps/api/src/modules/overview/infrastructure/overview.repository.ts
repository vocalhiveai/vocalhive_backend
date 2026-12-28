import { Injectable } from '@nestjs/common';
import {
  activityEvents,
  incidents,
  sql,
  systemChecks,
  type Database,
} from '@vocalhive/db';
import type {
  ActivityCounters,
  ActivityItem,
  ActivitySeverity,
  ActivityType,
  AnalyticsKpi,
  AnalyticsOverview,
  DashboardOverview,
  DeviceSlice,
  FeatureUsage,
  GrowthPoint,
  KpiCard,
  RegionSlice,
  RetentionCohort,
  RevenuePoint,
  RevenueTrendPoint,
  SignupPoint,
  TopCreator,
  TopTrack,
} from '@vocalhive/contracts';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';

const DAY_MS = 86_400_000;

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function daySeries(start: Date, count: number): string[] {
  const days: string[] = [];
  for (let index = 0; index < count; index += 1) days.push(dateKey(addDays(start, index)));
  return days;
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function dayMap<T extends { day: string }>(rows: T[], value: (row: T) => unknown): Map<string, number> {
  return new Map(rows.map((row) => [row.day, toNumber(value(row))]));
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? new Date(0).toISOString() : parsed.toISOString();
}

function percentDelta(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return round1(((current - previous) / previous) * 100);
}

function percentOrNull(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return round1((numerator / denominator) * 100);
}

const FEATURE_LABELS: Record<string, string> = {
  studio_generations: 'Vocal Studio generations',
  music_videos: 'Music videos',
  gifts: 'Gifts sent',
  livestreams: 'Livestreams started',
  bill_payments: 'Bill payments',
  contest_entries: 'Contest entries',
  mixhive_bookings: 'Mixhive bookings',
  distribution_releases: 'Distribution releases',
};

interface DashboardCountsRow {
  [key: string]: unknown;
  total_users: number;
  signups_curr: number;
  signups_prev: number;
  revenue_curr: string;
  revenue_prev: string;
  tx_curr: number;
  tx_prev: number;
  creators_total: number;
  creators_curr: number;
  creators_prev: number;
  live_now: number;
  coin_balance: string;
  coin_flow_curr: string;
  coin_flow_prev: string;
  generations_total: number;
  generations_curr: number;
  generations_prev: number;
  pending_withdrawals: number;
}

interface PendingCountsRow {
  [key: string]: unknown;
  creator_approvals: number;
  withdrawal_approvals: number;
  disputes: number;
  moderation_queue: number;
  support_tickets: number;
}

interface ActivityRow {
  [key: string]: unknown;
  id: string;
  type: string;
  severity: string;
  title: string;
  description: string | null;
  entity_type: string | null;
  entity_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: unknown;
}

function mapActivity(row: ActivityRow): ActivityItem {
  return {
    id: row.id,
    type: row.type as ActivityType,
    severity: row.severity as ActivitySeverity,
    title: row.title,
    description: row.description,
    entityType: row.entity_type,
    entityId: row.entity_id,
    metadata: row.metadata,
    createdAt: iso(row.created_at),
  };
}

interface PeriodKpiRow {
  [key: string]: unknown;
  dau: number;
  wau: number;
  mau: number;
  signups: number;
  activated: number;
  eligible7: number;
  retained7: number;
  eligible30: number;
  retained30: number;
}

interface PeriodKpiValues {
  dau: number;
  wau: number;
  mau: number;
  signups: number;
  activationRate: number | null;
  retentionD7: number | null;
  retentionD30: number | null;
}

export interface HealthExtras {
  gatewaysActive: number;
  aiProvidersActive: number;
  uptimeByService: Map<string, number>;
  uptimeDays: Map<string, { uptimePercent: number; checks: number }>;
  responseTimes: Array<{ time: string; apiMs: number | null; databaseMs: number | null; redisMs: number | null }>;
  incidents: Array<{
    id: string;
    title: string;
    description: string | null;
    severity: string;
    status: string;
    startedAt: string;
    resolvedAt: string | null;
  }>;
}

export interface SystemCheckInsert {
  service: string;
  status: string;
  latencyMs: number;
  details: Record<string, unknown>;
  checkedAt: Date;
}

export interface ActivityListParams {
  page: number;
  pageSize: number;
  type?: string;
  severity?: string;
  search?: string;
}

@Injectable()
export class OverviewRepository {
  constructor(private readonly database: DatabaseService) {}

  private get db(): Database {
    return this.database.db;
  }

  async dashboard(): Promise<DashboardOverview> {
    const now = new Date();
    const endExclusive = addDays(startOfUtcDay(now), 1);
    const currStart = addDays(endExclusive, -30);
    const prevStart = addDays(currStart, -30);
    const endStr = dateKey(endExclusive);
    const currStartStr = dateKey(currStart);
    const prevStartStr = dateKey(prevStart);
    const trendStart = addDays(endExclusive, -14);
    const seriesStart = addDays(endExclusive, -30);

    const countsRows = await this.db.execute<DashboardCountsRow>(sql`
      SELECT
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL) AS total_users,
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND created_at >= ${currStart.toISOString()} AND created_at < ${endExclusive.toISOString()}) AS signups_curr,
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND created_at >= ${prevStart.toISOString()} AND created_at < ${currStart.toISOString()}) AS signups_prev,
        (SELECT COALESCE(SUM(net_minor), 0)::text FROM revenue_daily WHERE date >= ${currStartStr} AND date < ${endStr}) AS revenue_curr,
        (SELECT COALESCE(SUM(net_minor), 0)::text FROM revenue_daily WHERE date >= ${prevStartStr} AND date < ${currStartStr}) AS revenue_prev,
        (SELECT count(*)::int FROM wallet_transactions WHERE status = 'completed' AND created_at >= ${currStart.toISOString()} AND created_at < ${endExclusive.toISOString()}) AS tx_curr,
        (SELECT count(*)::int FROM wallet_transactions WHERE status = 'completed' AND created_at >= ${prevStart.toISOString()} AND created_at < ${currStart.toISOString()}) AS tx_prev,
        (SELECT count(*)::int FROM creators WHERE deleted_at IS NULL AND status IN ('verified', 'active')) AS creators_total,
        (SELECT count(*)::int FROM creators WHERE deleted_at IS NULL AND status IN ('verified', 'active') AND created_at >= ${currStart.toISOString()} AND created_at < ${endExclusive.toISOString()}) AS creators_curr,
        (SELECT count(*)::int FROM creators WHERE deleted_at IS NULL AND status IN ('verified', 'active') AND created_at >= ${prevStart.toISOString()} AND created_at < ${currStart.toISOString()}) AS creators_prev,
        (SELECT count(*)::int FROM livestreams WHERE status = 'live') AS live_now,
        (SELECT COALESCE(SUM(balance_minor), 0)::text FROM wallets WHERE kind = 'coin') AS coin_balance,
        (SELECT COALESCE(SUM(CASE WHEN wt.type = 'debit' THEN -wt.amount_minor ELSE wt.amount_minor END), 0)::text
           FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id
          WHERE w.kind = 'coin' AND wt.status = 'completed' AND wt.created_at >= ${currStart.toISOString()} AND wt.created_at < ${endExclusive.toISOString()}) AS coin_flow_curr,
        (SELECT COALESCE(SUM(CASE WHEN wt.type = 'debit' THEN -wt.amount_minor ELSE wt.amount_minor END), 0)::text
           FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id
          WHERE w.kind = 'coin' AND wt.status = 'completed' AND wt.created_at >= ${prevStart.toISOString()} AND wt.created_at < ${currStart.toISOString()}) AS coin_flow_prev,
        (SELECT count(*)::int FROM vocal_studio_generations) AS generations_total,
        (SELECT count(*)::int FROM vocal_studio_generations WHERE created_at >= ${currStart.toISOString()} AND created_at < ${endExclusive.toISOString()}) AS generations_curr,
        (SELECT count(*)::int FROM vocal_studio_generations WHERE created_at >= ${prevStart.toISOString()} AND created_at < ${currStart.toISOString()}) AS generations_prev,
        (SELECT count(*)::int FROM withdrawals WHERE status IN ('pending_review', 'approved', 'processing', 'failed')) AS pending_withdrawals
    `);
    const counts = countsRows[0];
    if (!counts) throw new Error('Dashboard counts query returned no row');

    const [
      pendingRows,
      creatorTrendRows,
      livestreamTrendRows,
      coinNetRows,
      generationTrendRows,
      withdrawalTrendRows,
      revenueSeriesRows,
      revenueSeriesTxRows,
      growthSignupRows,
      growthActiveRows,
      feedRows,
    ] = await Promise.all([
      this.db.execute<PendingCountsRow>(sql`
        SELECT
          (SELECT count(*)::int FROM creators WHERE deleted_at IS NULL AND status = 'pending') AS creator_approvals,
          (SELECT count(*)::int FROM withdrawals WHERE status = 'pending_review') AS withdrawal_approvals,
          (SELECT count(*)::int FROM disputes WHERE status IN ('open', 'under_review', 'escalated')) AS disputes,
          (SELECT count(*)::int FROM moderation_cases WHERE status IN ('open', 'under_review', 'appealed')) AS moderation_queue,
          (SELECT count(*)::int FROM support_tickets WHERE status IN ('open', 'pending')) AS support_tickets
      `),
      this.db.execute<{ day: string; count: number }>(sql`
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
          FROM creators WHERE deleted_at IS NULL AND status IN ('verified', 'active') AND created_at >= ${trendStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
         GROUP BY 1
      `),
      this.db.execute<{ day: string; count: number }>(sql`
        SELECT to_char(started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
          FROM livestreams WHERE started_at >= ${trendStart.toISOString()} AND started_at < ${endExclusive.toISOString()}
         GROUP BY 1
      `),
      this.db.execute<{ day: string; value: string }>(sql`
        SELECT to_char(wt.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
               COALESCE(SUM(CASE WHEN wt.type = 'debit' THEN -wt.amount_minor ELSE wt.amount_minor END), 0)::text AS value
          FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id
         WHERE w.kind = 'coin' AND wt.status = 'completed' AND wt.created_at >= ${trendStart.toISOString()} AND wt.created_at < ${endExclusive.toISOString()}
         GROUP BY 1
      `),
      this.db.execute<{ day: string; count: number }>(sql`
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
          FROM vocal_studio_generations WHERE created_at >= ${trendStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
         GROUP BY 1
      `),
      this.db.execute<{ day: string; count: number }>(sql`
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
          FROM withdrawals WHERE created_at >= ${trendStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
         GROUP BY 1
      `),
      this.db.execute<{ day: string; value: string }>(sql`
        SELECT date::text AS day, COALESCE(SUM(net_minor), 0)::text AS value
          FROM revenue_daily WHERE date >= ${dateKey(seriesStart)} AND date < ${endStr} GROUP BY date
      `),
      this.db.execute<{ day: string; count: number }>(sql`
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
          FROM wallet_transactions WHERE status = 'completed' AND created_at >= ${seriesStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
         GROUP BY 1
      `),
      this.db.execute<{ day: string; count: number }>(sql`
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
          FROM users WHERE deleted_at IS NULL AND created_at >= ${seriesStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
         GROUP BY 1
      `),
      this.db.execute<{ day: string; count: number }>(sql`
        SELECT to_char(last_active_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
          FROM users WHERE deleted_at IS NULL AND last_active_at >= ${seriesStart.toISOString()} AND last_active_at < ${endExclusive.toISOString()}
         GROUP BY 1
      `),
      this.db.execute<ActivityRow>(sql`
        SELECT id, type, severity, title, description, entity_type, entity_id, metadata, created_at
          FROM activity_events ORDER BY created_at DESC, id DESC LIMIT 10
      `),
    ]);

    const trendDays = daySeries(trendStart, 14);
    const signupByDay = dayMap(growthSignupRows, (row) => row.count);
    const revenueByDay = dayMap(revenueSeriesRows, (row) => row.value);
    const txByDay = dayMap(revenueSeriesTxRows, (row) => row.count);
    const creatorByDay = dayMap(creatorTrendRows, (row) => row.count);
    const livestreamByDay = dayMap(livestreamTrendRows, (row) => row.count);
    const coinNetByDay = dayMap(coinNetRows, (row) => row.value);
    const generationByDay = dayMap(generationTrendRows, (row) => row.count);
    const withdrawalByDay = dayMap(withdrawalTrendRows, (row) => row.count);

    const totalUsers = toNumber(counts.total_users);
    const signupsInTrend = trendDays.reduce((sum, day) => sum + (signupByDay.get(day) ?? 0), 0);
    let userRunning = Math.max(0, totalUsers - signupsInTrend);
    const userTrend = trendDays.map((day) => {
      userRunning += signupByDay.get(day) ?? 0;
      return userRunning;
    });

    const creatorsTotal = toNumber(counts.creators_total);
    const creatorsInTrend = trendDays.reduce((sum, day) => sum + (creatorByDay.get(day) ?? 0), 0);
    let creatorRunning = Math.max(0, creatorsTotal - creatorsInTrend);
    const creatorTrend = trendDays.map((day) => {
      creatorRunning += creatorByDay.get(day) ?? 0;
      return creatorRunning;
    });

    const coinBalance = toNumber(counts.coin_balance);
    const coinTrend = Array.from({ length: trendDays.length }, () => 0);
    if (coinTrend.length > 0) coinTrend[coinTrend.length - 1] = coinBalance;
    for (let index = coinTrend.length - 2; index >= 0; index -= 1) {
      const nextDay = trendDays[index + 1];
      if (nextDay) coinTrend[index] = Math.max(0, (coinTrend[index + 1] ?? 0) - (coinNetByDay.get(nextDay) ?? 0));
    }

    const revenueCurr = toNumber(counts.revenue_curr);
    const revenuePrev = toNumber(counts.revenue_prev);
    const txCurr = toNumber(counts.tx_curr);
    const txPrev = toNumber(counts.tx_prev);
    const creatorsCurr = toNumber(counts.creators_curr);
    const creatorsPrev = toNumber(counts.creators_prev);
    const generationsCurr = toNumber(counts.generations_curr);
    const generationsPrev = toNumber(counts.generations_prev);

    const kpis: KpiCard[] = [
      {
        key: 'total_users',
        label: 'Total Users',
        value: totalUsers,
        format: 'number',
        deltaPercent: percentDelta(toNumber(counts.signups_curr), toNumber(counts.signups_prev)),
        deltaLabel: 'New signups vs previous 30 days',
        trend: userTrend,
        href: '/people/users',
      },
      {
        key: 'platform_revenue',
        label: 'Platform Revenue',
        value: revenueCurr,
        format: 'currency',
        currency: 'NGN',
        deltaPercent: percentDelta(revenueCurr, revenuePrev),
        deltaLabel: 'vs previous 30 days',
        trend: trendDays.map((day) => revenueByDay.get(day) ?? 0),
        href: '/finance/revenue/wallets',
      },
      {
        key: 'financial_transactions',
        label: 'Financial Transactions',
        value: txCurr,
        format: 'number',
        deltaPercent: percentDelta(txCurr, txPrev),
        deltaLabel: 'vs previous 30 days',
        trend: trendDays.map((day) => txByDay.get(day) ?? 0),
        href: '/finance/transactions',
      },
      {
        key: 'active_creators',
        label: 'Active Creators',
        value: creatorsTotal,
        format: 'number',
        deltaPercent: percentDelta(creatorsCurr, creatorsPrev),
        deltaLabel: 'New active creators vs previous 30 days',
        trend: creatorTrend,
        href: '/people/creators',
      },
      {
        key: 'livestreams_live',
        label: 'Livestreams Live Now',
        value: toNumber(counts.live_now),
        format: 'number',
        deltaPercent: null,
        deltaLabel: 'Streaming right now',
        trend: trendDays.map((day) => livestreamByDay.get(day) ?? 0),
        href: '/engagement/livestreams',
      },
      {
        key: 'coin_wallet_balance',
        label: 'Coin Wallet Balance',
        value: coinBalance,
        format: 'coins',
        deltaPercent: percentDelta(toNumber(counts.coin_flow_curr), toNumber(counts.coin_flow_prev)),
        deltaLabel: 'Net coin flow vs previous 30 days',
        trend: coinTrend,
        href: '/finance/wallets/coin',
      },
      {
        key: 'studio_generations',
        label: 'Vocal Studio Generations',
        value: toNumber(counts.generations_total),
        format: 'number',
        deltaPercent: percentDelta(generationsCurr, generationsPrev),
        deltaLabel: 'vs previous 30 days',
        trend: trendDays.map((day) => generationByDay.get(day) ?? 0),
        href: '/content/vocal-studio',
      },
      {
        key: 'pending_withdrawals',
        label: 'Pending Withdrawals',
        value: toNumber(counts.pending_withdrawals),
        format: 'number',
        deltaPercent: null,
        deltaLabel: 'Need review or payment',
        trend: trendDays.map((day) => withdrawalByDay.get(day) ?? 0),
        href: '/finance/withdrawals',
      },
    ];

    const seriesDays = daySeries(seriesStart, 30);
    const revenueSeries: RevenuePoint[] = seriesDays.map((day) => ({
      date: day,
      revenueMinor: revenueByDay.get(day) ?? 0,
      transactions: txByDay.get(day) ?? 0,
    }));

    const growthActiveByDay = dayMap(growthActiveRows, (row) => row.count);
    const signupsIn30 = seriesDays.reduce((sum, day) => sum + (signupByDay.get(day) ?? 0), 0);
    let growthRunning = Math.max(0, totalUsers - signupsIn30);
    const growthSeries: GrowthPoint[] = seriesDays.map((day) => {
      growthRunning += signupByDay.get(day) ?? 0;
      return {
        date: day,
        totalUsers: growthRunning,
        signups: signupByDay.get(day) ?? 0,
        activeUsers: growthActiveByDay.get(day) ?? 0,
      };
    });

    const pending = pendingRows[0];
    const pendingActions = [
      { key: 'creator_approvals', label: 'Creator approvals', count: toNumber(pending?.creator_approvals), href: '/people/creators' },
      { key: 'withdrawal_approvals', label: 'Withdrawal approvals', count: toNumber(pending?.withdrawal_approvals), href: '/finance/withdrawals' },
      { key: 'disputes', label: 'Open disputes', count: toNumber(pending?.disputes), href: '/operations/disputes' },
      { key: 'moderation_queue', label: 'Moderation queue', count: toNumber(pending?.moderation_queue), href: '/content/moderation' },
      { key: 'support_tickets', label: 'Open support tickets', count: toNumber(pending?.support_tickets), href: '/operations/support/tickets' },
    ];

    return {
      generatedAt: new Date().toISOString(),
      kpis,
      revenueSeries,
      growthSeries,
      liveFeed: feedRows.map(mapActivity),
      pendingActions,
    };
  }

  private async fetchPeriodKpis(start: Date, endExclusive: Date): Promise<PeriodKpiValues> {
    const rows = await this.db.execute<PeriodKpiRow>(sql`
      SELECT
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND last_active_at >= ${addDays(endExclusive, -1).toISOString()} AND last_active_at < ${endExclusive.toISOString()}) AS dau,
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND last_active_at >= ${addDays(endExclusive, -7).toISOString()} AND last_active_at < ${endExclusive.toISOString()}) AS wau,
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND last_active_at >= ${addDays(endExclusive, -30).toISOString()} AND last_active_at < ${endExclusive.toISOString()}) AS mau,
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND created_at >= ${start.toISOString()} AND created_at < ${endExclusive.toISOString()}) AS signups,
        (SELECT count(*)::int FROM users u
          WHERE u.deleted_at IS NULL AND u.created_at >= ${start.toISOString()} AND u.created_at < ${endExclusive.toISOString()}
            AND (u.kyc_tier >= 1
              OR EXISTS (SELECT 1 FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id WHERE w.user_id = u.id)
              OR EXISTS (SELECT 1 FROM creators c WHERE c.user_id = u.id AND c.deleted_at IS NULL))) AS activated,
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND created_at >= ${start.toISOString()} AND created_at <= ${addDays(endExclusive, -7).toISOString()}) AS eligible7,
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND created_at >= ${start.toISOString()} AND created_at <= ${addDays(endExclusive, -7).toISOString()}
            AND last_active_at >= created_at + interval '7 days') AS retained7,
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND created_at >= ${start.toISOString()} AND created_at <= ${addDays(endExclusive, -30).toISOString()}) AS eligible30,
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND created_at >= ${start.toISOString()} AND created_at <= ${addDays(endExclusive, -30).toISOString()}
            AND last_active_at >= created_at + interval '30 days') AS retained30
    `);
    const row = rows[0];
    return {
      dau: toNumber(row?.dau),
      wau: toNumber(row?.wau),
      mau: toNumber(row?.mau),
      signups: toNumber(row?.signups),
      activationRate: percentOrNull(toNumber(row?.activated), toNumber(row?.signups)),
      retentionD7: percentOrNull(toNumber(row?.retained7), toNumber(row?.eligible7)),
      retentionD30: percentOrNull(toNumber(row?.retained30), toNumber(row?.eligible30)),
    };
  }

  async analytics(from: Date, to: Date, compare: boolean): Promise<AnalyticsOverview> {
    const fromStart = startOfUtcDay(from);
    const toStart = startOfUtcDay(to);
    const endExclusive = addDays(toStart, 1);
    const days = Math.max(1, Math.round((endExclusive.getTime() - fromStart.getTime()) / DAY_MS));
    const prevStart = addDays(fromStart, -days);
    const prevEndExclusive = fromStart;

    const [current, previous, signupRows, activeRows, prevSignupRows, prevActiveRows, revenueRows, prevRevenueRows, cohortUsers, regionRows, deviceRows, featureRows, creatorRows, trackRows] =
      await Promise.all([
        this.fetchPeriodKpis(fromStart, endExclusive),
        compare ? this.fetchPeriodKpis(prevStart, prevEndExclusive) : Promise.resolve(null),
        this.db.execute<{ day: string; count: number }>(sql`
          SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
            FROM users WHERE deleted_at IS NULL AND created_at >= ${fromStart.toISOString()} AND created_at < ${endExclusive.toISOString()} GROUP BY 1
        `),
        this.db.execute<{ day: string; count: number }>(sql`
          SELECT to_char(last_active_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
            FROM users WHERE deleted_at IS NULL AND last_active_at >= ${fromStart.toISOString()} AND last_active_at < ${endExclusive.toISOString()} GROUP BY 1
        `),
        compare
          ? this.db.execute<{ day: string; count: number }>(sql`
              SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
                FROM users WHERE deleted_at IS NULL AND created_at >= ${prevStart.toISOString()} AND created_at < ${prevEndExclusive.toISOString()} GROUP BY 1
            `)
          : Promise.resolve([]),
        compare
          ? this.db.execute<{ day: string; count: number }>(sql`
              SELECT to_char(last_active_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
                FROM users WHERE deleted_at IS NULL AND last_active_at >= ${prevStart.toISOString()} AND last_active_at < ${prevEndExclusive.toISOString()} GROUP BY 1
            `)
          : Promise.resolve([]),
        this.db.execute<{ day: string; value: string }>(sql`
          SELECT date::text AS day, COALESCE(SUM(net_minor), 0)::text AS value
            FROM revenue_daily WHERE date >= ${dateKey(fromStart)} AND date < ${dateKey(endExclusive)} GROUP BY date
        `),
        compare
          ? this.db.execute<{ day: string; value: string }>(sql`
              SELECT date::text AS day, COALESCE(SUM(net_minor), 0)::text AS value
                FROM revenue_daily WHERE date >= ${dateKey(prevStart)} AND date < ${dateKey(prevEndExclusive)} GROUP BY date
            `)
          : Promise.resolve([]),
        this.db.execute<{ created_at: unknown; last_active_at: unknown }>(sql`
          SELECT created_at, last_active_at FROM users
           WHERE deleted_at IS NULL AND created_at >= ${addDays(endExclusive, -42).toISOString()} AND created_at < ${endExclusive.toISOString()}
        `),
        this.db.execute<{ country: string; users: number }>(sql`
          SELECT COALESCE(NULLIF(up.country, ''), 'Unknown') AS country, count(*)::int AS users
            FROM users u LEFT JOIN user_profiles up ON up.user_id = u.id
           WHERE u.deleted_at IS NULL GROUP BY 1 ORDER BY users DESC, country ASC LIMIT 8
        `),
        this.db.execute<{ device: string; events: number }>(sql`
          SELECT COALESCE(NULLIF(metadata->>'device', ''), 'unknown') AS device, count(*)::int AS events
            FROM activity_events WHERE created_at >= ${fromStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
           GROUP BY 1 ORDER BY events DESC LIMIT 8
        `),
        this.db.execute<{ feature: string; events: number }>(sql`
          SELECT feature, events FROM (
            SELECT 'studio_generations' AS feature, count(*)::int AS events FROM vocal_studio_generations WHERE created_at >= ${fromStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
            UNION ALL SELECT 'music_videos', count(*)::int FROM music_videos WHERE created_at >= ${fromStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
            UNION ALL SELECT 'gifts', count(*)::int FROM gift_transactions WHERE created_at >= ${fromStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
            UNION ALL SELECT 'livestreams', count(*)::int FROM livestreams WHERE started_at >= ${fromStart.toISOString()} AND started_at < ${endExclusive.toISOString()}
            UNION ALL SELECT 'bill_payments', count(*)::int FROM bill_payments WHERE created_at >= ${fromStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
            UNION ALL SELECT 'contest_entries', count(*)::int FROM contest_registrations WHERE created_at >= ${fromStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
            UNION ALL SELECT 'mixhive_bookings', count(*)::int FROM bookings WHERE created_at >= ${fromStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
            UNION ALL SELECT 'distribution_releases', count(*)::int FROM releases WHERE created_at >= ${fromStart.toISOString()} AND created_at < ${endExclusive.toISOString()}
          ) usage ORDER BY events DESC, feature ASC
        `),
        this.db.execute<{
          id: string;
          full_name: string;
          handle: string;
          creator_type: string;
          status: string;
          followers_count: number;
          total_earnings_minor: string;
          currency: string;
        }>(sql`
          SELECT c.id, u.full_name, u.handle, c.creator_type, c.status, c.followers_count, c.total_earnings_minor::text, c.currency
            FROM creators c JOIN users u ON u.id = c.user_id
           WHERE c.deleted_at IS NULL
           ORDER BY c.total_earnings_minor DESC, c.followers_count DESC LIMIT 5
        `),
        this.db.execute<{ id: string; title: string; artist_name: string | null; stream_count: string; status: string }>(sql`
          SELECT id, title, artist_name, stream_count::text, status FROM tracks
           WHERE deleted_at IS NULL ORDER BY stream_count DESC, created_at DESC LIMIT 5
        `),
      ]);

    const kpiDefs: Array<{ key: string; label: string; format: AnalyticsKpi['format']; pick: (value: PeriodKpiValues) => number | null }> = [
      { key: 'dau', label: 'Daily Active Users', format: 'number', pick: (value) => value.dau },
      { key: 'wau', label: 'Weekly Active Users', format: 'number', pick: (value) => value.wau },
      { key: 'mau', label: 'Monthly Active Users', format: 'number', pick: (value) => value.mau },
      { key: 'new_signups', label: 'New Signups', format: 'number', pick: (value) => value.signups },
      { key: 'activation_rate', label: 'Activation Rate', format: 'percent', pick: (value) => value.activationRate },
      { key: 'retention_d7', label: 'Retention D7', format: 'percent', pick: (value) => value.retentionD7 },
      { key: 'retention_d30', label: 'Retention D30', format: 'percent', pick: (value) => value.retentionD30 },
    ];
    const kpis: AnalyticsKpi[] = kpiDefs.map((definition) => {
      const value = definition.pick(current);
      const previousValue = previous ? definition.pick(previous) : null;
      return {
        key: definition.key,
        label: definition.label,
        value,
        format: definition.format,
        deltaPercent:
          compare && value !== null && previousValue !== null ? percentDelta(value, previousValue) : null,
      };
    });

    const rangeDays = daySeries(fromStart, days);
    const currentSignups = new Map(signupRows.map((row) => [row.day, toNumber(row.count)]));
    const currentActive = new Map(activeRows.map((row) => [row.day, toNumber(row.count)]));
    const previousSignups = new Map(prevSignupRows.map((row) => [row.day, toNumber(row.count)]));
    const previousActive = new Map(prevActiveRows.map((row) => [row.day, toNumber(row.count)]));
    const previousDays = daySeries(prevStart, days);
    const signupSeries: SignupPoint[] = rangeDays.map((day, index) => {
      const prevDay = previousDays[index];
      return {
        date: day,
        signups: currentSignups.get(day) ?? 0,
        activeUsers: currentActive.get(day) ?? 0,
        previousSignups: compare && prevDay ? (previousSignups.get(prevDay) ?? 0) : null,
        previousActiveUsers: compare && prevDay ? (previousActive.get(prevDay) ?? 0) : null,
      };
    });

    const currentRevenue = new Map(revenueRows.map((row) => [row.day, toNumber(row.value)]));
    const previousRevenue = new Map(prevRevenueRows.map((row) => [row.day, toNumber(row.value)]));
    const revenueTrend: RevenueTrendPoint[] = rangeDays.map((day, index) => {
      const prevDay = previousDays[index];
      return {
        date: day,
        revenueMinor: currentRevenue.get(day) ?? 0,
        previousRevenueMinor: compare && prevDay ? (previousRevenue.get(prevDay) ?? 0) : null,
      };
    });

    // Retention cohorts: six 7-day buckets ending on the range end date, newest first.
    const bucketUsers: Array<Array<{ createdAt: number; lastActiveAt: number | null }>> = Array.from({ length: 6 }, () => []);
    const bucketStarts: Date[] = [];
    for (let bucket = 0; bucket < 6; bucket += 1) {
      const bucketEndExclusive = addDays(endExclusive, -bucket * 7);
      const bucketStart = addDays(bucketEndExclusive, -7);
      bucketStarts.push(bucketStart);
      for (const user of cohortUsers) {
        const createdAt = new Date(iso(user.created_at)).getTime();
        if (createdAt >= bucketStart.getTime() && createdAt < bucketEndExclusive.getTime()) {
          bucketUsers[bucket]?.push({
            createdAt,
            lastActiveAt: user.last_active_at ? new Date(iso(user.last_active_at)).getTime() : null,
          });
        }
      }
    }
    const retentionRate = (bucketIndex: number, daysAfter: number): number | null => {
      const users = bucketUsers[bucketIndex] ?? [];
      let eligible = 0;
      let retained = 0;
      for (const user of users) {
        if (user.createdAt + daysAfter * DAY_MS > endExclusive.getTime()) continue;
        eligible += 1;
        if (user.lastActiveAt !== null && user.lastActiveAt >= user.createdAt + daysAfter * DAY_MS) retained += 1;
      }
      return percentOrNull(retained, eligible);
    };
    const retentionCohorts: RetentionCohort[] = bucketStarts.map((start, index) => ({
      cohort: dateKey(start),
      size: bucketUsers[index]?.length ?? 0,
      d1: retentionRate(index, 1),
      d7: retentionRate(index, 7),
      d14: retentionRate(index, 14),
      d30: retentionRate(index, 30),
    }));

    const topRegions: RegionSlice[] = regionRows.map((row) => ({
      country: row.country,
      users: toNumber(row.users),
    }));
    const deviceSplit: DeviceSlice[] = deviceRows.map((row) => ({
      device: row.device,
      events: toNumber(row.events),
    }));

    const featureUsage: FeatureUsage[] = featureRows.map((row) => ({
      feature: row.feature,
      label: FEATURE_LABELS[row.feature] ?? row.feature.replace(/_/g, ' '),
      events: toNumber(row.events),
    }));

    const topCreators: TopCreator[] = creatorRows.map((row) => ({
      id: row.id,
      displayName: row.full_name,
      handle: row.handle,
      creatorType: row.creator_type,
      status: row.status,
      followers: toNumber(row.followers_count),
      totalEarningsMinor: toNumber(row.total_earnings_minor),
      currency: row.currency,
    }));
    const topTracks: TopTrack[] = trackRows.map((row) => ({
      id: row.id,
      title: row.title,
      artistName: row.artist_name,
      streamCount: toNumber(row.stream_count),
      status: row.status,
    }));

    return {
      generatedAt: new Date().toISOString(),
      range: { from: dateKey(fromStart), to: dateKey(toStart), days, compare },
      kpis,
      signupSeries,
      revenueTrend,
      retentionCohorts,
      topRegions,
      deviceSplit,
      featureUsage,
      topCreators,
      topTracks,
    };
  }

  async listActivity(params: ActivityListParams): Promise<{ items: ActivityItem[]; total: number }> {
    const filters = [];
    if (params.type) filters.push(sql`type = ${params.type}`);
    if (params.severity) filters.push(sql`severity = ${params.severity}`);
    if (params.search) {
      const pattern = `%${params.search.replace(/[\\%_]/g, '\\$&')}%`;
      filters.push(sql`(title ILIKE ${pattern} OR COALESCE(description, '') ILIKE ${pattern})`);
    }
    const where = filters.length > 0 ? sql`WHERE ${sql.join(filters, sql` AND `)}` : sql``;
    const offset = (params.page - 1) * params.pageSize;

    const [rows, totalRows] = await Promise.all([
      this.db.execute<ActivityRow>(sql`
        SELECT id, type, severity, title, description, entity_type, entity_id, metadata, created_at
          FROM activity_events ${where}
         ORDER BY created_at DESC, id DESC
         LIMIT ${params.pageSize} OFFSET ${offset}
      `),
      this.db.execute<{ total: number }>(sql`SELECT count(*)::int AS total FROM activity_events ${where}`),
    ]);
    return { items: rows.map(mapActivity), total: toNumber(totalRows[0]?.total) };
  }

  async activityCounters(): Promise<ActivityCounters> {
    const rows = await this.db.execute<{ online_users: number; events_per_minute: number }>(sql`
      SELECT
        (SELECT count(*)::int FROM users WHERE deleted_at IS NULL AND last_active_at >= now() - interval '15 minutes') AS online_users,
        (SELECT count(*)::int FROM activity_events WHERE created_at >= now() - interval '1 minute') AS events_per_minute
    `);
    return {
      onlineUsers: toNumber(rows[0]?.online_users),
      eventsPerMinute: toNumber(rows[0]?.events_per_minute),
    };
  }

  async insertActivity(input: {
    type: string;
    severity: string;
    title: string;
    description?: string | null;
    entityType?: string | null;
    entityId?: string | null;
    metadata?: Record<string, unknown> | null;
  }): Promise<ActivityItem> {
    const rows = await this.db
      .insert(activityEvents)
      .values({
        type: input.type,
        severity: input.severity,
        title: input.title,
        description: input.description ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        metadata: input.metadata ?? null,
      })
      .returning({
        id: activityEvents.id,
        type: activityEvents.type,
        severity: activityEvents.severity,
        title: activityEvents.title,
        description: activityEvents.description,
        entityType: activityEvents.entityType,
        entityId: activityEvents.entityId,
        metadata: activityEvents.metadata,
        createdAt: activityEvents.createdAt,
      });
    const row = rows[0];
    if (!row) throw new Error('Activity insert returned no row');
    return mapActivity({
      id: row.id,
      type: row.type,
      severity: row.severity,
      title: row.title,
      description: row.description,
      entity_type: row.entityType,
      entity_id: row.entityId,
      metadata: row.metadata,
      created_at: row.createdAt,
    });
  }

  async healthExtras(): Promise<HealthExtras> {
    const today = startOfUtcDay(new Date());
    const start30 = addDays(today, -29);
    const [countRows, uptimeRows, uptimeDayRows, responseRows, incidentRows] = await Promise.all([
      this.db.execute<{ gateways_active: number; ai_providers_active: number }>(sql`
        SELECT
          (SELECT count(*)::int FROM payment_gateways WHERE status = 'active') AS gateways_active,
          (SELECT count(*)::int FROM ai_providers WHERE status = 'active') AS ai_providers_active
      `),
      this.db.execute<{ service: string; uptime: string | null }>(sql`
        SELECT service, (AVG(CASE status WHEN 'up' THEN 1.0 WHEN 'degraded' THEN 0.5 ELSE 0.0 END) * 100)::text AS uptime
          FROM system_checks WHERE checked_at >= ${addDays(today, -29).toISOString()} AND checked_at < ${addDays(today, 1).toISOString()}
         GROUP BY service
      `),
      this.db.execute<{ day: string; uptime: string; checks: number }>(sql`
        SELECT to_char(checked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
               (AVG(CASE status WHEN 'up' THEN 1.0 WHEN 'degraded' THEN 0.5 ELSE 0.0 END) * 100)::text AS uptime,
               count(*)::int AS checks
          FROM system_checks
         WHERE service = 'api' AND checked_at >= ${start30.toISOString()} AND checked_at < ${addDays(today, 1).toISOString()}
         GROUP BY 1
      `),
      this.db.execute<{ hour: unknown; service: string; avg_ms: string }>(sql`
        SELECT date_trunc('hour', checked_at) AS hour, service, AVG(latency_ms)::text AS avg_ms
          FROM system_checks
         WHERE checked_at >= now() - interval '24 hours' AND checked_at <= now() AND service IN ('api', 'database', 'redis') AND latency_ms IS NOT NULL
         GROUP BY 1, 2 ORDER BY 1 ASC
      `),
      this.db
        .select({
          id: incidents.id,
          title: incidents.title,
          description: incidents.description,
          severity: incidents.severity,
          status: incidents.status,
          startedAt: incidents.startedAt,
          resolvedAt: incidents.resolvedAt,
        })
        .from(incidents)
        .orderBy(sql`${incidents.startedAt} DESC`)
        .limit(10),
    ]);

    const responseByTime = new Map<string, { time: string; apiMs: number | null; databaseMs: number | null; redisMs: number | null }>();
    for (const row of responseRows) {
      const hourIso = iso(row.hour);
      const point = responseByTime.get(hourIso) ?? { time: hourIso, apiMs: null, databaseMs: null, redisMs: null };
      if (row.service === 'api') point.apiMs = Math.round(toNumber(row.avg_ms));
      if (row.service === 'database') point.databaseMs = Math.round(toNumber(row.avg_ms));
      if (row.service === 'redis') point.redisMs = Math.round(toNumber(row.avg_ms));
      responseByTime.set(hourIso, point);
    }

    return {
      gatewaysActive: toNumber(countRows[0]?.gateways_active),
      aiProvidersActive: toNumber(countRows[0]?.ai_providers_active),
      uptimeByService: new Map(
        uptimeRows
          .filter((row) => row.uptime !== null)
          .map((row) => [row.service, round1(toNumber(row.uptime))]),
      ),
      uptimeDays: new Map(
        uptimeDayRows.map((row) => [row.day, { uptimePercent: round1(toNumber(row.uptime)), checks: toNumber(row.checks) }]),
      ),
      responseTimes: [...responseByTime.values()].sort((a, b) => a.time.localeCompare(b.time)),
      incidents: incidentRows.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        severity: row.severity,
        status: row.status,
        startedAt: iso(row.startedAt),
        resolvedAt: row.resolvedAt ? iso(row.resolvedAt) : null,
      })),
    };
  }

  async insertSystemChecks(rows: SystemCheckInsert[]): Promise<void> {
    if (rows.length === 0) return;
    await this.db.insert(systemChecks).values(
      rows.map((row) => ({
        service: row.service,
        status: row.status,
        latencyMs: row.latencyMs,
        details: row.details,
        checkedAt: row.checkedAt,
      })),
    );
  }
}
