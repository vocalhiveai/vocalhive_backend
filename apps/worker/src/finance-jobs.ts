import { sql, uuidv7, type Database } from '@vocalhive/db';

export interface FinanceJobLogger {
  info(details: Record<string, unknown>, message: string): void;
  warn(details: Record<string, unknown>, message: string): void;
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Wallet reconciliation / ledger invariant job (build.md Phase 9: finance.reconciliation, finance.ledger-check).
 * Checks that every journal sums to zero, every wallet projection equals its ledger sum,
 * and coin wallets are never negative. Each run is stored in reconciliation_runs.
 */
export async function runFinanceCheck(
  db: Database,
  logger: FinanceJobLogger,
  kind: 'reconciliation' | 'ledger_check',
): Promise<{ status: string; walletsChecked: number; mismatches: number; runId: string | null }> {
  const started = Date.now();
  const [unbalanced, drifted, negativeCoins, walletCount] = await Promise.all([
    db.execute<{ journal_id: string; total: string; entries: string }>(sql`
      SELECT journal_id, sum(amount_minor)::text AS total, count(*)::text AS entries
        FROM ledger_entries GROUP BY journal_id HAVING sum(amount_minor) <> 0 LIMIT 50
    `),
    db.execute<{ id: string; wallet_code: string; kind: string; balance: string; ledger_balance: string }>(sql`
      SELECT w.id, w.wallet_code, w.kind, w.balance_minor::text AS balance,
             COALESCE(sum(e.amount_minor), 0)::text AS ledger_balance
        FROM wallets w LEFT JOIN ledger_entries e ON e.wallet_id = w.id
       GROUP BY w.id, w.wallet_code, w.kind, w.balance_minor
      HAVING COALESCE(sum(e.amount_minor), 0) <> w.balance_minor LIMIT 50
    `),
    db.execute<{ id: string; wallet_code: string; balance: string }>(sql`
      SELECT id, wallet_code, balance_minor::text AS balance FROM wallets
       WHERE kind = 'coin' AND balance_minor < 0 LIMIT 50
    `),
    db.execute<{ count: string }>(sql`SELECT count(*)::text AS count FROM wallets`),
  ]);
  const mismatches = unbalanced.length + drifted.length + negativeCoins.length;
  const walletsChecked = toNumber(walletCount[0]?.count);
  const end = new Date();
  const start = new Date(end.getTime() - 29 * 86_400_000);
  const status = mismatches === 0 ? 'completed' : 'failed';
  const details = {
    type: kind,
    source: 'worker',
    unbalancedJournals: unbalanced.map((row) => ({
      journalId: row.journal_id,
      totalMinor: row.total,
      entries: toNumber(row.entries),
    })),
    driftedWallets: drifted.map((row) => ({
      walletId: row.id,
      walletCode: row.wallet_code,
      kind: row.kind,
      balanceMinor: row.balance,
      ledgerBalanceMinor: row.ledger_balance,
    })),
    negativeCoinWallets: negativeCoins.map((row) => ({
      walletId: row.id,
      walletCode: row.wallet_code,
      balanceMinor: row.balance,
    })),
  };
  const inserted = await db.execute<{ id: string }>(sql`
    INSERT INTO reconciliation_runs
      (id, period_start, period_end, status, wallets_checked, mismatches, details, started_at, finished_at, created_at)
    VALUES
      (${uuidv7()}::uuid, ${dateKey(start)}::date, ${dateKey(end)}::date, ${status},
       ${walletsChecked}, ${mismatches}, ${JSON.stringify(details)}::jsonb, now(), now(), now())
    RETURNING id
  `);
  logger.info(
    { kind, status, walletsChecked, mismatches, durationMs: Date.now() - started },
    'Finance reconciliation job finished',
  );
  return { status, walletsChecked, mismatches, runId: inserted[0]?.id ?? null };
}

interface RevenueRow {
  date: string;
  source: string;
  currency: string;
  gross: string;
  net: string;
  volumeCount: number;
}

/**
 * Daily revenue rollups (build.md Phase 9). Builds revenue_daily rows from finance source tables
 * for the last `days` days and upserts them idempotently by (date, source, currency).
 */
export async function runRevenueDailyRollups(
  db: Database,
  logger: FinanceJobLogger,
  options: { days?: number } = {},
): Promise<{ days: number; rows: number }> {
  const started = Date.now();
  const days = Math.max(1, options.days ?? 30);
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));
  const sinceIso = since.toISOString();

  const [withdrawals, bills, walletFees] = await Promise.all([
    db.execute<{ day: string; gross: string; volume_count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             COALESCE(SUM(fee_minor), 0)::text AS gross, count(*)::int AS volume_count
        FROM withdrawals
       WHERE status = 'paid' AND created_at >= ${sinceIso}
       GROUP BY 1
    `),
    db.execute<{ day: string; gross: string; volume_count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             COALESCE(SUM(fee_minor), 0)::text AS gross, count(*)::int AS volume_count
        FROM bill_payments
       WHERE status = 'successful' AND created_at >= ${sinceIso}
       GROUP BY 1
    `),
    db.execute<{ day: string; source: string; gross: string; volume_count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             CASE WHEN type = 'conversion' THEN 'conversion_fees' ELSE 'wallet_fees' END AS source,
             COALESCE(SUM((metadata->>'feeMinor')::bigint), 0)::text AS gross,
             count(*)::int AS volume_count
        FROM wallet_transactions
       WHERE status = 'completed' AND created_at >= ${sinceIso}
         AND type IN ('transfer', 'conversion')
         AND metadata ? 'feeMinor'
       GROUP BY 1, 2
    `),
  ]);

  const rows: RevenueRow[] = [];
  for (const row of withdrawals) {
    rows.push({ date: row.day, source: 'withdrawal_fees', currency: 'NGN', gross: row.gross, net: row.gross, volumeCount: toNumber(row.volume_count) });
  }
  for (const row of bills) {
    rows.push({ date: row.day, source: 'bill_margins', currency: 'NGN', gross: row.gross, net: row.gross, volumeCount: toNumber(row.volume_count) });
  }
  for (const row of walletFees) {
    rows.push({ date: row.day, source: row.source, currency: 'NGN', gross: row.gross, net: row.gross, volumeCount: toNumber(row.volume_count) });
  }

  for (const row of rows) {
    await db.execute(sql`
      INSERT INTO revenue_daily (id, date, source, currency, gross_minor, fees_minor, net_minor, volume_count, created_at, updated_at)
      VALUES (${uuidv7()}::uuid, ${row.date}::date, ${row.source}, ${row.currency},
              ${row.gross}::bigint, 0, ${row.net}::bigint, ${row.volumeCount}, now(), now())
      ON CONFLICT (date, source, currency) DO UPDATE SET
        gross_minor = excluded.gross_minor,
        net_minor = excluded.net_minor,
        volume_count = excluded.volume_count,
        updated_at = now()
    `);
  }
  logger.info({ days, rows: rows.length, durationMs: Date.now() - started }, 'Revenue daily rollups finished');
  return { days, rows: rows.length };
}
