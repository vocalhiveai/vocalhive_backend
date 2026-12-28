import { Injectable } from '@nestjs/common';
import { count, desc, eq, inArray, sql, reconciliationRuns, feeRules } from '@vocalhive/db';
import type { FinanceBillRevenue, FinanceWalletRevenue } from '@vocalhive/contracts';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { dateKey, daysAgoKey, percentage, startOfUtcDay, toNumber } from './finance-query.js';

const WALLET_SOURCES: Array<{ source: string; label: string }> = [
  { source: 'wallet_fees', label: 'Wallet fees' },
  { source: 'conversion_fees', label: 'Conversion fees' },
  { source: 'withdrawal_fees', label: 'Withdrawal fees' },
  { source: 'bill_margins', label: 'Bill margins' },
  { source: 'studio_coin_revenue', label: 'Studio coin revenue' },
];

function dayKeys(days: number): string[] {
  const keys: string[] = [];
  const start = startOfUtcDay(new Date());
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(start.getTime() - offset * 86_400_000);
    keys.push(dateKey(date));
  }
  return keys;
}

@Injectable()
export class FinanceRevenueService {
  constructor(private readonly database: DatabaseService) {}

  async walletRevenue(days: number): Promise<FinanceWalletRevenue> {
    const from = daysAgoKey(days - 1);
    const [rows, lastRunRows] = await Promise.all([
      this.database.db.execute<{ date: string; source: string; amount: string; volume_count: number }>(sql`
        SELECT date::text AS date, source, COALESCE(SUM(net_minor), 0)::text AS amount,
               COALESCE(SUM(volume_count), 0)::int AS volume_count
          FROM revenue_daily
         WHERE date >= ${from}
           AND source IN ('wallet_fees', 'conversion_fees', 'withdrawal_fees', 'bill_margins', 'studio_coin_revenue')
         GROUP BY date, source
         ORDER BY date
      `),
      this.database.db.select().from(reconciliationRuns).orderBy(desc(reconciliationRuns.startedAt)).limit(1),
    ]);

    const bySource = new Map<string, { amount: bigint; volume: number }>();
    const byDay = new Map<string, { amount: bigint; volume: number }>();
    for (const row of rows) {
      const source = bySource.get(row.source) ?? { amount: 0n, volume: 0 };
      source.amount += BigInt(row.amount);
      source.volume += toNumber(row.volume_count);
      bySource.set(row.source, source);
      const day = byDay.get(row.date) ?? { amount: 0n, volume: 0 };
      day.amount += BigInt(row.amount);
      day.volume += toNumber(row.volume_count);
      byDay.set(row.date, day);
    }

    const revenueBySource = WALLET_SOURCES.map((item) => ({
      source: item.source,
      label: item.label,
      amountMinor: (bySource.get(item.source)?.amount ?? 0n).toString(),
      volumeCount: bySource.get(item.source)?.volume ?? 0,
    }));
    const amount = (source: string) => bySource.get(source)?.amount ?? 0n;
    const total = WALLET_SOURCES.reduce((sum, item) => sum + amount(item.source), 0n);
    const daily = dayKeys(days).map((date) => ({
      date,
      amountMinor: (byDay.get(date)?.amount ?? 0n).toString(),
      volumeCount: byDay.get(date)?.volume ?? 0,
    }));
    const lastRun = lastRunRows[0];
    return {
      kpis: {
        walletFeesMinor: amount('wallet_fees').toString(),
        conversionFeesMinor: amount('conversion_fees').toString(),
        withdrawalFeesMinor: amount('withdrawal_fees').toString(),
        billMarginsMinor: amount('bill_margins').toString(),
        studioCoinRevenueMinor: amount('studio_coin_revenue').toString(),
        totalRevenueMinor: total.toString(),
      },
      revenueBySource,
      daily,
      reconciliation: {
        lastRunAt: lastRun?.startedAt.toISOString() ?? null,
        status: lastRun?.status ?? null,
        mismatches: lastRun?.mismatches ?? 0,
        walletsChecked: lastRun?.walletsChecked ?? 0,
      },
    };
  }

