import { sql, uuidv7, type Database } from '@vocalhive/db';

export interface ContentJobLogger {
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
 * Mock provider polling job (build.md Phase 10: studio.provider-poll).
 * Completes queued or processing generations and music videos with deterministic mock outputs.
 */
export async function runStudioProviderPoll(
  db: Database,
  logger: ContentJobLogger,
): Promise<{ generations: number; videos: number }> {
  const started = Date.now();
  const generations = await db.execute<{ id: string; reference: string; status: string; feature_type: string }>(sql`
    SELECT id, reference, status, feature_type
      FROM vocal_studio_generations
     WHERE status IN ('validating', 'queued', 'generating', 'processing_audio', 'preparing_results')
     ORDER BY created_at ASC
     LIMIT 50
  `);
  for (const generation of generations) {
    const duration = generation.feature_type === 'lyrics' ? 0 : 120 + (generation.reference.length % 60);
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE vocal_studio_generations
           SET status = 'completed',
               result_url = ${`studio/generations/${generation.reference}.mp3`},
               duration_seconds = COALESCE(duration_seconds, ${duration}),
               error_message = NULL,
               started_at = COALESCE(started_at, now()),
               completed_at = now(),
               updated_at = now()
         WHERE id = ${generation.id}::uuid
      `);
      await tx.execute(sql`
        INSERT INTO generation_events (id, generation_id, from_status, to_status, message, metadata, created_at)
        VALUES (${uuidv7()}::uuid, ${generation.id}::uuid, ${generation.status}, 'completed',
                'Mock provider poll completed the generation', ${JSON.stringify({ source: 'studio.provider-poll' })}::jsonb, now())
      `);
    });
  }

  const videos = await db.execute<{ id: string; reference: string }>(sql`
    SELECT id, reference
      FROM music_videos
     WHERE deleted_at IS NULL AND status IN ('queued', 'processing')
     ORDER BY created_at ASC
     LIMIT 50
  `);
  for (const video of videos) {
    const duration = 150 + (video.reference.length % 60);
    await db.execute(sql`
      UPDATE music_videos
         SET status = 'completed',
             output_url = ${`studio/music-videos/${video.reference}.mp4`},
             duration_seconds = COALESCE(duration_seconds, ${duration}),
             error_message = NULL,
             updated_at = now()
       WHERE id = ${video.id}::uuid
    `);
  }

  const result = { generations: generations.length, videos: videos.length };
  logger.info({ ...result, durationMs: Date.now() - started }, 'Studio provider poll finished');
  return result;
}

/**
 * Distribution status sync job (build.md Phase 10: distribution.status-sync).
 * Completes pending deliveries, marks releases live when every store is delivered,
 * and moves submitted releases into review.
 */
export async function runDistributionStatusSync(
  db: Database,
  logger: ContentJobLogger,
): Promise<{ deliveries: number; liveReleases: number; inReview: number }> {
  const started = Date.now();
  const deliveries = await db.execute<{
    id: string;
    release_id: string;
    store_id: string;
    store_key: string;
    store_name: string;
    attempt: number;
  }>(sql`
    SELECT d.id, d.release_id, d.store_id, s.key AS store_key, s.name AS store_name, d.attempt
      FROM distribution_deliveries d
      JOIN distribution_stores s ON s.id = d.store_id
      JOIN releases r ON r.id = d.release_id
     WHERE d.status IN ('pending', 'processing') AND r.deleted_at IS NULL
     ORDER BY d.created_at ASC
     LIMIT 100
  `);
  let liveReleases = 0;
  for (const delivery of deliveries) {
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        UPDATE distribution_deliveries
           SET status = 'delivered',
               provider_ref = ${`mock-${delivery.store_key}-${delivery.attempt}`},
               error = NULL,
               started_at = COALESCE(started_at, now()),
               finished_at = now()
         WHERE id = ${delivery.id}::uuid
      `);
      await tx.execute(sql`
        INSERT INTO release_platforms (id, release_id, store_id, status, delivered_at)
        VALUES (${uuidv7()}::uuid, ${delivery.release_id}::uuid, ${delivery.store_id}::uuid, 'delivered', now())
        ON CONFLICT (release_id, store_id) DO UPDATE
          SET status = 'delivered', delivered_at = now(), error = NULL
      `);
      const remaining = await tx.execute<{ count: number }>(sql`
        SELECT count(*)::int AS count FROM release_platforms
         WHERE release_id = ${delivery.release_id}::uuid AND status <> 'delivered'
      `);
      const releaseRows = await tx.execute<{ status: string }>(sql`
        SELECT status FROM releases WHERE id = ${delivery.release_id}::uuid FOR UPDATE
      `);
      const releaseStatus = releaseRows[0]?.status;
      if (toNumber(remaining[0]?.count) === 0 && releaseStatus && ['approved', 'delivering'].includes(releaseStatus)) {
        await tx.execute(sql`
          UPDATE releases SET status = 'live', live_at = now(), updated_at = now()
           WHERE id = ${delivery.release_id}::uuid
        `);
        await tx.execute(sql`
          INSERT INTO distribution_status_events (id, release_id, from_status, to_status, note, actor_type, created_at)
          VALUES (${uuidv7()}::uuid, ${delivery.release_id}::uuid, ${releaseStatus}, 'live',
                  'All store deliveries completed by status sync', 'system', now())
        `);
        liveReleases += 1;
      } else if (releaseStatus === 'approved') {
        await tx.execute(sql`
          UPDATE releases SET status = 'delivering', updated_at = now()
           WHERE id = ${delivery.release_id}::uuid
        `);
        await tx.execute(sql`
          INSERT INTO distribution_status_events (id, release_id, from_status, to_status, note, actor_type, created_at)
          VALUES (${uuidv7()}::uuid, ${delivery.release_id}::uuid, 'approved', 'delivering',
                  ${`Store delivery synced for ${delivery.store_name}`}, 'system', now())
        `);
      }
    });
  }

  const submitted = await db.execute<{ id: string }>(sql`
    UPDATE releases
       SET status = 'in_review', updated_at = now()
     WHERE status = 'submitted' AND deleted_at IS NULL
     RETURNING id
  `);
  for (const release of submitted) {
    await db.execute(sql`
      INSERT INTO distribution_status_events (id, release_id, from_status, to_status, note, actor_type, created_at)
      VALUES (${uuidv7()}::uuid, ${release.id}::uuid, 'submitted', 'in_review',
              'Moved to review by status sync', 'system', now())
    `);
  }

  const result = { deliveries: deliveries.length, liveReleases, inReview: submitted.length };
  logger.info({ ...result, durationMs: Date.now() - started }, 'Distribution status sync finished');
  return result;
}

