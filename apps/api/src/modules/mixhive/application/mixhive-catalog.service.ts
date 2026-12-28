import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, ilike, mixhiveJobs, mixhivePresets, mixes, or, sql, users, uuidv7, type SQL } from '@vocalhive/db';
import type { MixhiveJobsQuery, MixhivePresetCreate, MixhivePresetUpdate } from '@vocalhive/contracts';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './mixhive-query.js';

/** Mixhive overview, processing jobs, presets and reports. */
@Injectable()
export class MixhiveCatalogService {
  constructor(private readonly database: DatabaseService) {}

  private mapJob(job: typeof mixhiveJobs.$inferSelect) {
    return {
      id: job.id,
      type: job.type,
      referenceId: job.referenceId,
      status: job.status,
      attempts: job.attempts,
      error: job.error,
      result: job.result,
      startedAt: isoText(job.startedAt),
      completedAt: isoText(job.completedAt),
      createdAt: job.createdAt.toISOString(),
      updatedAt: job.updatedAt.toISOString(),
    };
  }

  private mapPreset(preset: typeof mixhivePresets.$inferSelect) {
    return {
      id: preset.id,
      key: preset.key,
      name: preset.name,
      description: preset.description,
      params: preset.params,
      isActive: preset.isActive,
      sortOrder: preset.sortOrder,
      createdAt: preset.createdAt.toISOString(),
      updatedAt: preset.updatedAt.toISOString(),
    };
  }

  async overview() {
    const db = this.database.db;
    const rows = await db.execute<{
      djs: number;
      pending_applications: number;
      bookings: number;
      active_bookings: number;
      live_shows: number;
      live_battles: number;
      published_courses: number;
      active_products: number;
      open_rescue: number;
      queued_jobs: number;
      failed_jobs: number;
      booking_value_minor: string;
      order_value_minor: string;
      active_presets: number;
      mixes: number;
    }>(sql`
      SELECT
        (SELECT count(*) FROM dj_profiles WHERE deleted_at IS NULL)::int AS djs,
        (SELECT count(*) FROM dj_applications WHERE deleted_at IS NULL AND status IN ('submitted','under_review','more_info_required'))::int AS pending_applications,
        (SELECT count(*) FROM bookings WHERE deleted_at IS NULL)::int AS bookings,
        (SELECT count(*) FROM bookings WHERE deleted_at IS NULL AND status IN ('paid','confirmed','in_progress'))::int AS active_bookings,
        (SELECT count(*) FROM dj_shows WHERE status = 'live')::int AS live_shows,
        (SELECT count(*) FROM battles WHERE status = 'live')::int AS live_battles,
        (SELECT count(*) FROM courses WHERE status = 'published')::int AS published_courses,
        (SELECT count(*) FROM products WHERE deleted_at IS NULL AND status = 'active')::int AS active_products,
        (SELECT count(*) FROM rescue_requests WHERE status IN ('submitted','matching','assigned'))::int AS open_rescue,
        (SELECT count(*) FROM mixhive_jobs WHERE status IN ('queued','processing'))::int AS queued_jobs,
        (SELECT count(*) FROM mixhive_jobs WHERE status = 'failed')::int AS failed_jobs,
        (SELECT COALESCE(sum(amount_minor), 0)::text FROM bookings WHERE deleted_at IS NULL AND status NOT IN ('cancelled','declined','expired')) AS booking_value_minor,
        (SELECT COALESCE(sum(total_minor), 0)::text FROM orders WHERE status NOT IN ('cancelled','refunded')) AS order_value_minor,
        (SELECT count(*) FROM mixhive_presets WHERE is_active = true)::int AS active_presets,
        (SELECT count(*) FROM mixes)::int AS mixes
    `);
    const kpi = rows[0];
    const [recentJobRows, recentMixRows] = await Promise.all([
      db.select().from(mixhiveJobs).orderBy(desc(mixhiveJobs.createdAt)).limit(5),
      db
        .select({ mix: mixes, ownerName: users.fullName })
        .from(mixes)
        .innerJoin(users, eq(mixes.userId, users.id))
        .orderBy(desc(mixes.createdAt))
        .limit(5),
    ]);
    return {
      kpis: {
        djs: toNumber(kpi?.djs),
        pendingApplications: toNumber(kpi?.pending_applications),
        bookings: toNumber(kpi?.bookings),
        activeBookings: toNumber(kpi?.active_bookings),
        liveShows: toNumber(kpi?.live_shows),
        liveBattles: toNumber(kpi?.live_battles),
        publishedCourses: toNumber(kpi?.published_courses),
        activeProducts: toNumber(kpi?.active_products),
        openRescue: toNumber(kpi?.open_rescue),
        queuedJobs: toNumber(kpi?.queued_jobs),
        failedJobs: toNumber(kpi?.failed_jobs),
        bookingValueMinor: kpi?.booking_value_minor ?? '0',
        orderValueMinor: kpi?.order_value_minor ?? '0',
        activePresets: toNumber(kpi?.active_presets),
        mixes: toNumber(kpi?.mixes),
      },
      recentJobs: recentJobRows.map((job) => this.mapJob(job)),
      recentMixes: recentMixRows.map(({ mix, ownerName }) => ({
        id: mix.id,
        ownerName,
        title: mix.title,
        genre: mix.genre,
        durationSeconds: mix.durationSeconds,
        audioUrl: mix.audioUrl,
        coverUrl: mix.coverUrl,
        status: mix.status,
        createdAt: mix.createdAt.toISOString(),
      })),
    };
  }