  async billRevenue(days: number): Promise<FinanceBillRevenue> {
    const fromDate = startOfUtcDay(new Date());
    fromDate.setUTCDate(fromDate.getUTCDate() - (days - 1));
    const [dailyRows, providerRows, serviceRows] = await Promise.all([
      this.database.db.execute<{ date: string; revenue: string; gross: string; volume_count: number }>(sql`
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
               COALESCE(SUM(fee_minor), 0)::text AS revenue,
               COALESCE(SUM(amount_minor), 0)::text AS gross,
               count(*)::int AS volume_count
          FROM bill_payments
         WHERE status = 'successful' AND created_at >= ${fromDate.toISOString()}
         GROUP BY 1 ORDER BY 1
      `),
      this.database.db.execute<{
        provider: string;
        bill_count: number;
        gross: string;
        revenue: string;
        success_count: number;
      }>(sql`
        SELECT provider, count(*)::int AS bill_count,
               COALESCE(SUM(amount_minor) FILTER (WHERE status = 'successful'), 0)::text AS gross,
               COALESCE(SUM(fee_minor) FILTER (WHERE status = 'successful'), 0)::text AS revenue,
               count(*) FILTER (WHERE status = 'successful')::int AS success_count
          FROM bill_payments
         WHERE created_at >= ${fromDate.toISOString()}
         GROUP BY provider ORDER BY revenue DESC
      `),
      this.database.db.execute<{ service: string; bill_count: number; amount: string; revenue: string }>(sql`
        SELECT service, count(*)::int AS bill_count,
               COALESCE(SUM(amount_minor), 0)::text AS amount,
               COALESCE(SUM(fee_minor), 0)::text AS revenue
          FROM bill_payments
         WHERE status = 'successful' AND created_at >= ${fromDate.toISOString()}
         GROUP BY service ORDER BY revenue DESC
      `),
    ]);

    const byDay = new Map(dailyRows.map((row) => [row.date, row]));
    const daily = dayKeys(days).map((date) => {
      const row = byDay.get(date);
      const revenue = BigInt(row?.revenue ?? '0');
      const margin = (revenue * 60n) / 100n;
      return {
        date,
        revenueMinor: revenue.toString(),
        marginMinor: margin.toString(),
        volumeCount: toNumber(row?.volume_count),
        grossMinor: row?.gross ?? '0',
      };
    });
    const providerMargins = providerRows.map((row) => {
      const revenue = BigInt(row.revenue);
      return {
        provider: row.provider,
        billCount: toNumber(row.bill_count),
        grossMinor: row.gross,
        revenueMinor: row.revenue,
        marginMinor: ((revenue * 60n) / 100n).toString(),
        successRate: percentage(toNumber(row.success_count), toNumber(row.bill_count)),
      };
    });
    const topServices = serviceRows.map((row) => ({
      service: row.service,
      billCount: toNumber(row.bill_count),
      amountMinor: row.amount,
      revenueMinor: row.revenue,
    }));
    const totalRevenue = daily.reduce((sum, row) => sum + BigInt(row.revenueMinor), 0n);
    const totalMargin = daily.reduce((sum, row) => sum + BigInt(row.marginMinor), 0n);
    const totalGross = daily.reduce((sum, row) => sum + BigInt(row.grossMinor), 0n);
    const volumeCount = daily.reduce((sum, row) => sum + row.volumeCount, 0);
    const totalBills = providerRows.reduce((sum, row) => sum + toNumber(row.bill_count), 0);
    return {
      kpis: {
        billRevenueMinor: totalRevenue.toString(),
        providerMarginMinor: totalMargin.toString(),
        volumeCount,
        grossValueMinor: totalGross.toString(),
        successRate: percentage(volumeCount, totalBills),
      },
      daily,
      providerMargins,
      topServices,
    };
  }

