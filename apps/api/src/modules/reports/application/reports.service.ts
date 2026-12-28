import { Injectable } from '@nestjs/common';
import {
  adminUsers,
  and,
  count,
  desc,
  eq,
  reportDefinitions,
  reportExports,
  scheduledReports,
  sql,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import {
  REPORT_KEYS,
  type ReportExportCreate,
  type ReportKey,
  type ReportScheduleCreate,
  type ReportScheduleUpdate,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { isoText, pageMeta, toNumber } from '../../operations/application/operations-query.js';
import { buildPdf, type PdfLine } from './reports-pdf.js';

export interface ReportKpi {
  label: string;
  value: string | number;
  format?: 'number' | 'currency' | 'minor' | 'percent' | 'text';
  hint?: string;
}

export interface ReportChart {
  title: string;
  type: 'line' | 'bar' | 'donut';
  labels: string[];
  series: Array<{ name: string; data: number[] }>;
}

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

export interface ReportTable {
  title: string;
  columns: ReportColumn[];
  rows: Array<Record<string, string | number | null>>;
}

export interface ReportResult {
  key: ReportKey;
  name: string;
  description: string;
  range: { from: string; to: string };
  generatedAt: string;
  kpis: ReportKpi[];
  charts: ReportChart[];
  tables: ReportTable[];
  rowCount: number;
}

const REPORTS: Record<ReportKey, { name: string; description: string; category: string }> = {
  executive: { name: 'Executive Summary', description: 'Platform growth, revenue, creators and engagement at a glance.', category: 'Executive' },
  financial: { name: 'Financial Report', description: 'Gross revenue, fees, net revenue and payout activity.', category: 'Finance' },
  users: { name: 'User Analytics', description: 'User growth, activity, KYC and account status.', category: 'People' },
  creators: { name: 'Creator Analytics', description: 'Creator verification, audience and earnings.', category: 'People' },
  wallets: { name: 'Wallet & Coin Report', description: 'Wallet balances and transaction movement.', category: 'Finance' },
  gifting: { name: 'Gifting Report', description: 'Gift volume, V-Coin flow and top gifts.', category: 'Engagement' },
  livestream: { name: 'Livestream Report', description: 'Streams, viewers, watch time and gifts.', category: 'Engagement' },
  studio: { name: 'Vocal Studio Report', description: 'Generation volume, outcomes and V-Coin spend.', category: 'Content' },
  mixhive: { name: 'Mixhive Report', description: 'Bookings, value and DJ activity.', category: 'Content' },
  music: { name: 'Music Report', description: 'Tracks, releases, streams and artist activity.', category: 'Content' },
  contest: { name: 'Contest Report', description: 'VR contest entries, submissions, votes and prize pool.', category: 'Engagement' },
};

function normalizeRange(from?: string, to?: string): { from: string; to: string; start: string; end: string } {
  const today = new Date();
  const endKey = to ?? today.toISOString().slice(0, 10);
  const endDate = new Date(`${endKey}T00:00:00.000Z`);
  if (Number.isNaN(endDate.getTime())) throw new KernelError('VALIDATION_ERROR', 'Enter a valid end date', 400);
  let startKey = from;
  if (!startKey) {
    const startDate = new Date(endDate.getTime() - 29 * 86_400_000);
    startKey = startDate.toISOString().slice(0, 10);
  }
  const startDate = new Date(`${startKey}T00:00:00.000Z`);
  if (Number.isNaN(startDate.getTime()) || startDate.getTime() > endDate.getTime()) {
    throw new KernelError('VALIDATION_ERROR', 'Start date must be before the end date', 400);
  }
  return {
    from: startKey,
    to: endKey,
    start: startDate.toISOString(),
    end: new Date(endDate.getTime() + 86_400_000).toISOString(),
  };
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function nextRunFor(schedule: string, from = new Date()): Date {
  const next = new Date(from);
  if (schedule === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else if (schedule === 'monthly') next.setUTCMonth(next.getUTCMonth() + 1);
  else next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** The 11 reports, exports, CSV/PDF rendering and email schedules (build.md Phase 13). */
@Injectable()
export class ReportsService {
  constructor(private readonly database: DatabaseService) {}

  async definitions() {
    const rows = await this.database.db.select().from(reportDefinitions).orderBy(reportDefinitions.sortOrder);
    if (rows.length === 0) {
      return REPORT_KEYS.map((key, index) => ({
        id: key,
        key,
        name: REPORTS[key].name,
        description: REPORTS[key].description,
        category: REPORTS[key].category,
        defaultRangeDays: 30,
        formats: ['csv', 'pdf'],
        sortOrder: index,
        isActive: true,
      }));
    }
    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      category: row.category,
      defaultRangeDays: row.defaultRangeDays,
      formats: Array.isArray(row.formats) ? row.formats : ['csv', 'pdf'],
      sortOrder: row.sortOrder,
      isActive: row.isActive,
    }));
  }

  async report(key: ReportKey, from?: string, to?: string): Promise<ReportResult> {
    const range = normalizeRange(from, to);
    const db = this.database.db;
    const { start, end } = range;
    let kpis!: ReportKpi[];
    let charts!: ReportChart[];
    let tables: ReportTable[] = [];
    const sumRows = () => tables.reduce((total, table) => total + table.rows.length, 0);

    if (key === 'executive') {
      const kpiRows = await db.execute<{
        total_users: number; new_users: number; active_creators: number; revenue_gross: string; gift_coins: string; streams: number;
      }>(sql`
        SELECT
          (SELECT count(*) FROM users WHERE deleted_at IS NULL)::int AS total_users,
          (SELECT count(*) FROM users WHERE created_at >= ${start} AND created_at < ${end})::int AS new_users,
          (SELECT count(*) FROM creators WHERE deleted_at IS NULL AND status = 'verified')::int AS active_creators,
          (SELECT COALESCE(sum(gross_minor), 0)::text FROM revenue_daily WHERE date >= ${range.from}::date AND date <= ${range.to}::date) AS revenue_gross,
          (SELECT COALESCE(sum(coins_total), 0)::text FROM gift_transactions WHERE created_at >= ${start} AND created_at < ${end} AND status IN ('completed','flagged')) AS gift_coins,
          (SELECT count(*) FROM livestreams WHERE started_at >= ${start} AND started_at < ${end})::int AS streams
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Total users', value: toNumber(kpi?.total_users), format: 'number' },
        { label: 'New users', value: toNumber(kpi?.new_users), format: 'number' },
        { label: 'Verified creators', value: toNumber(kpi?.active_creators), format: 'number' },
        { label: 'Gross revenue', value: kpi?.revenue_gross ?? '0', format: 'minor' },
        { label: 'Gift coins', value: kpi?.gift_coins ?? '0', format: 'number' },
        { label: 'Livestreams started', value: toNumber(kpi?.streams), format: 'number' },
      ];
      const [series, sources] = await Promise.all([
        db.execute<{ day: string; value: string }>(sql`
          SELECT date::text AS day, COALESCE(sum(gross_minor), 0)::text AS value FROM revenue_daily
           WHERE date >= ${range.from}::date AND date <= ${range.to}::date GROUP BY date ORDER BY date
        `),
        db.execute<{ source: string; gross: string; fees: string; net: string }>(sql`
          SELECT source, sum(gross_minor)::text AS gross, sum(fees_minor)::text AS fees, sum(net_minor)::text AS net
            FROM revenue_daily WHERE date >= ${range.from}::date AND date <= ${range.to}::date GROUP BY source ORDER BY sum(gross_minor) DESC
        `),
      ]);
      charts = [{ title: 'Gross revenue by day', type: 'line', labels: series.map((r) => r.day), series: [{ name: 'Gross (minor)', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Revenue by source',
        columns: [{ key: 'source', label: 'Source' }, { key: 'gross', label: 'Gross (minor)', align: 'right' }, { key: 'fees', label: 'Fees (minor)', align: 'right' }, { key: 'net', label: 'Net (minor)', align: 'right' }],
        rows: sources.map((r) => ({ source: r.source, gross: r.gross, fees: r.fees, net: r.net })),
      }];
    } else if (key === 'financial') {
      const kpiRows = await db.execute<{ gross: string; fees: string; net: string; payouts: string; withdrawals: number }>(sql`
        SELECT
          (SELECT COALESCE(sum(gross_minor), 0)::text FROM revenue_daily WHERE date >= ${range.from}::date AND date <= ${range.to}::date) AS gross,
          (SELECT COALESCE(sum(fees_minor), 0)::text FROM revenue_daily WHERE date >= ${range.from}::date AND date <= ${range.to}::date) AS fees,
          (SELECT COALESCE(sum(net_minor), 0)::text FROM revenue_daily WHERE date >= ${range.from}::date AND date <= ${range.to}::date) AS net,
          (SELECT COALESCE(sum(amount_minor), 0)::text FROM withdrawals WHERE status = 'paid' AND paid_at >= ${start} AND paid_at < ${end}) AS payouts,
          (SELECT count(*) FROM withdrawals WHERE created_at >= ${start} AND created_at < ${end})::int AS withdrawals
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Gross revenue', value: kpi?.gross ?? '0', format: 'minor' },
        { label: 'Fees', value: kpi?.fees ?? '0', format: 'minor' },
        { label: 'Net revenue', value: kpi?.net ?? '0', format: 'minor' },
        { label: 'Paid withdrawals', value: kpi?.payouts ?? '0', format: 'minor' },
        { label: 'Withdrawal requests', value: toNumber(kpi?.withdrawals), format: 'number' },
      ];
      const [series, sources] = await Promise.all([
        db.execute<{ day: string; value: string }>(sql`
          SELECT date::text AS day, COALESCE(sum(net_minor), 0)::text AS value FROM revenue_daily
           WHERE date >= ${range.from}::date AND date <= ${range.to}::date GROUP BY date ORDER BY date
        `),
        db.execute<{ source: string; gross: string; net: string }>(sql`
          SELECT source, sum(gross_minor)::text AS gross, sum(net_minor)::text AS net FROM revenue_daily
           WHERE date >= ${range.from}::date AND date <= ${range.to}::date GROUP BY source ORDER BY sum(net_minor) DESC
        `),
      ]);
      charts = [{ title: 'Net revenue by day', type: 'line', labels: series.map((r) => r.day), series: [{ name: 'Net (minor)', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Revenue by source',
        columns: [{ key: 'source', label: 'Source' }, { key: 'gross', label: 'Gross (minor)', align: 'right' }, { key: 'net', label: 'Net (minor)', align: 'right' }],
        rows: sources.map((r) => ({ source: r.source, gross: r.gross, net: r.net })),
      }];
    } else if (key === 'users') {
      const kpiRows = await db.execute<{ total: number; new_users: number; active: number; kyc: number; suspended: number }>(sql`
        SELECT
          count(*) FILTER (WHERE deleted_at IS NULL)::int AS total,
          count(*) FILTER (WHERE created_at >= ${start} AND created_at < ${end})::int AS new_users,
          count(*) FILTER (WHERE last_active_at >= ${start} AND last_active_at < ${end})::int AS active,
          count(*) FILTER (WHERE kyc_tier > 0 AND deleted_at IS NULL)::int AS kyc,
          count(*) FILTER (WHERE status = 'suspended')::int AS suspended
        FROM users
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Total users', value: toNumber(kpi?.total), format: 'number' },
        { label: 'New users', value: toNumber(kpi?.new_users), format: 'number' },
        { label: 'Active users', value: toNumber(kpi?.active), format: 'number' },
        { label: 'KYC verified', value: toNumber(kpi?.kyc), format: 'number' },
        { label: 'Suspended', value: toNumber(kpi?.suspended), format: 'number' },
      ];
      const [series, rows] = await Promise.all([
        db.execute<{ day: string; value: number }>(sql`
          SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*)::int AS value FROM users
           WHERE created_at >= ${start} AND created_at < ${end} GROUP BY 1 ORDER BY 1
        `),
        db.execute<{ id: string; handle: string; full_name: string; email: string | null; status: string; kyc_tier: number; created_at: Date | string }>(sql`
          SELECT id, handle, full_name, email, status, kyc_tier, created_at FROM users WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50
        `),
      ]);
      charts = [{ title: 'New signups by day', type: 'bar', labels: series.map((r) => r.day), series: [{ name: 'Signups', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Recent users',
        columns: [{ key: 'handle', label: 'Handle' }, { key: 'fullName', label: 'Name' }, { key: 'email', label: 'Email' }, { key: 'status', label: 'Status' }, { key: 'kycTier', label: 'KYC tier', align: 'right' }, { key: 'createdAt', label: 'Joined' }],
        rows: rows.map((r) => ({ handle: r.handle, fullName: r.full_name, email: r.email, status: r.status, kycTier: r.kyc_tier, createdAt: isoText(r.created_at) })),
      }];
    } else if (key === 'creators') {
      const kpiRows = await db.execute<{ total: number; verified: number; featured: number; followers: string; earnings: string }>(sql`
        SELECT count(*) FILTER (WHERE deleted_at IS NULL)::int AS total,
          count(*) FILTER (WHERE status = 'verified' AND deleted_at IS NULL)::int AS verified,
          count(*) FILTER (WHERE featured = true AND deleted_at IS NULL)::int AS featured,
          COALESCE(sum(followers_count) FILTER (WHERE deleted_at IS NULL), 0)::text AS followers,
          COALESCE(sum(total_earnings_minor) FILTER (WHERE deleted_at IS NULL), 0)::text AS earnings
        FROM creators
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Total creators', value: toNumber(kpi?.total), format: 'number' },
        { label: 'Verified', value: toNumber(kpi?.verified), format: 'number' },
        { label: 'Featured', value: toNumber(kpi?.featured), format: 'number' },
        { label: 'Followers', value: toNumber(kpi?.followers), format: 'number' },
        { label: 'Creator earnings', value: kpi?.earnings ?? '0', format: 'minor' },
      ];
      const [series, rows] = await Promise.all([
        db.execute<{ status: string; value: number }>(sql`SELECT status, count(*)::int AS value FROM creators WHERE deleted_at IS NULL GROUP BY status ORDER BY value DESC`),
        db.execute<{ handle: string; full_name: string; creator_type: string; status: string; followers_count: number; total_earnings_minor: string; currency: string }>(sql`
          SELECT u.handle, u.full_name, c.creator_type, c.status, c.followers_count, c.total_earnings_minor::text AS total_earnings_minor, c.currency
            FROM creators c INNER JOIN users u ON u.id = c.user_id
           WHERE c.deleted_at IS NULL ORDER BY c.total_earnings_minor DESC, c.followers_count DESC LIMIT 50
        `),
      ]);
      charts = [{ title: 'Creators by status', type: 'donut', labels: series.map((r) => r.status), series: [{ name: 'Creators', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Top creators',
        columns: [{ key: 'handle', label: 'Handle' }, { key: 'fullName', label: 'Name' }, { key: 'creatorType', label: 'Type' }, { key: 'status', label: 'Status' }, { key: 'followers', label: 'Followers', align: 'right' }, { key: 'earnings', label: 'Earnings (minor)', align: 'right' }, { key: 'currency', label: 'Currency' }],
        rows: rows.map((r) => ({ handle: r.handle, fullName: r.full_name, creatorType: r.creator_type, status: r.status, followers: r.followers_count, earnings: r.total_earnings_minor, currency: r.currency })),
      }];
    } else if (key === 'wallets') {
      const kpiRows = await db.execute<{ wallets: number; cash_ngn: string; coins: string; txns: number; volume: string }>(sql`
        SELECT
          (SELECT count(*) FROM wallets)::int AS wallets,
          (SELECT COALESCE(sum(balance_minor), 0)::text FROM wallets WHERE kind = 'cash' AND currency = 'NGN') AS cash_ngn,
          (SELECT COALESCE(sum(balance_minor), 0)::text FROM wallets WHERE kind = 'coin' AND currency = 'VCOIN') AS coins,
          (SELECT count(*) FROM wallet_transactions WHERE created_at >= ${start} AND created_at < ${end})::int AS txns,
          (SELECT COALESCE(sum(abs(amount_minor)), 0)::text FROM wallet_transactions WHERE created_at >= ${start} AND created_at < ${end}) AS volume
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Wallets', value: toNumber(kpi?.wallets), format: 'number' },
        { label: 'Cash balances (NGN)', value: kpi?.cash_ngn ?? '0', format: 'minor' },
        { label: 'V-Coin balances', value: kpi?.coins ?? '0', format: 'number' },
        { label: 'Transactions', value: toNumber(kpi?.txns), format: 'number' },
        { label: 'Transaction volume', value: kpi?.volume ?? '0', format: 'minor' },
      ];
      const [series, rows] = await Promise.all([
        db.execute<{ type: string; value: string }>(sql`
          SELECT type, COALESCE(sum(abs(amount_minor)), 0)::text AS value FROM wallet_transactions
           WHERE created_at >= ${start} AND created_at < ${end} GROUP BY type ORDER BY sum(abs(amount_minor)) DESC
        `),
        db.execute<{ id: string; user_name: string; wallet_code: string; type: string; amount_minor: string; currency: string; status: string; created_at: Date | string }>(sql`
          SELECT t.id, u.full_name AS user_name, w.wallet_code, t.type, t.amount_minor::text AS amount_minor, t.currency, t.status, t.created_at
            FROM wallet_transactions t INNER JOIN wallets w ON w.id = t.wallet_id INNER JOIN users u ON u.id = w.user_id
           WHERE t.created_at >= ${start} AND t.created_at < ${end} ORDER BY t.created_at DESC LIMIT 50
        `),
      ]);
      charts = [{ title: 'Transaction volume by type', type: 'bar', labels: series.map((r) => r.type), series: [{ name: 'Volume (minor)', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Recent wallet transactions',
        columns: [{ key: 'createdAt', label: 'Time' }, { key: 'userName', label: 'User' }, { key: 'walletCode', label: 'Wallet' }, { key: 'type', label: 'Type' }, { key: 'amountMinor', label: 'Amount (minor)', align: 'right' }, { key: 'currency', label: 'Currency' }, { key: 'status', label: 'Status' }],
        rows: rows.map((r) => ({ createdAt: isoText(r.created_at), userName: r.user_name, walletCode: r.wallet_code, type: r.type, amountMinor: r.amount_minor, currency: r.currency, status: r.status })),
      }];
    } else if (key === 'gifting') {
      const kpiRows = await db.execute<{ txns: number; coins: string; refunded: number; top_gift: string | null }>(sql`
        SELECT
          (SELECT count(*) FROM gift_transactions WHERE created_at >= ${start} AND created_at < ${end})::int AS txns,
          (SELECT COALESCE(sum(coins_total), 0)::text FROM gift_transactions WHERE created_at >= ${start} AND created_at < ${end} AND status IN ('completed','flagged')) AS coins,
          (SELECT count(*) FROM gift_transactions WHERE status = 'refunded' AND created_at >= ${start} AND created_at < ${end})::int AS refunded,
          (SELECT g.name FROM gift_transactions gt INNER JOIN gifts g ON g.id = gt.gift_id WHERE gt.created_at >= ${start} AND gt.created_at < ${end} GROUP BY g.name ORDER BY sum(gt.coins_total) DESC LIMIT 1) AS top_gift
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Gift transactions', value: toNumber(kpi?.txns), format: 'number' },
        { label: 'Coins gifted', value: kpi?.coins ?? '0', format: 'number' },
        { label: 'Refunded', value: toNumber(kpi?.refunded), format: 'number' },
        { label: 'Top gift', value: kpi?.top_gift ?? '—', format: 'text' },
      ];
      const [series, rows] = await Promise.all([
        db.execute<{ day: string; value: string }>(sql`
          SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, COALESCE(sum(coins_total), 0)::text AS value
            FROM gift_transactions WHERE created_at >= ${start} AND created_at < ${end} AND status IN ('completed','flagged') GROUP BY 1 ORDER BY 1
        `),
        db.execute<{ name: string; category: string; quantity: string; coins: string; txns: number }>(sql`
          SELECT g.name, gc.name AS category, COALESCE(sum(gt.quantity), 0)::text AS quantity,
                 COALESCE(sum(gt.coins_total), 0)::text AS coins, count(gt.id)::int AS txns
            FROM gift_transactions gt INNER JOIN gifts g ON g.id = gt.gift_id INNER JOIN gift_categories gc ON gc.id = g.category_id
           WHERE gt.created_at >= ${start} AND gt.created_at < ${end} AND gt.status IN ('completed','flagged')
           GROUP BY g.name, gc.name ORDER BY sum(gt.coins_total) DESC LIMIT 50
        `),
      ]);
      charts = [{ title: 'Gift coins by day', type: 'line', labels: series.map((r) => r.day), series: [{ name: 'Coins', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Top gifts in range',
        columns: [{ key: 'name', label: 'Gift' }, { key: 'category', label: 'Category' }, { key: 'quantity', label: 'Quantity', align: 'right' }, { key: 'coins', label: 'Coins', align: 'right' }, { key: 'txns', label: 'Transactions', align: 'right' }],
        rows: rows.map((r) => ({ name: r.name, category: r.category, quantity: r.quantity, coins: r.coins, txns: r.txns })),
      }];
    } else if (key === 'livestream') {
      const kpiRows = await db.execute<{ total: number; live_now: number; ended: number; hours: string; coins: string }>(sql`
        SELECT
          (SELECT count(*) FROM livestreams WHERE created_at >= ${start} AND created_at < ${end})::int AS total,
          (SELECT count(*) FROM livestreams WHERE status = 'live')::int AS live_now,
          (SELECT count(*) FROM livestreams WHERE status = 'ended' AND ended_at >= ${start} AND ended_at < ${end})::int AS ended,
          (SELECT COALESCE(round(sum(extract(epoch FROM (ended_at - started_at))) / 3600.0), 0)::text FROM livestreams WHERE started_at >= ${start} AND started_at < ${end} AND ended_at IS NOT NULL) AS hours,
          (SELECT COALESCE(sum(gift_coins), 0)::text FROM livestreams WHERE created_at >= ${start} AND created_at < ${end}) AS coins
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Streams', value: toNumber(kpi?.total), format: 'number' },
        { label: 'Live now', value: toNumber(kpi?.live_now), format: 'number' },
        { label: 'Ended', value: toNumber(kpi?.ended), format: 'number' },
        { label: 'Hours streamed', value: kpi?.hours ?? '0', format: 'text' },
        { label: 'Gift coins', value: kpi?.coins ?? '0', format: 'number' },
      ];
      const [series, rows] = await Promise.all([
        db.execute<{ day: string; value: number }>(sql`
          SELECT to_char(date_trunc('day', COALESCE(started_at, created_at)), 'YYYY-MM-DD') AS day, count(*)::int AS value
            FROM livestreams WHERE COALESCE(started_at, created_at) >= ${start} AND COALESCE(started_at, created_at) < ${end} GROUP BY 1 ORDER BY 1
        `),
        db.execute<{ title: string; host: string; status: string; viewer_count: number; peak_viewers: number; gift_coins: string; started_at: Date | string | null }>(sql`
          SELECT l.title, u.full_name AS host, l.status, l.viewer_count, l.peak_viewers, l.gift_coins::text AS gift_coins, l.started_at
            FROM livestreams l INNER JOIN users u ON u.id = l.host_user_id ORDER BY COALESCE(l.started_at, l.created_at) DESC LIMIT 50
        `),
      ]);
      charts = [{ title: 'Streams by day', type: 'bar', labels: series.map((r) => r.day), series: [{ name: 'Streams', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Livestreams',
        columns: [{ key: 'title', label: 'Stream' }, { key: 'host', label: 'Host' }, { key: 'status', label: 'Status' }, { key: 'viewers', label: 'Viewers', align: 'right' }, { key: 'peak', label: 'Peak', align: 'right' }, { key: 'giftCoins', label: 'Gift coins', align: 'right' }],
        rows: rows.map((r) => ({ title: r.title, host: r.host, status: r.status, viewers: r.viewer_count, peak: r.peak_viewers, giftCoins: r.gift_coins, startedAt: isoText(r.started_at) })),
      }];
    } else if (key === 'studio') {
      const kpiRows = await db.execute<{ total: number; completed: number; failed: number; coins: string }>(sql`
        SELECT count(*)::int AS total,
          count(*) FILTER (WHERE status = 'completed')::int AS completed,
          count(*) FILTER (WHERE status = 'failed')::int AS failed,
          COALESCE(sum(coin_cost), 0)::text AS coins
        FROM vocal_studio_generations WHERE created_at >= ${start} AND created_at < ${end}
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Generations', value: toNumber(kpi?.total), format: 'number' },
        { label: 'Completed', value: toNumber(kpi?.completed), format: 'number' },
        { label: 'Failed', value: toNumber(kpi?.failed), format: 'number' },
        { label: 'Coins spent', value: kpi?.coins ?? '0', format: 'number' },
      ];
      const [series, rows] = await Promise.all([
        db.execute<{ feature: string; value: number }>(sql`SELECT feature_type AS feature, count(*)::int AS value FROM vocal_studio_generations WHERE created_at >= ${start} AND created_at < ${end} GROUP BY feature_type ORDER BY value DESC`),
        db.execute<{ reference: string; user_name: string; feature_type: string; status: string; coin_cost: string; created_at: Date | string }>(sql`
          SELECT g.reference, u.full_name AS user_name, g.feature_type, g.status, g.coin_cost::text AS coin_cost, g.created_at
            FROM vocal_studio_generations g INNER JOIN users u ON u.id = g.user_id
           WHERE g.created_at >= ${start} AND g.created_at < ${end} ORDER BY g.created_at DESC LIMIT 50
        `),
      ]);
      charts = [{ title: 'Generations by feature', type: 'donut', labels: series.map((r) => r.feature), series: [{ name: 'Generations', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Recent generations',
        columns: [{ key: 'reference', label: 'Reference' }, { key: 'userName', label: 'User' }, { key: 'feature', label: 'Feature' }, { key: 'status', label: 'Status' }, { key: 'coinCost', label: 'Coin cost', align: 'right' }, { key: 'createdAt', label: 'Created' }],
        rows: rows.map((r) => ({ reference: r.reference, userName: r.user_name, feature: r.feature_type, status: r.status, coinCost: r.coin_cost, createdAt: isoText(r.created_at) })),
      }];
    } else if (key === 'mixhive') {
      const kpiRows = await db.execute<{ bookings: number; gmv: string; djs: number; live: number }>(sql`
        SELECT
          (SELECT count(*) FROM bookings WHERE deleted_at IS NULL AND created_at >= ${start} AND created_at < ${end})::int AS bookings,
          (SELECT COALESCE(sum(amount_minor), 0)::text FROM bookings WHERE deleted_at IS NULL AND created_at >= ${start} AND created_at < ${end}) AS gmv,
          (SELECT count(*) FROM dj_profiles WHERE deleted_at IS NULL)::int AS djs,
          (SELECT count(*) FROM bookings WHERE status IN ('confirmed','in_progress'))::int AS live
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Bookings', value: toNumber(kpi?.bookings), format: 'number' },
        { label: 'Booking value', value: kpi?.gmv ?? '0', format: 'minor' },
        { label: 'DJ profiles', value: toNumber(kpi?.djs), format: 'number' },
        { label: 'Active bookings', value: toNumber(kpi?.live), format: 'number' },
      ];
      const [series, rows] = await Promise.all([
        db.execute<{ status: string; value: number }>(sql`SELECT status, count(*)::int AS value FROM bookings WHERE deleted_at IS NULL GROUP BY status ORDER BY value DESC`),
        db.execute<{ reference: string; customer: string; event_date: string | null; status: string; amount_minor: string; currency: string }>(sql`
          SELECT b.reference, u.full_name AS customer, b.event_date::text AS event_date, b.status, b.amount_minor::text AS amount_minor, b.currency
            FROM bookings b INNER JOIN users u ON u.id = b.customer_user_id
           WHERE b.deleted_at IS NULL ORDER BY b.created_at DESC LIMIT 50
        `),
      ]);
      charts = [{ title: 'Bookings by status', type: 'donut', labels: series.map((r) => r.status), series: [{ name: 'Bookings', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Recent bookings',
        columns: [{ key: 'reference', label: 'Reference' }, { key: 'customer', label: 'Customer' }, { key: 'eventDate', label: 'Event date' }, { key: 'status', label: 'Status' }, { key: 'amountMinor', label: 'Amount (minor)', align: 'right' }, { key: 'currency', label: 'Currency' }],
        rows: rows.map((r) => ({ reference: r.reference, customer: r.customer, eventDate: r.event_date, status: r.status, amountMinor: r.amount_minor, currency: r.currency })),
      }];
    } else if (key === 'music') {
      const kpiRows = await db.execute<{ tracks: number; published: number; streams: string; albums: number }>(sql`
        SELECT
          (SELECT count(*) FROM tracks WHERE deleted_at IS NULL)::int AS tracks,
          (SELECT count(*) FROM tracks WHERE status = 'published' AND deleted_at IS NULL)::int AS published,
          (SELECT COALESCE(sum(stream_count), 0)::text FROM tracks WHERE deleted_at IS NULL) AS streams,
          (SELECT count(*) FROM albums WHERE deleted_at IS NULL)::int AS albums
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Tracks', value: toNumber(kpi?.tracks), format: 'number' },
        { label: 'Published tracks', value: toNumber(kpi?.published), format: 'number' },
        { label: 'Total streams', value: toNumber(kpi?.streams), format: 'number' },
        { label: 'Albums', value: toNumber(kpi?.albums), format: 'number' },
      ];
      const [series, rows] = await Promise.all([
        db.execute<{ status: string; value: number }>(sql`SELECT status, count(*)::int AS value FROM tracks WHERE deleted_at IS NULL GROUP BY status ORDER BY value DESC`),
        db.execute<{ title: string; artist_name: string; status: string; stream_count: string; duration_seconds: number }>(sql`
          SELECT title, artist_name, status, stream_count::text AS stream_count, duration_seconds FROM tracks
           WHERE deleted_at IS NULL ORDER BY stream_count DESC LIMIT 50
        `),
      ]);
      charts = [{ title: 'Tracks by status', type: 'donut', labels: series.map((r) => r.status), series: [{ name: 'Tracks', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Top tracks',
        columns: [{ key: 'title', label: 'Track' }, { key: 'artist', label: 'Artist' }, { key: 'status', label: 'Status' }, { key: 'streams', label: 'Streams', align: 'right' }, { key: 'duration', label: 'Seconds', align: 'right' }],
        rows: rows.map((r) => ({ title: r.title, artist: r.artist_name, status: r.status, streams: r.stream_count, duration: r.duration_seconds })),
      }];
    } else {
      const kpiRows = await db.execute<{ contests: number; registrations: number; submissions: number; votes: number; prize_pool: string }>(sql`
        SELECT
          (SELECT count(*) FROM contests)::int AS contests,
          (SELECT count(*) FROM contest_registrations WHERE created_at >= ${start} AND created_at < ${end})::int AS registrations,
          (SELECT count(*) FROM contest_submissions WHERE created_at >= ${start} AND created_at < ${end})::int AS submissions,
          (SELECT count(*) FROM contest_votes WHERE created_at >= ${start} AND created_at < ${end})::int AS votes,
          (SELECT COALESCE(sum(prize_pool_minor), 0)::text FROM contests) AS prize_pool
      `);
      const kpi = kpiRows[0];
      kpis = [
        { label: 'Contests', value: toNumber(kpi?.contests), format: 'number' },
        { label: 'Registrations', value: toNumber(kpi?.registrations), format: 'number' },
        { label: 'Submissions', value: toNumber(kpi?.submissions), format: 'number' },
        { label: 'Votes', value: toNumber(kpi?.votes), format: 'number' },
        { label: 'Prize pool', value: kpi?.prize_pool ?? '0', format: 'minor' },
      ];
      const [series, rows] = await Promise.all([
        db.execute<{ status: string; value: number }>(sql`SELECT status, count(*)::int AS value FROM contest_registrations WHERE created_at >= ${start} AND created_at < ${end} GROUP BY status ORDER BY value DESC`),
        db.execute<{ title: string; season: string | null; status: string; registrations: number; submissions: number; prize_pool: string; currency: string }>(sql`
          SELECT c.title, c.season, c.status,
            (SELECT count(*) FROM contest_registrations r WHERE r.contest_id = c.id)::int AS registrations,
            (SELECT count(*) FROM contest_submissions s WHERE s.contest_id = c.id)::int AS submissions,
            c.prize_pool_minor::text AS prize_pool, c.currency
          FROM contests c ORDER BY c.created_at DESC LIMIT 50
        `),
      ]);
      charts = [{ title: 'Registrations by status', type: 'donut', labels: series.map((r) => r.status), series: [{ name: 'Registrations', data: series.map((r) => Number(r.value)) }] }];
      tables = [{
        title: 'Contests',
        columns: [{ key: 'title', label: 'Contest' }, { key: 'season', label: 'Season' }, { key: 'status', label: 'Status' }, { key: 'registrations', label: 'Registrations', align: 'right' }, { key: 'submissions', label: 'Submissions', align: 'right' }, { key: 'prizePool', label: 'Prize pool (minor)', align: 'right' }, { key: 'currency', label: 'Currency' }],
        rows: rows.map((r) => ({ title: r.title, season: r.season, status: r.status, registrations: r.registrations, submissions: r.submissions, prizePool: r.prize_pool, currency: r.currency })),
      }];
    }

    return {
      key,
      name: REPORTS[key].name,
      description: REPORTS[key].description,
      range: { from: range.from, to: range.to },
      generatedAt: new Date().toISOString(),
      kpis,
      charts,
      tables,
      rowCount: sumRows(),
    };
  }

  csv(result: ReportResult): string {
    const lines: string[] = [`${result.name} (${result.range.from} to ${result.range.to})`, result.description, ''];
    for (const table of result.tables) {
      lines.push(table.title);
      lines.push(table.columns.map((column) => csvCell(column.label)).join(','));
      for (const row of table.rows) lines.push(table.columns.map((column) => csvCell(row[column.key])).join(','));
      lines.push('');
    }
    return `\uFEFF${lines.join('\r\n')}`;
  }

  pdf(result: ReportResult): Buffer {
    const lines: PdfLine[] = [
      { text: 'VocalHive', size: 18, bold: true },
      { text: result.name, size: 14, bold: true, gapBefore: 2 },
      { text: `${result.range.from} to ${result.range.to}`, size: 9.5 },
      { text: `Generated ${result.generatedAt}`, size: 9.5, gapBefore: 2 },
      { text: '', gapBefore: 6 },
      { text: 'Key metrics', size: 12, bold: true, gapBefore: 4 },
    ];
    for (const kpi of result.kpis) lines.push({ text: `${kpi.label}: ${kpi.value}` });
    for (const table of result.tables) {
      lines.push({ text: table.title, size: 12, bold: true, gapBefore: 10 });
      lines.push({ text: table.columns.map((column) => column.label).join(' | '), bold: true });
      for (const row of table.rows.slice(0, 80)) {
        lines.push({ text: table.columns.map((column) => String(row[column.key] ?? '')).join(' | ') });
      }
    }
    return buildPdf(lines);
  }

  async createExport(actor: RequestActor, key: ReportKey, input: ReportExportCreate) {
    const result = await this.report(key, input.from, input.to);
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const fileName = `${key}-report-${result.range.from}-to-${result.range.to}-${stamp}.${input.format}`;
    const inserted = await this.database.db
      .insert(reportExports)
      .values({
        id: uuidv7(),
        reportKey: key,
        format: input.format,
        status: 'completed',
        params: { from: result.range.from, to: result.range.to },
        fileName,
        rowCount: result.rowCount,
        requestedBy: actor.adminId,
        completedAt: new Date(),
      })
      .returning();
    const row = inserted[0];
    if (!row) throw new KernelError('UNKNOWN', 'Could not create report export', 500);
    return {
      id: row.id,
      reportKey: row.reportKey,
      format: row.format,
      status: row.status,
      fileName: row.fileName,
      rowCount: row.rowCount,
      params: row.params,
      downloadUrl: `/api/v1/admin/reports/exports/${row.id}/download`,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async exportFile(id: string): Promise<{ fileName: string; contentType: string; content: Buffer }> {
    const rows = await this.database.db.select().from(reportExports).where(eq(reportExports.id, id)).limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Report export not found', 404);
    if (row.status !== 'completed') throw new KernelError('CONFLICT', 'This export is not ready', 409);
    const params = row.params && typeof row.params === 'object' ? (row.params as Record<string, unknown>) : {};
    const result = await this.report(row.reportKey as ReportKey, typeof params.from === 'string' ? params.from : undefined, typeof params.to === 'string' ? params.to : undefined);
    if (row.format === 'pdf') {
      return { fileName: row.fileName ?? `${row.reportKey}.pdf`, contentType: 'application/pdf', content: this.pdf(result) };
    }
    return { fileName: row.fileName ?? `${row.reportKey}.csv`, contentType: 'text/csv; charset=utf-8', content: Buffer.from(this.csv(result), 'utf8') };
  }

  async listExports(query: { page: number; pageSize: number; reportKey?: ReportKey; status?: string }) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.reportKey) filters.push(eq(reportExports.reportKey, query.reportKey));
    if (query.status) filters.push(eq(reportExports.status, query.status));
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(reportExports).where(where),
      db
        .select({ row: reportExports, requestedByName: adminUsers.fullName })
        .from(reportExports)
        .leftJoin(adminUsers, eq(reportExports.requestedBy, adminUsers.id))
        .where(where)
        .orderBy(desc(reportExports.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ row, requestedByName }) => ({
        id: row.id,
        reportKey: row.reportKey,
        format: row.format,
        status: row.status,
        params: row.params,
        fileName: row.fileName,
        rowCount: row.rowCount,
        requestedBy: row.requestedBy,
        requestedByName,
        error: row.error,
        createdAt: row.createdAt.toISOString(),
        completedAt: isoText(row.completedAt),
        downloadUrl: row.status === 'completed' ? `/api/v1/admin/reports/exports/${row.id}/download` : null,
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async listSchedules(query: { page: number; pageSize: number; reportKey?: ReportKey; active?: boolean }) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.reportKey) filters.push(eq(scheduledReports.reportKey, query.reportKey));
    if (query.active !== undefined) filters.push(eq(scheduledReports.isActive, query.active));
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(scheduledReports).where(where),
      db
        .select({ row: scheduledReports, createdByName: adminUsers.fullName })
        .from(scheduledReports)
        .leftJoin(adminUsers, eq(scheduledReports.createdBy, adminUsers.id))
        .where(where)
        .orderBy(desc(scheduledReports.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ row, createdByName }) => ({
        id: row.id,
        reportKey: row.reportKey,
        reportName: REPORTS[row.reportKey as ReportKey]?.name ?? row.reportKey,
        format: row.format,
        schedule: row.schedule,
        recipients: Array.isArray(row.recipients) ? row.recipients : [],
        params: row.params,
        isActive: row.isActive,
        nextRunAt: isoText(row.nextRunAt),
        lastRunAt: isoText(row.lastRunAt),
        createdBy: row.createdBy,
        createdByName,
        createdAt: row.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async createSchedule(actor: RequestActor, input: ReportScheduleCreate) {
    const inserted = await this.database.db
      .insert(scheduledReports)
      .values({
        id: uuidv7(),
        reportKey: input.reportKey,
        format: input.format,
        schedule: input.schedule,
        recipients: input.recipients as unknown as Record<string, unknown>,
        params: (input.params ?? {}) as unknown as Record<string, unknown>,
        isActive: true,
        nextRunAt: nextRunFor(input.schedule),
        createdBy: actor.adminId,
      })
      .returning();
    const row = inserted[0];
    if (!row) throw new KernelError('UNKNOWN', 'Could not create report schedule', 500);
    return {
      before: { note: input.reason },
      schedule: {
        id: row.id,
        reportKey: row.reportKey,
        format: row.format,
        schedule: row.schedule,
        recipients: Array.isArray(row.recipients) ? row.recipients : [],
        isActive: row.isActive,
        nextRunAt: isoText(row.nextRunAt),
      },
    };
  }

  async updateSchedule(id: string, input: ReportScheduleUpdate) {
    const db = this.database.db;
    const rows = await db.select().from(scheduledReports).where(eq(scheduledReports.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Report schedule not found', 404);
    const changes: Partial<typeof scheduledReports.$inferInsert> = { updatedAt: new Date() };
    if (input.schedule !== undefined) changes.schedule = input.schedule;
    if (input.recipients !== undefined) changes.recipients = input.recipients as unknown as Record<string, unknown>;
    if (input.isActive !== undefined) changes.isActive = input.isActive;
    if (input.format !== undefined) changes.format = input.format;
    if ((input.isActive === true && !existing.isActive) || input.schedule !== undefined) {
      changes.nextRunAt = nextRunFor(input.schedule ?? existing.schedule);
    }
    const updated = await db.update(scheduledReports).set(changes).where(eq(scheduledReports.id, id)).returning();
    const row = updated[0];
    if (!row) throw new KernelError('UNKNOWN', 'Could not update report schedule', 500);
    return {
      before: { schedule: existing.schedule, isActive: existing.isActive, format: existing.format, note: input.reason },
      schedule: {
        id: row.id,
        reportKey: row.reportKey,
        reportName: REPORTS[row.reportKey as ReportKey]?.name ?? row.reportKey,
        format: row.format,
        schedule: row.schedule,
        recipients: Array.isArray(row.recipients) ? row.recipients : [],
        isActive: row.isActive,
        nextRunAt: isoText(row.nextRunAt),
        lastRunAt: isoText(row.lastRunAt),
      },
    };
  }
}
