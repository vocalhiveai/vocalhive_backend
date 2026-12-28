import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  livestreamReports,
  livestreams,
  or,
  sql,
  userStatusHistory,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type { LivestreamReportsQuery, LivestreamsQuery } from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { EngagementEventsService } from './engagement-events.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './engagement-query.js';

type LivestreamRow = typeof livestreams.$inferSelect;
type UserRow = typeof users.$inferSelect;
type ReportRow = typeof livestreamReports.$inferSelect;

function mapStream(stream: LivestreamRow, host: Pick<UserRow, 'fullName' | 'handle' | 'status'>) {
  const end = stream.endedAt ?? new Date();
  const durationSeconds = stream.startedAt ? Math.max(0, Math.floor((end.getTime() - stream.startedAt.getTime()) / 1000)) : 0;
  return {
    id: stream.id,
    hostUserId: stream.hostUserId,
    hostName: host.fullName,
    hostHandle: host.handle,
    hostStatus: host.status,
    title: stream.title,
    description: stream.description,
    status: stream.status,
    scheduledAt: isoText(stream.scheduledAt),
    startedAt: isoText(stream.startedAt),
    endedAt: isoText(stream.endedAt),
    viewerCount: stream.viewerCount,
    peakViewers: stream.peakViewers,
    giftCoins: stream.giftCoins.toString(),
    playbackUrl: stream.playbackUrl,
    featured: stream.featured,
    durationSeconds,
    createdAt: stream.createdAt.toISOString(),
  };
}

function mapReport(report: ReportRow, streamTitle: string, hostName: string, reporterName: string | null) {
  return {
    id: report.id,
    livestreamId: report.livestreamId,
    streamTitle,
    hostName,
    reporterUserId: report.reporterUserId,
    reporterName,
    reason: report.reason,
    details: report.details,
    status: report.status,
    resolvedAt: isoText(report.resolvedAt),
    createdAt: report.createdAt.toISOString(),
  };
}

