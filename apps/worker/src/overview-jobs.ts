import { sql, uuidv7, type Database } from '@vocalhive/db';

const DAY_MS = 86_400_000;

export interface RollupLogger {
  info(details: Record<string, unknown>, message: string): void;
  warn(details: Record<string, unknown>, message: string): void;
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface MetricRow {
  id: string;
  date: string;
  metricKey: string;
  dimension: string;
  value: string;
}

async function upsertMetrics(db: Database, rows: MetricRow[]): Promise<void> {
  const chunkSize = 400;
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    if (chunk.length === 0) continue;
    await db.execute(sql`
      INSERT INTO daily_metrics (id, date, metric_key, dimension, value, created_at, updated_at)
      VALUES ${sql.join(
        chunk.map(
          (row) =>
            sql`(${row.id}::uuid, ${row.date}::date, ${row.metricKey}, ${row.dimension}, ${row.value}::numeric, now(), now())`,
        ),
        sql`, `,
      )}
      ON CONFLICT (date, metric_key, dimension) DO UPDATE SET value = excluded.value, updated_at = now()
    `);
  }
}

/**
 * Compute daily_metrics rows for the last `days` days (build.md Phase 7: overview.rollups / analytics.rollups).
 * Uses only read queries on source tables and upserts idempotently by (date, metric_key, dimension).
 */
