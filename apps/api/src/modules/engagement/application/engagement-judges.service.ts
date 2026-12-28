import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  contestRegistrations,
  contestRounds,
  contestScores,
  contestSubmissions,
  contests,
  count,
  desc,
  eq,
  ilike,
  judgeAssignments,
  judgeConflicts,
  judges,
  or,
  sql,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type {
  JudgeAssignmentCreate,
  JudgeAssignmentsQuery,
  JudgeConflictCreate,
  JudgeConflictsQuery,
  JudgeCreate,
  JudgeScoresQuery,
  JudgesQuery,
  JudgeUpdate,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './engagement-query.js';

type JudgeRow = typeof judges.$inferSelect;
type AssignmentRow = typeof judgeAssignments.$inferSelect;
type ConflictRow = typeof judgeConflicts.$inferSelect;

function mapJudge(row: JudgeRow, extras: { assignedCount: number; openConflicts: number; averageScore: string | null }) {
  return {
    id: row.id,
    userId: row.userId,
    email: row.email,
    fullName: row.fullName,
    expertise: row.expertise,
    status: row.status,
    completedAssignments: row.completedAssignments,
    compensationMinor: row.compensationMinor.toString(),
    assignedCount: extras.assignedCount,
    openConflicts: extras.openConflicts,
    averageScore: extras.averageScore,
    isSample: row.isSample,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapAssignment(
  row: AssignmentRow,
  extras: { judgeName: string; judgeEmail: string | null; contestTitle: string; roundName: string | null; stageNumber: number | null },
) {
  return {
    id: row.id,
    judgeId: row.judgeId,
    judgeName: extras.judgeName,
    judgeEmail: extras.judgeEmail,
    contestId: row.contestId,
    contestTitle: extras.contestTitle,
    roundId: row.roundId,
    roundName: extras.roundName,
    stageNumber: extras.stageNumber,
    category: row.category,
    status: row.status,
    dueAt: isoText(row.dueAt),
    completedAt: isoText(row.completedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapConflict(
  row: ConflictRow,
  extras: { judgeName: string; contestTitle: string | null; contestantName: string | null; submissionTitle: string | null },
) {
  return {
    id: row.id,
    judgeId: row.judgeId,
    judgeName: extras.judgeName,
    contestId: row.contestId,
    contestTitle: extras.contestTitle,
    registrationId: row.registrationId,
    contestantName: extras.contestantName,
    submissionId: row.submissionId,
    submissionTitle: extras.submissionTitle,
    reason: row.reason,
    status: row.status,
    resolvedAt: isoText(row.resolvedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

/** Judges, assignments, score audit and conflicts (build.md Phase 12). */
@Injectable()
export class EngagementJudgesService {
  constructor(private readonly database: DatabaseService) {}

  async overview() {
    const rows = await this.database.db.execute<{
      judges: number;
      active_judges: number;
      invited_judges: number;
      suspended_judges: number;
      assignments: number;
      open_assignments: number;
      submitted_scores: number;
      locked_scores: number;
      open_conflicts: number;
      compensation: string;
    }>(sql`
      SELECT
        (SELECT count(*) FROM judges WHERE deleted_at IS NULL)::int AS judges,
        (SELECT count(*) FROM judges WHERE deleted_at IS NULL AND status = 'active')::int AS active_judges,
        (SELECT count(*) FROM judges WHERE deleted_at IS NULL AND status = 'invited')::int AS invited_judges,
        (SELECT count(*) FROM judges WHERE deleted_at IS NULL AND status = 'suspended')::int AS suspended_judges,
        (SELECT count(*) FROM judge_assignments WHERE status <> 'removed')::int AS assignments,
        (SELECT count(*) FROM judge_assignments WHERE status IN ('assigned','in_progress'))::int AS open_assignments,
        (SELECT count(*) FROM contest_scores WHERE status = 'submitted')::int AS submitted_scores,
        (SELECT count(*) FROM contest_scores WHERE status = 'locked')::int AS locked_scores,
        (SELECT count(*) FROM judge_conflicts WHERE status = 'open')::int AS open_conflicts,
        (SELECT COALESCE(sum(compensation_minor), 0)::text FROM judges WHERE deleted_at IS NULL) AS compensation
    `);
    const kpi = rows[0];
    return {
      kpis: {
        judges: toNumber(kpi?.judges),
        activeJudges: toNumber(kpi?.active_judges),
        invitedJudges: toNumber(kpi?.invited_judges),
        suspendedJudges: toNumber(kpi?.suspended_judges),
        assignments: toNumber(kpi?.assignments),
        openAssignments: toNumber(kpi?.open_assignments),
        submittedScores: toNumber(kpi?.submitted_scores),
        lockedScores: toNumber(kpi?.locked_scores),
        openConflicts: toNumber(kpi?.open_conflicts),
        compensationMinor: kpi?.compensation ?? '0',
      },
    };
  }

  private judgeExtrasSelect() {
    return {
      assignedCount: sql<number>`(SELECT count(*)::int FROM judge_assignments a WHERE a.judge_id = ${judges.id} AND a.status <> 'removed')`,
      openConflicts: sql<number>`(SELECT count(*)::int FROM judge_conflicts c WHERE c.judge_id = ${judges.id} AND c.status = 'open')`,
      averageScore: sql<string | null>`(SELECT round(avg(s.total_score), 2)::text FROM contest_scores s WHERE s.judge_id = ${judges.id} AND s.total_score IS NOT NULL)`,
    };
  }

  private judgeWhere(query: JudgesQuery) {
    const filters: SQL[] = [sql`${judges.deletedAt} IS NULL`];
    if (query.status) filters.push(eq(judges.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(judges.fullName, pattern), ilike(judges.email, pattern), ilike(judges.expertise, pattern));
      if (match) filters.push(match);
    }
    return and(...filters);
  }

  private mapJudgeRow(row: { judge: JudgeRow; assignedCount: unknown; openConflicts: unknown; averageScore: string | null }) {
    return mapJudge(row.judge, {
      assignedCount: toNumber(row.assignedCount),
      openConflicts: toNumber(row.openConflicts),
      averageScore: row.averageScore,
    });
  }

  private async loadJudgeRow(id: string) {
    const rows = await this.database.db
      .select({ judge: judges, ...this.judgeExtrasSelect() })
      .from(judges)
      .where(and(eq(judges.id, id), sql`${judges.deletedAt} IS NULL`))
      .limit(1);
    return rows[0];
  }

  async list(query: JudgesQuery) {
    const db = this.database.db;
    const where = this.judgeWhere(query);
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(judges).where(where),
      db
        .select({ judge: judges, ...this.judgeExtrasSelect() })
        .from(judges)
        .where(where)
        .orderBy(asc(judges.fullName))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapJudgeRow(row)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async invite(actor: RequestActor, input: JudgeCreate) {
    const db = this.database.db;
    const email = input.email.toLowerCase();
    const clash = await db.select({ id: judges.id }).from(judges).where(eq(judges.email, email)).limit(1);
    if (clash[0]) throw new KernelError('CONFLICT', 'A judge with this email already exists', 409);
    const id = uuidv7();
    await db.insert(judges).values({
      id,
      email,
      fullName: input.fullName,
      expertise: input.expertise ?? null,
      status: 'invited',
      completedAssignments: 0,
      compensationMinor: BigInt(input.compensationMinor),
    });
    const created = await this.loadJudgeRow(id);
    if (!created) throw new KernelError('UNKNOWN', 'Could not invite judge', 500);
    return {
      before: { note: input.reason, actorId: actor.adminId },
      judge: this.mapJudgeRow(created),
    };
  }

  async update(id: string, input: JudgeUpdate) {
    const db = this.database.db;
    const existingRows = await db.select().from(judges).where(and(eq(judges.id, id), sql`${judges.deletedAt} IS NULL`)).limit(1);
    const existing = existingRows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Judge not found', 404);
    if (input.email !== undefined) {
      const email = input.email.toLowerCase();
      if (email !== existing.email) {
        const clash = await db.select({ id: judges.id }).from(judges).where(eq(judges.email, email)).limit(1);
        if (clash[0]) throw new KernelError('CONFLICT', 'A judge with this email already exists', 409);
      }
    }
    const changes: Partial<typeof judges.$inferInsert> = { updatedAt: new Date() };
    if (input.fullName !== undefined) changes.fullName = input.fullName;
    if (input.email !== undefined) changes.email = input.email.toLowerCase();
    if (input.expertise !== undefined) changes.expertise = input.expertise;
    if (input.status !== undefined) changes.status = input.status;
    if (input.compensationMinor !== undefined) changes.compensationMinor = BigInt(input.compensationMinor);
    await db.update(judges).set(changes).where(eq(judges.id, id));
    const updated = await this.loadJudgeRow(id);
    if (!updated) throw new KernelError('UNKNOWN', 'Could not update judge', 500);
    return {
      before: { status: existing.status, fullName: existing.fullName, compensationMinor: existing.compensationMinor.toString(), note: input.reason },
      judge: this.mapJudgeRow(updated),
    };
  }

  async exportCsv(query: JudgesQuery) {
    const db = this.database.db;
    const rows = await db
      .select({ judge: judges, ...this.judgeExtrasSelect() })
      .from(judges)
      .where(this.judgeWhere(query))
      .orderBy(asc(judges.fullName))
      .limit(5000);
    const lines = [
      ['Full name', 'Email', 'Expertise', 'Status', 'Assigned', 'Completed assignments', 'Open conflicts', 'Average score', 'Compensation (minor units)'].map(csvCell).join(','),
      ...rows.map((row) =>
        [
          row.judge.fullName,
          row.judge.email,
          row.judge.expertise,
          row.judge.status,
          toNumber(row.assignedCount),
          row.judge.completedAssignments,
          toNumber(row.openConflicts),
          row.averageScore ?? '',
          row.judge.compensationMinor.toString(),
        ]
          .map(csvCell)
          .join(','),
      ),
    ];
    const date = new Date().toISOString().slice(0, 10);
    return {
      filename: `judges-export-${date}.csv`,
      count: rows.length,
      generatedAt: new Date().toISOString(),
      csv: lines.join('\n'),
    };
  }

  private async loadAssignment(id: string) {
    const rows = await this.database.db
      .select({
        assignment: judgeAssignments,
        judgeName: judges.fullName,
        judgeEmail: judges.email,
        contestTitle: contests.title,
        roundName: contestRounds.name,
        stageNumber: contestRounds.stageNumber,
      })
      .from(judgeAssignments)
      .innerJoin(judges, eq(judgeAssignments.judgeId, judges.id))
      .innerJoin(contests, eq(judgeAssignments.contestId, contests.id))
      .leftJoin(contestRounds, eq(judgeAssignments.roundId, contestRounds.id))
      .where(eq(judgeAssignments.id, id))
      .limit(1);
    return rows[0];
  }

  async listAssignments(query: JudgeAssignmentsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.judgeId) filters.push(eq(judgeAssignments.judgeId, query.judgeId));
    if (query.contestId) filters.push(eq(judgeAssignments.contestId, query.contestId));
    if (query.roundId) filters.push(eq(judgeAssignments.roundId, query.roundId));
    if (query.status) filters.push(eq(judgeAssignments.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(judges.fullName, pattern),
        ilike(judges.email, pattern),
        ilike(contests.title, pattern),
        ilike(contestRounds.name, pattern),
        ilike(judgeAssignments.category, pattern),
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(judgeAssignments)
        .innerJoin(judges, eq(judgeAssignments.judgeId, judges.id))
        .innerJoin(contests, eq(judgeAssignments.contestId, contests.id))
        .leftJoin(contestRounds, eq(judgeAssignments.roundId, contestRounds.id))
        .where(where),
      db
        .select({
          assignment: judgeAssignments,
          judgeName: judges.fullName,
          judgeEmail: judges.email,
          contestTitle: contests.title,
          roundName: contestRounds.name,
          stageNumber: contestRounds.stageNumber,
        })
        .from(judgeAssignments)
        .innerJoin(judges, eq(judgeAssignments.judgeId, judges.id))
        .innerJoin(contests, eq(judgeAssignments.contestId, contests.id))
        .leftJoin(contestRounds, eq(judgeAssignments.roundId, contestRounds.id))
        .where(where)
        .orderBy(desc(judgeAssignments.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => mapAssignment(row.assignment, row)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async createAssignment(actor: RequestActor, input: JudgeAssignmentCreate) {
    const db = this.database.db;
    const judgeRows = await db.select().from(judges).where(and(eq(judges.id, input.judgeId), sql`${judges.deletedAt} IS NULL`)).limit(1);
    const judge = judgeRows[0];
    if (!judge) throw new KernelError('NOT_FOUND', 'Judge not found', 404);
    if (['suspended', 'removed'].includes(judge.status)) {
      throw new KernelError('JUDGE_UNAVAILABLE', 'Suspended or removed judges cannot receive assignments', 409);
    }
    const contestRows = await db.select({ id: contests.id }).from(contests).where(eq(contests.id, input.contestId)).limit(1);
    if (!contestRows[0]) throw new KernelError('NOT_FOUND', 'Contest not found', 404);
    if (input.roundId) {
      const roundRows = await db
        .select({ id: contestRounds.id })
        .from(contestRounds)
        .where(and(eq(contestRounds.id, input.roundId), eq(contestRounds.contestId, input.contestId)))
        .limit(1);
      if (!roundRows[0]) throw new KernelError('NOT_FOUND', 'Contest round not found for this contest', 404);
    }
    const conflictRows = await db
      .select({ id: judgeConflicts.id })
      .from(judgeConflicts)
      .where(and(eq(judgeConflicts.judgeId, input.judgeId), eq(judgeConflicts.contestId, input.contestId), eq(judgeConflicts.status, 'open')))
      .limit(1);
    if (conflictRows[0]) {
      throw new KernelError('JUDGE_CONFLICT_BLOCK', 'Cannot assign this judge while a conflict is open for the contest', 409, {
        conflictId: conflictRows[0].id,
      });
    }
    const id = uuidv7();
    await db.insert(judgeAssignments).values({
      id,
      judgeId: input.judgeId,
      contestId: input.contestId,
      roundId: input.roundId ?? null,
      category: input.category ?? 'general',
      status: 'assigned',
      dueAt: input.dueAt ?? null,
    });
    const created = await this.loadAssignment(id);
    if (!created) throw new KernelError('UNKNOWN', 'Could not create judge assignment', 500);
    return {
      before: { note: input.reason, actorId: actor.adminId },
      assignment: mapAssignment(created.assignment, created),
    };
  }

  async removeAssignment(id: string, reason: string) {
    const existing = await this.loadAssignment(id);
    if (!existing) throw new KernelError('NOT_FOUND', 'Judge assignment not found', 404);
    if (existing.assignment.status === 'removed') {
      throw new KernelError('INVALID_STATE', 'This assignment is already removed', 409);
    }
    await this.database.db
      .update(judgeAssignments)
      .set({ status: 'removed', updatedAt: new Date() })
      .where(eq(judgeAssignments.id, id));
    const updated = await this.loadAssignment(id);
    if (!updated) throw new KernelError('UNKNOWN', 'Could not remove judge assignment', 500);
    return {
      before: { status: existing.assignment.status, note: reason },
      assignment: mapAssignment(updated.assignment, updated),
    };
  }

  private async loadScore(id: string) {
    const rows = await this.database.db
      .select({
        score: contestScores,
        judgeName: judges.fullName,
        contestTitle: contests.title,
        contestantName: contestRegistrations.displayName,
        entryReference: contestRegistrations.entryReference,
        roundName: contestRounds.name,
        stageNumber: contestRounds.stageNumber,
        submissionTitle: contestSubmissions.title,
      })
      .from(contestScores)
      .innerJoin(judges, eq(contestScores.judgeId, judges.id))
      .innerJoin(contests, eq(contestScores.contestId, contests.id))
      .innerJoin(contestRegistrations, eq(contestScores.registrationId, contestRegistrations.id))
      .leftJoin(contestRounds, eq(contestScores.roundId, contestRounds.id))
      .leftJoin(contestSubmissions, eq(contestScores.submissionId, contestSubmissions.id))
      .where(eq(contestScores.id, id))
      .limit(1);
    return rows[0];
  }

  private mapScoreRow(row: NonNullable<Awaited<ReturnType<EngagementJudgesService['loadScore']>>>) {
    const score = row.score;
    return {
      id: score.id,
      judgeId: score.judgeId,
      judgeName: row.judgeName,
      assignmentId: score.assignmentId,
      contestId: score.contestId,
      contestTitle: row.contestTitle,
      registrationId: score.registrationId,
      contestantName: row.contestantName ?? 'Contestant',
      entryReference: row.entryReference,
      roundId: score.roundId,
      roundName: row.roundName,
      stageNumber: row.stageNumber,
      submissionId: score.submissionId,
      submissionTitle: row.submissionTitle,
      scorecard: score.scorecard,
      totalScore: score.totalScore?.toString() ?? null,
      status: score.status,
      feedback: score.feedback,
      isOverdue: score.isOverdue,
      submittedAt: isoText(score.submittedAt),
      lockedAt: isoText(score.lockedAt),
      createdAt: score.createdAt.toISOString(),
      updatedAt: score.updatedAt.toISOString(),
    };
  }

  async listScores(query: JudgeScoresQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.contestId) filters.push(eq(contestScores.contestId, query.contestId));
    if (query.judgeId) filters.push(eq(contestScores.judgeId, query.judgeId));
    if (query.roundId) filters.push(eq(contestScores.roundId, query.roundId));
    if (query.status) filters.push(eq(contestScores.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(judges.fullName, pattern),
        ilike(contests.title, pattern),
        ilike(contestRegistrations.displayName, pattern),
        ilike(contestRounds.name, pattern),
        ilike(contestSubmissions.title, pattern),
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(contestScores)
        .innerJoin(judges, eq(contestScores.judgeId, judges.id))
        .innerJoin(contests, eq(contestScores.contestId, contests.id))
        .innerJoin(contestRegistrations, eq(contestScores.registrationId, contestRegistrations.id))
        .leftJoin(contestRounds, eq(contestScores.roundId, contestRounds.id))
        .leftJoin(contestSubmissions, eq(contestScores.submissionId, contestSubmissions.id))
        .where(where),
      db
        .select({
          score: contestScores,
          judgeName: judges.fullName,
          contestTitle: contests.title,
          contestantName: contestRegistrations.displayName,
          entryReference: contestRegistrations.entryReference,
          roundName: contestRounds.name,
          stageNumber: contestRounds.stageNumber,
          submissionTitle: contestSubmissions.title,
        })
        .from(contestScores)
        .innerJoin(judges, eq(contestScores.judgeId, judges.id))
        .innerJoin(contests, eq(contestScores.contestId, contests.id))
        .innerJoin(contestRegistrations, eq(contestScores.registrationId, contestRegistrations.id))
        .leftJoin(contestRounds, eq(contestScores.roundId, contestRounds.id))
        .leftJoin(contestSubmissions, eq(contestScores.submissionId, contestSubmissions.id))
        .where(where)
        .orderBy(desc(contestScores.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapScoreRow(row)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async auditScore(actor: RequestActor, id: string, action: 'lock' | 'unlock', reason: string) {
    const db = this.database.db;
    const existing = await this.loadScore(id);
    if (!existing) throw new KernelError('NOT_FOUND', 'Contest score not found', 404);
    const current = existing.score.status;
    if (action === 'lock' && current !== 'submitted') {
      throw new KernelError('INVALID_STATE', 'Only submitted scores can be locked', 409);
    }
    if (action === 'unlock' && current !== 'locked') {
      throw new KernelError('INVALID_STATE', 'Only locked scores can be unlocked', 409);
    }
    const now = new Date();
    await db
      .update(contestScores)
      .set(action === 'lock' ? { status: 'locked', lockedAt: now, updatedAt: now } : { status: 'submitted', lockedAt: null, updatedAt: now })
      .where(eq(contestScores.id, id));
    const updated = await this.loadScore(id);
    if (!updated) throw new KernelError('UNKNOWN', 'Could not update score', 500);
    return {
      before: { status: current, lockedAt: isoText(existing.score.lockedAt), note: reason, actorId: actor.adminId },
      score: this.mapScoreRow(updated),
    };
  }

  private async loadConflict(id: string) {
    const rows = await this.database.db
      .select({
        conflict: judgeConflicts,
        judgeName: judges.fullName,
        contestTitle: contests.title,
        contestantName: contestRegistrations.displayName,
        submissionTitle: contestSubmissions.title,
      })
      .from(judgeConflicts)
      .innerJoin(judges, eq(judgeConflicts.judgeId, judges.id))
      .leftJoin(contests, eq(judgeConflicts.contestId, contests.id))
      .leftJoin(contestRegistrations, eq(judgeConflicts.registrationId, contestRegistrations.id))
      .leftJoin(contestSubmissions, eq(judgeConflicts.submissionId, contestSubmissions.id))
      .where(eq(judgeConflicts.id, id))
      .limit(1);
    return rows[0];
  }

  async listConflicts(query: JudgeConflictsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.judgeId) filters.push(eq(judgeConflicts.judgeId, query.judgeId));
    if (query.contestId) filters.push(eq(judgeConflicts.contestId, query.contestId));
    if (query.status) filters.push(eq(judgeConflicts.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(judges.fullName, pattern),
        ilike(contests.title, pattern),
        ilike(contestRegistrations.displayName, pattern),
        ilike(contestSubmissions.title, pattern),
        ilike(judgeConflicts.reason, pattern),
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(judgeConflicts)
        .innerJoin(judges, eq(judgeConflicts.judgeId, judges.id))
        .leftJoin(contests, eq(judgeConflicts.contestId, contests.id))
        .leftJoin(contestRegistrations, eq(judgeConflicts.registrationId, contestRegistrations.id))
        .leftJoin(contestSubmissions, eq(judgeConflicts.submissionId, contestSubmissions.id))
        .where(where),
      db
        .select({
          conflict: judgeConflicts,
          judgeName: judges.fullName,
          contestTitle: contests.title,
          contestantName: contestRegistrations.displayName,
          submissionTitle: contestSubmissions.title,
        })
        .from(judgeConflicts)
        .innerJoin(judges, eq(judgeConflicts.judgeId, judges.id))
        .leftJoin(contests, eq(judgeConflicts.contestId, contests.id))
        .leftJoin(contestRegistrations, eq(judgeConflicts.registrationId, contestRegistrations.id))
        .leftJoin(contestSubmissions, eq(judgeConflicts.submissionId, contestSubmissions.id))
        .where(where)
        .orderBy(desc(judgeConflicts.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => mapConflict(row.conflict, row)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async createConflict(input: JudgeConflictCreate) {
    const db = this.database.db;
    const judgeRows = await db.select({ id: judges.id }).from(judges).where(and(eq(judges.id, input.judgeId), sql`${judges.deletedAt} IS NULL`)).limit(1);
    if (!judgeRows[0]) throw new KernelError('NOT_FOUND', 'Judge not found', 404);
    if (input.contestId) {
      const contestRows = await db.select({ id: contests.id }).from(contests).where(eq(contests.id, input.contestId)).limit(1);
      if (!contestRows[0]) throw new KernelError('NOT_FOUND', 'Contest not found', 404);
    }
    if (input.registrationId) {
      const registrationRows = await db.select({ id: contestRegistrations.id }).from(contestRegistrations).where(eq(contestRegistrations.id, input.registrationId)).limit(1);
      if (!registrationRows[0]) throw new KernelError('NOT_FOUND', 'Contest registration not found', 404);
    }
    if (input.submissionId) {
      const submissionRows = await db.select({ id: contestSubmissions.id }).from(contestSubmissions).where(eq(contestSubmissions.id, input.submissionId)).limit(1);
      if (!submissionRows[0]) throw new KernelError('NOT_FOUND', 'Contest submission not found', 404);
    }
    const id = uuidv7();
    await db.insert(judgeConflicts).values({
      id,
      judgeId: input.judgeId,
      contestId: input.contestId ?? null,
      registrationId: input.registrationId ?? null,
      submissionId: input.submissionId ?? null,
      reason: input.reason,
      status: 'open',
    });
    const created = await this.loadConflict(id);
    if (!created) throw new KernelError('UNKNOWN', 'Could not flag judge conflict', 500);
    return { before: { note: input.reason }, conflict: mapConflict(created.conflict, created) };
  }

  async resolveConflict(actor: RequestActor, id: string, action: 'resolve' | 'dismiss', reason: string) {
    const existing = await this.loadConflict(id);
    if (!existing) throw new KernelError('NOT_FOUND', 'Judge conflict not found', 404);
    if (existing.conflict.status !== 'open') {
      throw new KernelError('INVALID_STATE', 'Only open judge conflicts can be resolved', 409);
    }
    const status = action === 'resolve' ? 'resolved' : 'dismissed';
    const now = new Date();
    await this.database.db
      .update(judgeConflicts)
      .set({ status, resolvedBy: actor.adminId, resolvedAt: now, updatedAt: now })
      .where(eq(judgeConflicts.id, id));
    const updated = await this.loadConflict(id);
    if (!updated) throw new KernelError('UNKNOWN', 'Could not resolve judge conflict', 500);
    return {
      before: { status: existing.conflict.status, note: reason, actorId: actor.adminId },
      conflict: mapConflict(updated.conflict, updated),
    };
  }
}