  async listJobs(query: MixhiveJobsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(mixhiveJobs.status, query.status));
    if (query.type) filters.push(eq(mixhiveJobs.type, query.type));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(mixhiveJobs.type, pattern),
        ilike(mixhiveJobs.error, pattern),
        sql`${mixhiveJobs.referenceId}::text ILIKE ${pattern}`,
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(mixhiveJobs).where(where),
      db
        .select()
        .from(mixhiveJobs)
        .where(where)
        .orderBy(desc(mixhiveJobs.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((job) => this.mapJob(job)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async jobAction(id: string, action: 'retry' | 'cancel', reason: string) {
    const db = this.database.db;
    const rows = await db.select().from(mixhiveJobs).where(eq(mixhiveJobs.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Processing job not found', 404);
    const now = new Date();
    const changes: Partial<typeof mixhiveJobs.$inferInsert> = { updatedAt: now };
    if (action === 'retry') {
      if (!['failed', 'cancelled'].includes(existing.status)) {
        throw new KernelError('INVALID_STATE', 'Only failed or cancelled jobs can be retried', 409);
      }
      changes.status = 'queued';
      changes.error = null;
      changes.startedAt = null;
      changes.completedAt = null;
      changes.attempts = existing.attempts + 1;
      changes.result = { ...(existing.result ?? {}), retryReason: reason };
    } else {
      if (!['queued', 'processing'].includes(existing.status)) {
        throw new KernelError('INVALID_STATE', 'Only queued or processing jobs can be cancelled', 409);
      }
      changes.status = 'cancelled';
      changes.error = reason;
      changes.completedAt = now;
    }
    const updated = await db.update(mixhiveJobs).set(changes).where(eq(mixhiveJobs.id, id)).returning();
    const job = updated[0];
    if (!job) throw new KernelError('UNKNOWN', 'Could not update job', 500);
    return { before: { status: existing.status, note: reason }, job: this.mapJob(job) };
  }

  async listPresets() {
    const rows = await this.database.db
      .select()
      .from(mixhivePresets)
      .orderBy(mixhivePresets.sortOrder, mixhivePresets.name);
    return { items: rows.map((preset) => this.mapPreset(preset)) };
  }

  async createPreset(input: MixhivePresetCreate) {
    const db = this.database.db;
    const existing = await db.select({ id: mixhivePresets.id }).from(mixhivePresets).where(eq(mixhivePresets.key, input.key)).limit(1);
    if (existing[0]) throw new KernelError('CONFLICT', 'A preset with this key already exists', 409);
    const inserted = await db
      .insert(mixhivePresets)
      .values({
        id: uuidv7(),
        key: input.key,
        name: input.name,
        description: input.description ?? null,
        params: input.params ?? {},
        isActive: input.isActive,
        sortOrder: input.sortOrder,
      })
      .returning();
    const preset = inserted[0];
    if (!preset) throw new KernelError('UNKNOWN', 'Could not create preset', 500);
    return { before: { note: input.reason }, preset: this.mapPreset(preset) };
  }

  async updatePreset(id: string, input: MixhivePresetUpdate) {
    const db = this.database.db;
    const rows = await db.select().from(mixhivePresets).where(eq(mixhivePresets.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Preset not found', 404);
    const changes: Partial<typeof mixhivePresets.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) changes.name = input.name;
    if (input.description !== undefined) changes.description = input.description;
    if (input.params !== undefined) changes.params = input.params;
    if (input.isActive !== undefined) changes.isActive = input.isActive;
    if (input.sortOrder !== undefined) changes.sortOrder = input.sortOrder;
    const updated = await db.update(mixhivePresets).set(changes).where(eq(mixhivePresets.id, id)).returning();
    const preset = updated[0];
    if (!preset) throw new KernelError('UNKNOWN', 'Could not update preset', 500);
    return { before: { name: existing.name, isActive: existing.isActive, note: input.reason }, preset: this.mapPreset(preset) };
  }

  async reports() {
    const db = this.database.db;
    const [bookingRows, orderRows, academyRows, rescueRows, topDjRows] = await Promise.all([
      db.execute<{ status: string; count: number; amount_minor: string }>(sql`
        SELECT status, count(*)::int AS count, COALESCE(sum(amount_minor), 0)::text AS amount_minor
          FROM bookings WHERE deleted_at IS NULL GROUP BY status ORDER BY status
      `),
      db.execute<{ status: string; count: number; total_minor: string }>(sql`
        SELECT status, count(*)::int AS count, COALESCE(sum(total_minor), 0)::text AS total_minor
          FROM orders GROUP BY status ORDER BY status
      `),
      db.execute<{ enrollments: number; completed: number; certificates_valid: number; quiz_attempts: number }>(sql`
        SELECT
          (SELECT count(*) FROM enrollments)::int AS enrollments,
          (SELECT count(*) FROM enrollments WHERE status = 'completed')::int AS completed,
          (SELECT count(*) FROM certificates WHERE status = 'valid')::int AS certificates_valid,
          (SELECT count(*) FROM quiz_attempts)::int AS quiz_attempts
      `),
      db.execute<{ status: string; count: number }>(sql`
        SELECT status, count(*)::int AS count FROM rescue_requests GROUP BY status ORDER BY status
      `),
      db.execute<{ stage_name: string; bookings: number; completed: number; value_minor: string }>(sql`
        SELECT p.stage_name, count(b.id)::int AS bookings,
               count(*) FILTER (WHERE b.status = 'completed')::int AS completed,
               COALESCE(sum(CASE WHEN b.status = 'completed' THEN b.amount_minor ELSE 0 END), 0)::text AS value_minor
          FROM dj_profiles p
          LEFT JOIN bookings b ON b.dj_id = p.id AND b.deleted_at IS NULL
         WHERE p.deleted_at IS NULL
         GROUP BY p.id, p.stage_name
         ORDER BY bookings DESC, p.stage_name
         LIMIT 10
      `),
    ]);
    const academy = academyRows[0];
    return {
      bookingsByStatus: bookingRows.map((row) => ({ status: row.status, count: Number(row.count), amountMinor: row.amount_minor })),
      ordersByStatus: orderRows.map((row) => ({ status: row.status, count: Number(row.count), totalMinor: row.total_minor })),
      academy: {
        enrollments: toNumber(academy?.enrollments),
        completed: toNumber(academy?.completed),
        certificatesValid: toNumber(academy?.certificates_valid),
        quizAttempts: toNumber(academy?.quiz_attempts),
      },
      rescueByStatus: rescueRows.map((row) => ({ status: row.status, count: Number(row.count) })),
      topDjs: topDjRows.map((row) => ({
        stageName: row.stage_name,
        bookings: Number(row.bookings),
        completed: Number(row.completed),
        valueMinor: row.value_minor,
      })),
    };
  }
}