/**
 * Distribution analytics sync job (build.md Phase 10: distribution.analytics-sync).
 * Upserts daily distribution stream metrics per platform from royalty statements.
 */
export async function runDistributionAnalyticsSync(
  db: Database,
  logger: ContentJobLogger,
): Promise<{ date: string; rows: number }> {
  const started = Date.now();
  const today = dateKey(new Date());
  const rows = await db.execute<{ platform: string; streams: string }>(sql`
    SELECT COALESCE(platform, 'all') AS platform, COALESCE(SUM(streams), 0)::text AS streams
      FROM royalty_statements
     GROUP BY COALESCE(platform, 'all')
     ORDER BY platform
  `);
  const metrics = rows.length > 0 ? rows : [{ platform: 'all', streams: '0' }];
  for (const row of metrics) {
    await db.execute(sql`
      INSERT INTO daily_metrics (id, date, metric_key, dimension, value, created_at, updated_at)
      VALUES (${uuidv7()}::uuid, ${today}::date, 'distribution_streams', ${row.platform}, ${row.streams}::numeric, now(), now())
      ON CONFLICT (date, metric_key, dimension) DO UPDATE
        SET value = excluded.value, updated_at = now()
    `);
  }
  const result = { date: today, rows: metrics.length };
  logger.info({ ...result, durationMs: Date.now() - started }, 'Distribution analytics sync finished');
  return result;
}

/**
 * Distribution royalty sync job (build.md Phase 10: distribution.royalty-sync).
 * Creates or updates monthly royalty statements per release and delivered store,
 * using the distribution.royalty_per_stream fee rule.
 */
export async function runDistributionRoyaltySync(
  db: Database,
  logger: ContentJobLogger,
): Promise<{ statements: number; periodStart: string; periodEnd: string; rateMinor: string }> {
  const started = Date.now();
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  const periodStart = dateKey(start);
  const periodEnd = dateKey(end);
  const feeRows = await db.execute<{ amount_minor: string }>(sql`
    SELECT COALESCE(amount_minor, 0)::text AS amount_minor
      FROM fee_rules
     WHERE key = 'distribution.royalty_per_stream' AND is_active = true
     LIMIT 1
  `);
  const rateMinor = BigInt(feeRows[0]?.amount_minor ?? '100');

  const rows = await db.execute<{
    release_id: string;
    user_id: string;
    platform: string;
    streams: string;
  }>(sql`
    SELECT r.id AS release_id, r.user_id, s.name AS platform,
           (COALESCE(SUM(t.stream_count), 0)::bigint / GREATEST(COUNT(DISTINCT rp.store_id), 1)::bigint)::text AS streams
      FROM releases r
      JOIN release_platforms rp ON rp.release_id = r.id AND rp.status = 'delivered'
      JOIN distribution_stores s ON s.id = rp.store_id
      JOIN release_tracks rt ON rt.release_id = r.id
      JOIN tracks t ON t.id = rt.track_id AND t.deleted_at IS NULL
     WHERE r.deleted_at IS NULL AND r.status IN ('live', 'approved', 'delivering')
     GROUP BY r.id, r.user_id, s.name
     ORDER BY r.id, s.name
  `);

  for (const row of rows) {
    const streams = BigInt(row.streams || '0');
    const gross = streams * rateMinor;
    const existing = await db.execute<{ id: string }>(sql`
      SELECT id FROM royalty_statements
       WHERE user_id = ${row.user_id}::uuid AND release_id = ${row.release_id}::uuid
         AND platform = ${row.platform} AND period_start = ${periodStart}::date AND period_end = ${periodEnd}::date
       LIMIT 1
    `);
    if (existing[0]) {
      await db.execute(sql`
        UPDATE royalty_statements
           SET streams = ${streams.toString()}::bigint,
               gross_minor = ${gross.toString()}::bigint,
               deductions_minor = 0,
               net_minor = ${gross.toString()}::bigint
         WHERE id = ${existing[0].id}::uuid
      `);
    } else {
      await db.execute(sql`
        INSERT INTO royalty_statements
          (id, user_id, release_id, period_start, period_end, platform, streams, gross_minor, deductions_minor, net_minor, currency, status, created_at)
        VALUES
          (${uuidv7()}::uuid, ${row.user_id}::uuid, ${row.release_id}::uuid, ${periodStart}::date, ${periodEnd}::date,
           ${row.platform}, ${streams.toString()}::bigint, ${gross.toString()}::bigint, 0, ${gross.toString()}::bigint,
           'NGN', 'pending', now())
      `);
    }
  }

  const result = { statements: rows.length, periodStart, periodEnd, rateMinor: rateMinor.toString() };
  logger.info({ ...result, durationMs: Date.now() - started }, 'Distribution royalty sync finished');
  return result;
}