/** Livestream monitoring, schedules, history, reports and host controls (build.md Phase 12). */
@Injectable()
export class EngagementLivestreamsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly events: EngagementEventsService,
  ) {}

  async overview() {
    const rows = await this.database.db.execute<{
      live_streams: number;
      live_viewers: number;
      scheduled_streams: number;
      ended_30d: number;
      hours_streamed: string;
      gift_coins: string;
      open_reports: number;
      featured: number;
    }>(sql`
      SELECT
        (SELECT count(*) FROM livestreams WHERE status = 'live')::int AS live_streams,
        (SELECT COALESCE(sum(viewer_count), 0)::int FROM livestreams WHERE status = 'live') AS live_viewers,
        (SELECT count(*) FROM livestreams WHERE status = 'scheduled')::int AS scheduled_streams,
        (SELECT count(*) FROM livestreams WHERE status = 'ended' AND ended_at >= now() - interval '30 days')::int AS ended_30d,
        (SELECT COALESCE(round(sum(extract(epoch FROM (COALESCE(ended_at, now()) - started_at))) / 3600.0), 0)::text
          FROM livestreams
          WHERE started_at IS NOT NULL AND status IN ('live','ended')
            AND COALESCE(ended_at, now()) >= now() - interval '30 days') AS hours_streamed,
        (SELECT COALESCE(sum(gift_coins), 0)::text FROM livestreams) AS gift_coins,
        (SELECT count(*) FROM livestream_reports WHERE status = 'open')::int AS open_reports,
        (SELECT count(*) FROM livestreams WHERE featured = true)::int AS featured
    `);
    const kpi = rows[0];
    return {
      kpis: {
        liveStreams: toNumber(kpi?.live_streams),
        liveViewers: toNumber(kpi?.live_viewers),
        scheduledStreams: toNumber(kpi?.scheduled_streams),
        ended30d: toNumber(kpi?.ended_30d),
        hoursStreamed: kpi?.hours_streamed ?? '0',
        giftCoins: kpi?.gift_coins ?? '0',
        openReports: toNumber(kpi?.open_reports),
        featured: toNumber(kpi?.featured),
      },
    };
  }

  async list(query: LivestreamsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(livestreams.status, query.status));
    else if (query.view === 'live') filters.push(eq(livestreams.status, 'live'));
    else if (query.view === 'scheduled') filters.push(eq(livestreams.status, 'scheduled'));
    else if (query.view === 'history') filters.push(sql`${livestreams.status} IN ('ended','cancelled')`);
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(livestreams.title, pattern), ilike(users.fullName, pattern), ilike(users.handle, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const order = query.view === 'scheduled' ? asc(livestreams.scheduledAt) : desc(livestreams.startedAt);
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(livestreams).innerJoin(users, eq(livestreams.hostUserId, users.id)).where(where),
      db
        .select({ stream: livestreams, fullName: users.fullName, handle: users.handle, hostStatus: users.status })
        .from(livestreams)
        .innerJoin(users, eq(livestreams.hostUserId, users.id))
        .where(where)
        .orderBy(order, desc(livestreams.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => mapStream(row.stream, { fullName: row.fullName, handle: row.handle, status: row.hostStatus })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async listReports(query: LivestreamReportsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(livestreamReports.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(livestreamReports.reason, pattern),
        ilike(livestreamReports.details, pattern),
        ilike(livestreams.title, pattern),
        ilike(users.fullName, pattern),
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(livestreamReports)
        .innerJoin(livestreams, eq(livestreamReports.livestreamId, livestreams.id))
        .innerJoin(users, eq(livestreams.hostUserId, users.id))
        .where(where),
      db
        .select({
          report: livestreamReports,
          streamTitle: livestreams.title,
          hostName: users.fullName,
        })
        .from(livestreamReports)
        .innerJoin(livestreams, eq(livestreamReports.livestreamId, livestreams.id))
        .innerJoin(users, eq(livestreams.hostUserId, users.id))
        .where(where)
        .orderBy(desc(livestreamReports.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const reporterIds = rows.flatMap((row) => (row.report.reporterUserId ? [row.report.reporterUserId] : []));
    const reporters = reporterIds.length
      ? await db.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, reporterIds))
      : [];
    const reporterNames = new Map(reporters.map((row) => [row.id, row.fullName]));
    return {
      items: rows.map((row) =>
        mapReport(row.report, row.streamTitle, row.hostName, row.report.reporterUserId ? reporterNames.get(row.report.reporterUserId) ?? null : null),
      ),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async endStream(actor: RequestActor, id: string, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ stream: livestreams, fullName: users.fullName, handle: users.handle, hostStatus: users.status })
      .from(livestreams)
      .innerJoin(users, eq(livestreams.hostUserId, users.id))
      .where(eq(livestreams.id, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Livestream not found', 404);
    if (existing.stream.status !== 'live') {
      throw new KernelError('INVALID_STATE', 'Only a live stream can be force ended', 409);
    }
    const now = new Date();
    let outboxId = '';
    let updated: LivestreamRow | undefined;
    await db.transaction(async (tx) => {
      const result = await tx
        .update(livestreams)
        .set({ status: 'ended', endedAt: now, viewerCount: 0, updatedAt: now })
        .where(eq(livestreams.id, id))
        .returning();
      updated = result[0];
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'engagement.livestream.ended',
        aggregateType: 'livestream',
        aggregateId: id,
        userId: existing.stream.hostUserId,
        templateKey: 'livestream_forced_end',
        title: 'Your livestream was ended by an admin',
        body: `The stream "${existing.stream.title}" was ended. Reason: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    await this.events.publishViewerCount(id, 0, 'ended');
    if (!updated) throw new KernelError('UNKNOWN', 'Could not end livestream', 500);
    return {
      before: { status: existing.stream.status, viewerCount: existing.stream.viewerCount, note: reason, actorId: actor.adminId },
      stream: mapStream(updated, { fullName: existing.fullName, handle: existing.handle, status: existing.hostStatus }),
    };
  }

  async featureStream(id: string, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ stream: livestreams, fullName: users.fullName, handle: users.handle, hostStatus: users.status })
      .from(livestreams)
      .innerJoin(users, eq(livestreams.hostUserId, users.id))
      .where(eq(livestreams.id, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Livestream not found', 404);
    const featured = !existing.stream.featured;
    const updated = await db
      .update(livestreams)
      .set({ featured, updatedAt: new Date() })
      .where(eq(livestreams.id, id))
      .returning();
    const stream = updated[0];
    if (!stream) throw new KernelError('UNKNOWN', 'Could not update livestream', 500);
    return {
      before: { featured: existing.stream.featured, note: reason },
      stream: mapStream(stream, { fullName: existing.fullName, handle: existing.handle, status: existing.hostStatus }),
    };
  }

  async suspendHost(actor: RequestActor, id: string, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ stream: livestreams, host: users })
      .from(livestreams)
      .innerJoin(users, eq(livestreams.hostUserId, users.id))
      .where(eq(livestreams.id, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Livestream not found', 404);
    const now = new Date();
    let outboxId: string | null = null;
    let endedIds: string[] = [];
    await db.transaction(async (tx) => {
      if (existing.host.status !== 'suspended') {
        await tx
          .update(users)
          .set({ status: 'suspended', suspendedAt: now, suspensionReason: reason, updatedAt: now })
          .where(eq(users.id, existing.host.id));
        await tx.insert(userStatusHistory).values({
          id: uuidv7(),
          userId: existing.host.id,
          fromStatus: existing.host.status,
          toStatus: 'suspended',
          reason: `Livestream host suspended: ${reason}`,
          actorId: actor.adminId,
        });
        outboxId = await this.events.queueNotification(tx, {
          eventType: 'engagement.livestream.host_suspended',
          aggregateType: 'user',
          aggregateId: existing.host.id,
          userId: existing.host.id,
          templateKey: 'livestream_host_suspended',
          title: 'Your account was suspended',
          body: `An admin suspended your account after a livestream review. Reason: ${reason}`,
        });
      }
      const liveRows = await tx
        .update(livestreams)
        .set({ status: 'ended', endedAt: now, viewerCount: 0, updatedAt: now })
        .where(and(eq(livestreams.hostUserId, existing.host.id), eq(livestreams.status, 'live')))
        .returning({ id: livestreams.id });
      endedIds = liveRows.map((row) => row.id);
    });
    if (outboxId) await this.events.wake(outboxId);
    for (const streamId of endedIds) await this.events.publishViewerCount(streamId, 0, 'ended');
    return {
      before: { hostStatus: existing.host.status, endedStreams: endedIds.length, note: reason },
      host: { id: existing.host.id, fullName: existing.host.fullName, handle: existing.host.handle, status: 'suspended' },
      endedStreamIds: endedIds,
    };
  }

  async reportAction(actor: RequestActor, id: string, action: 'resolve' | 'dismiss', reason: string) {
    const db = this.database.db;
    const existingRows = await db
      .select({ report: livestreamReports, streamTitle: livestreams.title, hostName: users.fullName })
      .from(livestreamReports)
      .innerJoin(livestreams, eq(livestreamReports.livestreamId, livestreams.id))
      .innerJoin(users, eq(livestreams.hostUserId, users.id))
      .where(eq(livestreamReports.id, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Livestream report not found', 404);
    if (existing.report.status !== 'open') throw new KernelError('INVALID_STATE', 'Only open livestream reports can be reviewed', 409);
    const status = action === 'resolve' ? 'resolved' : 'dismissed';
    const updated = await db
      .update(livestreamReports)
      .set({
        status,
        resolvedBy: actor.adminId,
        resolvedAt: new Date(),
        details: existing.report.details ? `${existing.report.details}\nResolution: ${reason}` : `Resolution: ${reason}`,
      })
      .where(eq(livestreamReports.id, id))
      .returning();
    const report = updated[0];
    if (!report) throw new KernelError('UNKNOWN', 'Could not update livestream report', 500);
    return {
      before: { status: existing.report.status, note: reason },
      report: mapReport(report, existing.streamTitle, existing.hostName, null),
    };
  }
}