  async listFeeRules() {
    const rows = await this.database.db
      .select()
      .from(feeRules)
      .where(inArray(feeRules.category, ['wallet', 'bills', 'bill_payments', 'withdrawal', 'withdrawals']))
      .orderBy(feeRules.category, feeRules.name);
    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      category: row.category,
      coinAmount: row.coinAmount?.toString() ?? null,
      amountMinor: row.amountMinor?.toString() ?? null,
      ratePercent: row.ratePercent,
      currency: row.currency,
      description: row.description,
      isActive: row.isActive,
    }));
  }

  async studioPricingRules() {
    const rows = await this.database.db
      .select()
      .from(feeRules)
      .where(inArray(feeRules.category, ['studio', 'distribution']))
      .orderBy(feeRules.category, feeRules.id);
    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      category: row.category,
      coinAmount: row.coinAmount?.toString() ?? null,
      amountMinor: row.amountMinor?.toString() ?? null,
      ratePercent: row.ratePercent,
      currency: row.currency,
      description: row.description,
      isActive: row.isActive,
    }));
  }

  async mixhivePricingRules() {
    const rows = await this.database.db
      .select()
      .from(feeRules)
      .where(eq(feeRules.category, 'mixhive'))
      .orderBy(feeRules.id);
    return rows.map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      category: row.category,
      coinAmount: row.coinAmount?.toString() ?? null,
      amountMinor: row.amountMinor?.toString() ?? null,
      ratePercent: row.ratePercent,
      currency: row.currency,
      description: row.description,
      isActive: row.isActive,
    }));
  }

  async updateMixhiveRule(key: string, input: { ratePercent?: string; amountMinor?: string }) {
    const rows = await this.database.db.select().from(feeRules).where(eq(feeRules.key, key)).limit(1);
    const existing = rows[0];
    if (!existing || existing.category !== 'mixhive') return null;
    const changes: { ratePercent?: string; amountMinor?: bigint; updatedAt: Date } = { updatedAt: new Date() };
    if (input.ratePercent !== undefined) {
      if (existing.ratePercent === null) return null;
      changes.ratePercent = input.ratePercent;
    }
    if (input.amountMinor !== undefined) {
      if (existing.amountMinor === null) return null;
      changes.amountMinor = BigInt(input.amountMinor);
    }
    const updated = await this.database.db.update(feeRules).set(changes).where(eq(feeRules.id, existing.id)).returning();
    const row = updated[0];
    if (!row) return null;
    return {
      before: {
        key: existing.key,
        ratePercent: existing.ratePercent,
        amountMinor: existing.amountMinor?.toString() ?? null,
      },
      fee: {
        id: row.id,
        key: row.key,
        name: row.name,
        category: row.category,
        coinAmount: row.coinAmount?.toString() ?? null,
        amountMinor: row.amountMinor?.toString() ?? null,
        ratePercent: row.ratePercent,
        currency: row.currency,
        description: row.description,
        isActive: row.isActive,
      },
    };
  }

  async updateCoinPrice(key: string, coinAmount: bigint) {
    if (coinAmount <= 0n) throw new Error('Coin price must be greater than zero');
    const rows = await this.database.db.select().from(feeRules).where(eq(feeRules.key, key)).limit(1);
    const existing = rows[0];
    if (!existing || existing.category !== 'studio' || existing.coinAmount === null) {
      return null;
    }
    const updated = await this.database.db
      .update(feeRules)
      .set({ coinAmount, updatedAt: new Date() })
      .where(eq(feeRules.id, existing.id))
      .returning();
    const row = updated[0];
    if (!row) return null;
    return {
      before: { key: existing.key, coinAmount: existing.coinAmount.toString() },
      fee: {
        id: row.id,
        key: row.key,
        name: row.name,
        category: row.category,
        coinAmount: row.coinAmount?.toString() ?? null,
        amountMinor: row.amountMinor?.toString() ?? null,
        ratePercent: row.ratePercent,
        currency: row.currency,
        description: row.description,
        isActive: row.isActive,
      },
    };
  }

  async listReconciliation(page: number, pageSize: number) {
    const [totalRows, rows] = await Promise.all([
      this.database.db.select({ value: count() }).from(reconciliationRuns),
      this.database.db
        .select()
        .from(reconciliationRuns)
        .orderBy(desc(reconciliationRuns.startedAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => ({
        id: row.id,
        periodStart: row.periodStart,
        periodEnd: row.periodEnd,
        status: row.status,
        walletsChecked: row.walletsChecked,
        mismatches: row.mismatches,
        details: row.details,
        startedAt: row.startedAt.toISOString(),
        finishedAt: row.finishedAt?.toISOString() ?? null,
      })),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }
}
