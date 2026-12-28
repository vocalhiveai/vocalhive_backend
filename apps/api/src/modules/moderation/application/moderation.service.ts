import { Injectable } from '@nestjs/common';
import {
  adminUsers,
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  moderationActions,
  moderationCases,
  moderationReports,
  or,
  sql,
  users,
  type SQL,
} from '@vocalhive/db';
import type {
  ModerationActionName,
  ModerationCaseDetail,
  ModerationCaseItem,
  ModerationCasesQuery,
  ModerationStats,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { startOfUtcDay } from './moderation-query.js';
import { ModerationEventsService } from './moderation-events.service.js';

type CaseRow = typeof moderationCases.$inferSelect;

/** Content moderation: queue, reports, actions, appeals and bulk decisions. */
@Injectable()
export class ModerationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly events: ModerationEventsService,
  ) {}

  private baseQuery() {
    return this.database.db
      .select({
        moderationCase: moderationCases,
        reporterName: users.fullName,
        reporterHandle: users.handle,
        reportCount: sql<number>`(SELECT count(*)::int FROM moderation_reports WHERE moderation_reports.case_id = ${moderationCases.id})`,
        contentPreview: sql<string | null>`(SELECT moderation_reports.details FROM moderation_reports WHERE moderation_reports.case_id = ${moderationCases.id} AND moderation_reports.details IS NOT NULL ORDER BY moderation_reports.created_at LIMIT 1)`,
      })
      .from(moderationCases)
      .leftJoin(users, eq(moderationCases.reportedByUserId, users.id));
  }

  private mapCase(row: {
    moderationCase: CaseRow;
    reporterName: string | null;
    reporterHandle: string | null;
    reportCount: number | string;
    contentPreview: string | null;
  }): ModerationCaseItem {
    const item = row.moderationCase;
    return {
      id: item.id,
      caseNumber: item.caseNumber,
      source: item.source,
      contentType: item.contentType,
      contentId: item.contentId,
      reportedByUserId: item.reportedByUserId,
      reporterName: row.reporterName,
      reporterHandle: row.reporterHandle,
      reason: item.reason,
      riskScore: item.riskScore,
      priority: item.priority,
      status: item.status,
      assignedTo: item.assignedTo,
      resolution: item.resolution,
      resolvedBy: item.resolvedBy,
      resolvedAt: item.resolvedAt?.toISOString() ?? null,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
      reportCount: Number(row.reportCount ?? 0) || 0,
      contentPreview: row.contentPreview,
    };
  }

  async stats(): Promise<ModerationStats> {
    const today = startOfUtcDay(new Date()).toISOString();
    const rows = await this.database.db.execute<{
      open_queue: number;
      under_review: number;
      resolved_today: number;
      auto_flagged: number;
      average_hours: number | string | null;
    }>(sql`
      SELECT count(*) FILTER (WHERE status = 'open')::int AS open_queue,
             count(*) FILTER (WHERE status = 'under_review')::int AS under_review,
             count(*) FILTER (WHERE status = 'resolved' AND resolved_at >= ${today})::int AS resolved_today,
             count(*) FILTER (WHERE source = 'auto_flag' AND status IN ('open', 'under_review', 'appealed'))::int AS auto_flagged,
             COALESCE(AVG(EXTRACT(EPOCH FROM (resolved_at - created_at)) / 3600.0)
               FILTER (WHERE resolved_at IS NOT NULL AND resolved_at >= now() - interval '30 days'), 0) AS average_hours
        FROM moderation_cases
    `);
    const row = rows[0];
    const averageHours = Number(row?.average_hours ?? 0) || 0;
    return {
      openQueue: Number(row?.open_queue ?? 0) || 0,
      underReview: Number(row?.under_review ?? 0) || 0,
      resolvedToday: Number(row?.resolved_today ?? 0) || 0,
      averageReviewHours: Math.round(averageHours * 10) / 10,
      autoFlagged: Number(row?.auto_flagged ?? 0) || 0,
    };
  }

  async list(query: ModerationCasesQuery) {
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(moderationCases.status, query.status));
    if (query.source) conditions.push(eq(moderationCases.source, query.source));
    if (query.contentType) conditions.push(eq(moderationCases.contentType, query.contentType));
    if (query.search) {
      const pattern = `%${query.search.replace(/[\\%_]/g, '\\$&')}%`;
      const match = or(
        ilike(moderationCases.caseNumber, pattern),
        ilike(moderationCases.reason, pattern),
        ilike(moderationCases.contentType, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(moderationCases)
        .leftJoin(users, eq(moderationCases.reportedByUserId, users.id))
        .where(where),
      this.baseQuery()
        .where(where)
        .orderBy(desc(moderationCases.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = Number(totalRows[0]?.value ?? 0) || 0;
    return {
      items: rows.map((row) => this.mapCase(row)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }

  async detail(id: string): Promise<ModerationCaseDetail> {
    const rows = await this.baseQuery().where(eq(moderationCases.id, id)).limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('CASE_NOT_FOUND', 'Moderation case not found', 404);
    const base = this.mapCase(row);
    const [reportRows, actionRows] = await Promise.all([
      this.database.db
        .select({ report: moderationReports, reporterName: users.fullName })
        .from(moderationReports)
        .leftJoin(users, eq(moderationReports.reporterUserId, users.id))
        .where(eq(moderationReports.caseId, id))
        .orderBy(desc(moderationReports.createdAt)),
      this.database.db
        .select({ action: moderationActions, actorEmail: adminUsers.email })
        .from(moderationActions)
        .leftJoin(adminUsers, eq(moderationActions.actorId, adminUsers.id))
        .where(eq(moderationActions.caseId, id))
        .orderBy(desc(moderationActions.createdAt)),
    ]);
    return {
      ...base,
      reports: reportRows.map(({ report, reporterName }) => ({
        id: report.id,
        reporterUserId: report.reporterUserId,
        reporterName,
        targetType: report.targetType,
        targetId: report.targetId,
        reason: report.reason,
        details: report.details,
        createdAt: report.createdAt.toISOString(),
      })),
      actions: actionRows.map(({ action, actorEmail }) => ({
        id: action.id,
        actorId: action.actorId,
        actorEmail,
        action: action.action,
        reason: action.reason,
        notes: action.notes,
        after: (action.after as Record<string, unknown> | null) ?? null,
        createdAt: action.createdAt.toISOString(),
      })),
    };
  }

  private decisionPatch(row: CaseRow, actor: RequestActor, action: ModerationActionName, now: Date) {
    const resolved = action !== 'escalate';
    return {
      status: resolved ? 'resolved' : 'under_review',
      resolution: resolved ? action : null,
      assignedTo: row.assignedTo ?? actor.adminId,
      resolvedBy: resolved ? actor.adminId : null,
      resolvedAt: resolved ? now : null,
      updatedAt: now,
    };
  }

  private async recordDecision(
    tx: Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    row: CaseRow,
    actor: RequestActor,
    action: ModerationActionName,
    reason: string,
    now: Date,
    bulk: boolean,
  ): Promise<string | null> {
    const before = { status: row.status, resolution: row.resolution, assignedTo: row.assignedTo };
    const patch = this.decisionPatch(row, actor, action, now);
    const auditFlag = bulk ? { bulk: true } : {};
    await tx.update(moderationCases).set(patch).where(eq(moderationCases.id, row.id));
    await tx.insert(moderationActions).values({
      caseId: row.id,
      actorId: actor.adminId,
      action,
      reason,
      notes: reason,
      before: { ...before, actorId: actor.adminId, ...auditFlag },
      after: { ...patch, actorId: actor.adminId, ...auditFlag },
    });
    return this.events.queueDecisionNotification(tx, {
      caseId: row.id,
      caseNumber: row.caseNumber,
      userId: row.reportedByUserId,
      action,
      reason,
    });
  }

  async act(actor: RequestActor, id: string, action: ModerationActionName, reason: string) {
    const rows = await this.database.db.select().from(moderationCases).where(eq(moderationCases.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('CASE_NOT_FOUND', 'Moderation case not found', 404);
    if (existing.status === 'resolved') {
      throw new KernelError('CASE_ALREADY_RESOLVED', 'This moderation case is already resolved', 409);
    }
    const before = {
      status: existing.status,
      resolution: existing.resolution,
      assignedTo: existing.assignedTo,
    };
    const outboxIds: Array<string | null> = [];
    await this.database.db.transaction(async (tx) => {
      outboxIds.push(await this.recordDecision(tx, existing, actor, action, reason, new Date(), false));
    });
    await this.events.wake(outboxIds);
    return {
      before,
      case: await this.detail(id),
      notificationsQueued: outboxIds.filter((item) => Boolean(item)).length,
    };
  }

  async bulk(actor: RequestActor, caseIds: string[], action: ModerationActionName, reason: string) {
    const rows = await this.database.db.select().from(moderationCases).where(inArray(moderationCases.id, caseIds));
    if (rows.length !== caseIds.length) {
      throw new KernelError('CASE_NOT_FOUND', 'One or more moderation cases were not found', 404);
    }
    const resolved = rows.find((row) => row.status === 'resolved');
    if (resolved) {
      throw new KernelError('CASE_ALREADY_RESOLVED', `Case ${resolved.caseNumber} is already resolved`, 409);
    }
    const now = new Date();
    const outboxIds: Array<string | null> = [];
    await this.database.db.transaction(async (tx) => {
      for (const row of rows) {
        outboxIds.push(await this.recordDecision(tx, row, actor, action, reason, now, true));
      }
    });
    await this.events.wake(outboxIds);
    const updated = await this.baseQuery().where(inArray(moderationCases.id, caseIds)).orderBy(desc(moderationCases.updatedAt));
    return {
      before: { caseIds, action, actorId: actor.adminId },
      items: updated.map((row) => this.mapCase(row)),
      notificationsQueued: outboxIds.filter((item) => Boolean(item)).length,
    };
  }
}