export async function runDailyRollups(
  db: Database,
  logger: RollupLogger,
  options: { days: number; scope: 'overview' | 'analytics' },
): Promise<{ days: number; rows: number; scope: string }> {
  const started = Date.now();
  const today = startOfUtcDay(new Date());
  const days = Math.max(1, options.days);
  const startDay = addDays(today, -(days - 1));
  const endExclusive = addDays(today, 1);
  const startStr = dateKey(startDay);

  const [
    userDayRows,
    revenueByDay,
    txByDay,
    creatorDayRows,
    livestreamByDay,
    coinFlowByDay,
    generationByDay,
    withdrawalByDay,
    activeByDay,
    regionRows,
    deviceRows,
    activityTypeRows,
  ] = await Promise.all([
    db.execute<{ day: string; count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
        FROM users WHERE deleted_at IS NULL AND created_at < ${endExclusive.toISOString()} GROUP BY 1
    `),
    db.execute<{ day: string; value: string }>(sql`
      SELECT date::text AS day, COALESCE(SUM(net_minor), 0)::text AS value
        FROM revenue_daily WHERE date >= ${startStr} AND date < ${dateKey(endExclusive)} GROUP BY date
    `),
    db.execute<{ day: string; count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
        FROM wallet_transactions WHERE status = 'completed' AND created_at >= ${startDay.toISOString()} AND created_at < ${endExclusive.toISOString()} GROUP BY 1
    `),
    db.execute<{ day: string; count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
        FROM creators WHERE deleted_at IS NULL AND status IN ('verified', 'active') AND created_at < ${endExclusive.toISOString()} GROUP BY 1
    `),
    db.execute<{ day: string; count: number }>(sql`
      SELECT to_char(started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
        FROM livestreams WHERE started_at >= ${startDay.toISOString()} AND started_at < ${endExclusive.toISOString()} GROUP BY 1
    `),
    db.execute<{ day: string; value: string }>(sql`
      SELECT to_char(wt.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             COALESCE(SUM(CASE WHEN wt.type = 'debit' THEN -wt.amount_minor ELSE wt.amount_minor END), 0)::text AS value
        FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id
       WHERE w.kind = 'coin' AND wt.status = 'completed' AND wt.created_at < ${endExclusive.toISOString()} GROUP BY 1
    `),
    db.execute<{ day: string; count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
        FROM vocal_studio_generations WHERE created_at >= ${startDay.toISOString()} AND created_at < ${endExclusive.toISOString()} GROUP BY 1
    `),
    db.execute<{ day: string; count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
        FROM withdrawals WHERE created_at >= ${startDay.toISOString()} AND created_at < ${endExclusive.toISOString()} GROUP BY 1
    `),
    db.execute<{ day: string; count: number }>(sql`
      SELECT to_char(last_active_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS count
        FROM users WHERE deleted_at IS NULL AND last_active_at >= ${startDay.toISOString()} AND last_active_at < ${endExclusive.toISOString()} GROUP BY 1
    `),
    db.execute<{ day: string; country: string; count: number }>(sql`
      SELECT to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             COALESCE(NULLIF(up.country, ''), 'Unknown') AS country,
             count(*)::int AS count
        FROM users u LEFT JOIN user_profiles up ON up.user_id = u.id
       WHERE u.deleted_at IS NULL AND u.created_at >= ${startDay.toISOString()} AND u.created_at < ${endExclusive.toISOString()}
       GROUP BY 1, 2
    `),
    db.execute<{ day: string; device: string; count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
             COALESCE(NULLIF(metadata->>'device', ''), 'unknown') AS device,
             count(*)::int AS count
        FROM activity_events WHERE created_at >= ${startDay.toISOString()} AND created_at < ${endExclusive.toISOString()}
       GROUP BY 1, 2
    `),
    db.execute<{ day: string; type: string; count: number }>(sql`
      SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, type, count(*)::int AS count
        FROM activity_events WHERE created_at >= ${startDay.toISOString()} AND created_at < ${endExclusive.toISOString()}
       GROUP BY 1, 2
    `),
  ]);

  const revenueMap = new Map(revenueByDay.map((row) => [row.day, toNumber(row.value)]));
  const txMap = new Map(txByDay.map((row) => [row.day, toNumber(row.count)]));
  const livestreamMap = new Map(livestreamByDay.map((row) => [row.day, toNumber(row.count)]));
  const generationMap = new Map(generationByDay.map((row) => [row.day, toNumber(row.count)]));
  const withdrawalMap = new Map(withdrawalByDay.map((row) => [row.day, toNumber(row.count)]));
  const activeMap = new Map(activeByDay.map((row) => [row.day, toNumber(row.count)]));

  const cumulativeFrom = (rows: Array<{ day: string; count: number }>) => {
    let base = 0;
    const inRange = new Map<string, number>();
    for (const row of rows) {
      if (row.day < startStr) base += toNumber(row.count);
      else inRange.set(row.day, toNumber(row.count));
    }
    return { base, inRange };
  };
  const buildCumulative = (rows: Array<{ day: string; count: number }>): Map<string, number> => {
    const { base, inRange } = cumulativeFrom(rows);
    let running = base;
    const result = new Map<string, number>();
    for (let offset = 0; offset < days; offset += 1) {
      const day = dateKey(addDays(startDay, offset));
      running += inRange.get(day) ?? 0;
      result.set(day, running);
    }
    return result;
  };

  const usersTotal = buildCumulative(userDayRows);
  const signupsByDay = new Map(userDayRows.map((row) => [row.day, toNumber(row.count)]));
  const creatorsActive = buildCumulative(creatorDayRows);

  const coinFlow = cumulativeFrom(coinFlowByDay.map((row) => ({ day: row.day, count: toNumber(row.value) })));
  let coinRunning = coinFlow.base;
  const coinBalanceByDay = new Map<string, number>();
  for (let offset = 0; offset < days; offset += 1) {
    const day = dateKey(addDays(startDay, offset));
    coinRunning += coinFlow.inRange.get(day) ?? 0;
    coinBalanceByDay.set(day, Math.max(0, coinRunning));
  }

  const rows: MetricRow[] = [];
  const push = (day: string, metricKey: string, value: number, dimension = '') => {
    rows.push({
      id: uuidv7(),
      date: day,
      metricKey,
      dimension,
      value: String(Math.round(value * 1_000_000) / 1_000_000),
    });
  };

  for (let offset = 0; offset < days; offset += 1) {
    const day = dateKey(addDays(startDay, offset));
    push(day, 'users_total', usersTotal.get(day) ?? 0);
    push(day, 'signups', signupsByDay.get(day) ?? 0);
    push(day, 'revenue_minor', revenueMap.get(day) ?? 0);
    push(day, 'transactions', txMap.get(day) ?? 0);
    push(day, 'creators_active', creatorsActive.get(day) ?? 0);
    push(day, 'livestreams_started', livestreamMap.get(day) ?? 0);
    push(day, 'coin_balance', coinBalanceByDay.get(day) ?? 0);
    push(day, 'studio_generations', generationMap.get(day) ?? 0);
    push(day, 'withdrawals_requested', withdrawalMap.get(day) ?? 0);
    push(day, 'active_users', activeMap.get(day) ?? 0);
  }
  for (const row of regionRows) push(row.day, 'signups', toNumber(row.count), row.country);
  for (const row of deviceRows) push(row.day, 'device_active', toNumber(row.count), row.device);
  for (const row of activityTypeRows) push(row.day, 'activity_events', toNumber(row.count), row.type);

  await upsertMetrics(db, rows);
  logger.info(
    { scope: options.scope, days, rows: rows.length, durationMs: Date.now() - started },
    'Overview daily rollups finished',
  );
  return { days, rows: rows.length, scope: options.scope };
}

/** Worker health check: record database and Redis reachability in system_checks. */
export async function runWorkerHealthCheck(
  db: Database,
  redis: { ping(): Promise<unknown> },
  logger: RollupLogger,
): Promise<{ database: string; redis: string }> {
  const results: Array<{ service: string; status: string; latencyMs: number; detail?: string }> = [];

  const dbStarted = process.hrtime.bigint();
  try {
    await db.execute(sql`SELECT 1`);
    results.push({
      service: 'database',
      status: 'up',
      latencyMs: Math.round(Number(process.hrtime.bigint() - dbStarted) / 1e6),
    });
  } catch (error) {
    results.push({
      service: 'database',
      status: 'down',
      latencyMs: Math.round(Number(process.hrtime.bigint() - dbStarted) / 1e6),
      detail: (error instanceof Error ? error.message : String(error)).slice(0, 300),
    });
  }

  const redisStarted = process.hrtime.bigint();
  try {
    await redis.ping();
    results.push({
      service: 'redis',
      status: 'up',
      latencyMs: Math.round(Number(process.hrtime.bigint() - redisStarted) / 1e6),
    });
  } catch (error) {
    results.push({
      service: 'redis',
      status: 'down',
      latencyMs: Math.round(Number(process.hrtime.bigint() - redisStarted) / 1e6),
      detail: (error instanceof Error ? error.message : String(error)).slice(0, 300),
    });
  }

  const checkedAt = new Date();
  try {
    await db.execute(sql`
      INSERT INTO system_checks (id, service, status, latency_ms, details, checked_at, created_at)
      VALUES ${sql.join(
        results.map(
          (row) =>
            sql`(${uuidv7()}::uuid, ${row.service}, ${row.status}, ${row.latencyMs}, ${JSON.stringify({ source: 'worker', ...(row.detail ? { detail: row.detail } : {}) })}::jsonb, ${checkedAt.toISOString()}, ${checkedAt.toISOString()})`,
        ),
        sql`, `,
      )}
    `);
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      'Could not store worker health check rows',
    );
  }

  logger.info(
    { database: results[0]?.status, redis: results[1]?.status },
    'Worker health check finished',
  );
  return { database: results[0]?.status ?? 'down', redis: results[1]?.status ?? 'down' };
}
