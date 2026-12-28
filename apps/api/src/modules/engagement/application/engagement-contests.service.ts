import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  contestPrizes,
  contestRegistrations,
  contestRounds,
  contestSubmissions,
  contests,
  contestVotes,
  count,
  creatorPayoutItems,
  creatorPayouts,
  creators,
  desc,
  eq,
  ilike,
  judgeAssignments,
  judgeConflicts,
  judges,
  or,
  sql,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type {
  ContestCreate,
  ContestLeaderboardQuery,
  ContestPrizesQuery,
  ContestRegistrationsQuery,
  ContestRoundsQuery,
  ContestRoundUpdate,
  ContestSubmissionsQuery,
  ContestUpdate,
  ContestVoteEligibility,
  ContestVotesQuery,
  ContestsQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './engagement-query.js';

type ContestRow = typeof contests.$inferSelect;
type RegistrationRow = typeof contestRegistrations.$inferSelect;
type RoundRow = typeof contestRounds.$inferSelect;

interface ContestRules {
  notes: string | null;
  entryRules: string[];
  categories: string[];
}

function parseRules(text: string | null): ContestRules {
  if (!text) return { notes: null, entryRules: [], categories: [] };
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      return {
        notes: typeof record.notes === 'string' ? record.notes : null,
        entryRules: Array.isArray(record.entryRules) ? record.entryRules.filter((item): item is string => typeof item === 'string') : [],
        categories: Array.isArray(record.categories) ? record.categories.filter((item): item is string => typeof item === 'string') : [],
      };
    }
  } catch {
    // Legacy plain text rules.
  }
  return { notes: text, entryRules: [], categories: [] };
}

function encodeRules(notes: string | null | undefined, entryRules: string[], categories: string[]): string | null {
  if (!notes && entryRules.length === 0 && categories.length === 0) return null;
  return JSON.stringify({ notes: notes ?? null, entryRules, categories });
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'contest';
}

function mapContest(row: ContestRow) {
  const rules = parseRules(row.rules);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    season: row.season,
    description: row.description,
    prizePoolMinor: row.prizePoolMinor.toString(),
    prizeDescription: row.prizeDescription,
    currency: row.currency,
    status: row.status,
    registrationCount: row.registrationCount,
    stages: (row.stages ?? []) as unknown[],
    rules: rules.notes,
    entryRules: rules.entryRules,
    categories: rules.categories,
    startsAt: isoText(row.startsAt),
    endsAt: isoText(row.endsAt),
    createdBy: row.createdBy,
    isSample: row.isSample,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapRegistration(
  row: RegistrationRow,
  contestTitle: string,
  userName: string | null,
  userHandle: string | null,
) {
  return {
    id: row.id,
    contestId: row.contestId,
    contestTitle,
    userId: row.userId,
    userName: userName ?? row.displayName ?? 'Contestant',
    userHandle,
    stage: row.stage,
    status: row.status,
    displayName: row.displayName,
    musicalProfile: row.musicalProfile,
    entryReference: row.entryReference,
    reviewedAt: isoText(row.reviewedAt),
    rejectionReason: row.rejectionReason,
    isSample: row.isSample,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapRound(row: RoundRow, contestTitle: string) {
  return {
    id: row.id,
    contestId: row.contestId,
    contestTitle,
    stageNumber: row.stageNumber,
    name: row.name,
    bracketSize: row.bracketSize,
    judgeWeight: row.judgeWeight,
    publicWeight: row.publicWeight,
    voteCostCoins: row.voteCostCoins.toString(),
    status: row.status,
    startsAt: isoText(row.startsAt),
    endsAt: isoText(row.endsAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** VR contest management: wizard, registrations, rounds, submissions, voting, leaderboard, prizes and reports. */
@Injectable()
export class EngagementContestsService {
  constructor(private readonly database: DatabaseService) {}

  private async findContest(id: string): Promise<ContestRow> {
    const rows = await this.database.db.select().from(contests).where(eq(contests.id, id)).limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Contest not found', 404);
    return row;
  }

  private async assertNoContestConflict(judgeId: string, contestId: string, tx: Pick<typeof this.database.db, 'select'> = this.database.db): Promise<void> {
    const rows = await tx
      .select({ id: judgeConflicts.id })
      .from(judgeConflicts)
      .where(and(eq(judgeConflicts.judgeId, judgeId), eq(judgeConflicts.contestId, contestId), eq(judgeConflicts.status, 'open')))
      .limit(1);
    if (rows[0]) {
      throw new KernelError('JUDGE_CONFLICT_BLOCK', 'This judge has an open conflict for the contest', 409, { conflictId: rows[0].id });
    }
  }

  async overview() {
    const rows = await this.database.db.execute<{
      contests: number;
      open_contests: number;
      registrations: number;
      submissions: number;
      votes: number;
      prizes: number;
      judges: number;
      open_conflicts: number;
    }>(sql`
      SELECT
        (SELECT count(*) FROM contests)::int AS contests,
        (SELECT count(*) FROM contests WHERE status IN ('open','voting','judging'))::int AS open_contests,
        (SELECT COALESCE(sum(registration_count), 0)::int FROM contests) AS registrations,
        (SELECT count(*) FROM contest_submissions)::int AS submissions,
        (SELECT count(*) FROM contest_votes)::int AS votes,
        (SELECT count(*) FROM contest_prizes)::int AS prizes,
        (SELECT count(*) FROM judges WHERE deleted_at IS NULL)::int AS judges,
        (SELECT count(*) FROM judge_conflicts WHERE status = 'open')::int AS open_conflicts
    `);
    const kpi = rows[0];
    const latestRows = await this.database.db.select().from(contests).orderBy(desc(contests.createdAt)).limit(1);
    return {
      kpis: {
        contests: toNumber(kpi?.contests),
        openContests: toNumber(kpi?.open_contests),
        registrations: toNumber(kpi?.registrations),
        submissions: toNumber(kpi?.submissions),
        votes: toNumber(kpi?.votes),
        prizes: toNumber(kpi?.prizes),
        judges: toNumber(kpi?.judges),
        openConflicts: toNumber(kpi?.open_conflicts),
      },
      activeContest: latestRows[0] ? mapContest(latestRows[0]) : null,
    };
  }

  async list(query: ContestsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(contests.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(contests.title, pattern), ilike(contests.season, pattern), ilike(contests.slug, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(contests).where(where),
      db
        .select()
        .from(contests)
        .where(where)
        .orderBy(desc(contests.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows.map(mapContest), meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize) };
  }

  async detail(id: string) {
    const row = await this.findContest(id);
    const db = this.database.db;
    const [roundRows, prizeRows, assignmentRows] = await Promise.all([
      db.select().from(contestRounds).where(eq(contestRounds.contestId, id)).orderBy(asc(contestRounds.stageNumber)),
      db
        .select({ prize: contestPrizes, registrationName: contestRegistrations.displayName })
        .from(contestPrizes)
        .leftJoin(contestRegistrations, eq(contestPrizes.awardedToRegistrationId, contestRegistrations.id))
        .where(eq(contestPrizes.contestId, id))
        .orderBy(asc(contestPrizes.rank)),
      db
        .select({ assignment: judgeAssignments, judgeName: judges.fullName })
        .from(judgeAssignments)
        .innerJoin(judges, eq(judgeAssignments.judgeId, judges.id))
        .where(and(eq(judgeAssignments.contestId, id), sql`${judgeAssignments.status} <> 'removed'`)),
    ]);
    return {
      contest: mapContest(row),
      rounds: roundRows.map((round) => mapRound(round, row.title)),
      prizes: prizeRows.map(({ prize, registrationName }) => ({
        id: prize.id,
        contestId: prize.contestId,
        contestTitle: row.title,
        rank: prize.rank,
        title: prize.title,
        prizeType: prize.prizeType,
        amountMinor: prize.amountMinor?.toString() ?? null,
        description: prize.description,
        status: prize.status,
        awardedToRegistrationId: prize.awardedToRegistrationId,
        awardedToName: registrationName,
        payoutId: prize.payoutId,
        payoutReference: null,
        createdAt: prize.createdAt.toISOString(),
      })),
      judges: assignmentRows.map(({ assignment, judgeName }) => ({
        id: assignment.id,
        judgeId: assignment.judgeId,
        judgeName,
        roundId: assignment.roundId,
        category: assignment.category,
        status: assignment.status,
      })),
    };
  }

  private async syncContestChildren(
    tx: Parameters<Parameters<typeof this.database.db.transaction>[0]>[0],
    contestId: string,
    input: Pick<ContestCreate, 'stages' | 'prizes' | 'judgeIds' | 'startsAt'>,
    status: string,
    replacePrizes: boolean,
    replaceJudges: boolean,
  ) {
    const normalizedStages = input.stages.map((stage, index) => ({
      stageNumber: index + 1,
      name: stage.name,
      bracketSize: stage.bracketSize ?? null,
      judgeWeight: stage.judgeWeight,
      publicWeight: stage.publicWeight,
      voteCostCoins: stage.voteCostCoins,
      startsAt: stage.startsAt?.toISOString() ?? null,
      endsAt: stage.endsAt?.toISOString() ?? null,
    }));
    await tx.update(contests).set({ stages: normalizedStages, updatedAt: new Date() }).where(eq(contests.id, contestId));
    const existingRounds = await tx.select().from(contestRounds).where(eq(contestRounds.contestId, contestId));
    for (const stage of normalizedStages) {
      const existing = existingRounds.find((round) => round.stageNumber === stage.stageNumber);
      if (existing) {
        await tx
          .update(contestRounds)
          .set({
            name: stage.name,
            bracketSize: stage.bracketSize,
            judgeWeight: stage.judgeWeight,
            publicWeight: stage.publicWeight,
            voteCostCoins: BigInt(stage.voteCostCoins),
            startsAt: stage.startsAt ? new Date(stage.startsAt) : null,
            endsAt: stage.endsAt ? new Date(stage.endsAt) : null,
            updatedAt: new Date(),
          })
          .where(eq(contestRounds.id, existing.id));
      } else {
        await tx.insert(contestRounds).values({
          id: uuidv7(),
          contestId,
          stageNumber: stage.stageNumber,
          name: stage.name,
          bracketSize: stage.bracketSize,
          judgeWeight: stage.judgeWeight,
          publicWeight: stage.publicWeight,
          voteCostCoins: BigInt(stage.voteCostCoins),
          status: stage.stageNumber === 1 && status === 'open' ? 'open' : 'upcoming',
          startsAt: stage.startsAt ? new Date(stage.startsAt) : null,
          endsAt: stage.endsAt ? new Date(stage.endsAt) : null,
        });
      }
    }
    if (replacePrizes) {
      const existingPrizes = await tx.select().from(contestPrizes).where(eq(contestPrizes.contestId, contestId));
      if (existingPrizes.some((prize) => prize.payoutId || prize.awardedToRegistrationId || prize.status !== 'planned')) {
        throw new KernelError('INVALID_STATE', 'Awarded or paid prizes cannot be replaced', 409);
      }
      await tx.delete(contestPrizes).where(eq(contestPrizes.contestId, contestId));
      for (const prize of input.prizes) {
        await tx.insert(contestPrizes).values({
          id: uuidv7(),
          contestId,
          rank: prize.rank,
          title: prize.title,
          prizeType: prize.prizeType,
          amountMinor: prize.prizeType === 'cash' ? BigInt(prize.amountMinor ?? '0') : prize.amountMinor ? BigInt(prize.amountMinor) : null,
          description: prize.description ?? null,
          status: 'planned',
        });
      }
    }
    if (replaceJudges) {
      const existingGeneral = await tx
        .select()
        .from(judgeAssignments)
        .where(and(eq(judgeAssignments.contestId, contestId), eq(judgeAssignments.category, 'general'), sql`${judgeAssignments.roundId} IS NULL`));
      const wanted = new Set(input.judgeIds);
      for (const assignment of existingGeneral) {
        if (!wanted.has(assignment.judgeId) && assignment.status !== 'completed') {
          await tx.update(judgeAssignments).set({ status: 'removed', updatedAt: new Date() }).where(eq(judgeAssignments.id, assignment.id));
        }
      }
      for (const judgeId of input.judgeIds) {
        const judgeRows = await tx.select({ id: judges.id }).from(judges).where(and(eq(judges.id, judgeId), sql`${judges.deletedAt} IS NULL`)).limit(1);
        if (!judgeRows[0]) throw new KernelError('NOT_FOUND', 'Judge not found', 404);
        if (!existingGeneral.some((assignment) => assignment.judgeId === judgeId && assignment.status !== 'removed')) {
          await this.assertNoContestConflict(judgeId, contestId, tx);
          await tx.insert(judgeAssignments).values({
            id: uuidv7(),
            judgeId,
            contestId,
            roundId: null,
            category: 'general',
            status: 'assigned',
          });
        }
      }
    }
  }

  async create(actor: RequestActor, input: ContestCreate) {
    const db = this.database.db;
    const slug = input.slug ?? slugify(input.title);
    const existingSlug = await db.select({ id: contests.id }).from(contests).where(eq(contests.slug, slug)).limit(1);
    if (existingSlug[0]) throw new KernelError('CONFLICT', 'A contest with this slug already exists', 409);
    const contestId = uuidv7();
    await db.transaction(async (tx) => {
      await tx.insert(contests).values({
        id: contestId,
        slug,
        title: input.title,
        season: input.season ?? null,
        description: input.description ?? null,
        prizePoolMinor: BigInt(input.prizePoolMinor),
        prizeDescription: input.prizeDescription ?? null,
        currency: input.currency.toUpperCase(),
        status: input.status,
        registrationCount: 0,
        stages: [],
        rules: encodeRules(input.rules, input.entryRules, input.categories),
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
        createdBy: actor.adminId,
      });
      await this.syncContestChildren(tx, contestId, input, input.status, true, true);
    });
    const created = await this.findContest(contestId);
    return { before: { note: input.reason }, contest: mapContest(created) };
  }

  async update(id: string, input: ContestUpdate) {
    const db = this.database.db;
    const existing = await this.findContest(id);
    const existingRules = parseRules(existing.rules);
    const changes: Partial<typeof contests.$inferInsert> = { updatedAt: new Date() };
    if (input.title !== undefined) changes.title = input.title;
    if (input.season !== undefined) changes.season = input.season;
    if (input.description !== undefined) changes.description = input.description;
    if (input.prizePoolMinor !== undefined) changes.prizePoolMinor = BigInt(input.prizePoolMinor);
    if (input.prizeDescription !== undefined) changes.prizeDescription = input.prizeDescription;
    if (input.currency !== undefined) changes.currency = input.currency.toUpperCase();
    if (input.status !== undefined) changes.status = input.status;
    if (input.startsAt !== undefined) changes.startsAt = input.startsAt;
    if (input.endsAt !== undefined) changes.endsAt = input.endsAt;
    if (input.rules !== undefined || input.entryRules !== undefined || input.categories !== undefined) {
      changes.rules = encodeRules(
        input.rules !== undefined ? input.rules : existingRules.notes,
        input.entryRules !== undefined ? input.entryRules : existingRules.entryRules,
        input.categories !== undefined ? input.categories : existingRules.categories,
      );
    }
    await db.transaction(async (tx) => {
      await tx.update(contests).set(changes).where(eq(contests.id, id));
      if (input.stages !== undefined) {
        const currentInput = {
          stages: input.stages,
          prizes: input.prizes ?? [],
          judgeIds: input.judgeIds ?? [],
          startsAt: input.startsAt ?? existing.startsAt ?? undefined,
        };
        await this.syncContestChildren(tx, id, currentInput, input.status ?? existing.status, input.prizes !== undefined, input.judgeIds !== undefined);
      } else {
        if (input.prizes !== undefined || input.judgeIds !== undefined) {
          const stageInput = {
            stages: (existing.stages as Array<{ stageNumber?: number; name: string; bracketSize?: number | null; judgeWeight: number; publicWeight: number; voteCostCoins: string | number; startsAt?: string | null; endsAt?: string | null }> | null)?.map((stage, index) => ({
              stageNumber: stage.stageNumber ?? index + 1,
              name: stage.name,
              bracketSize: stage.bracketSize ?? undefined,
              judgeWeight: stage.judgeWeight,
              publicWeight: stage.publicWeight,
              voteCostCoins: String(stage.voteCostCoins),
              startsAt: stage.startsAt ? new Date(stage.startsAt) : undefined,
              endsAt: stage.endsAt ? new Date(stage.endsAt) : undefined,
            })) ?? [],
            prizes: input.prizes ?? [],
            judgeIds: input.judgeIds ?? [],
            startsAt: input.startsAt ?? existing.startsAt ?? undefined,
          };
          if (stageInput.stages.length > 0) {
            await this.syncContestChildren(tx, id, stageInput, input.status ?? existing.status, input.prizes !== undefined, input.judgeIds !== undefined);
          }
        }
      }
    });
    const updated = await this.findContest(id);
    return {
      before: { title: existing.title, status: existing.status, prizePoolMinor: existing.prizePoolMinor.toString(), note: input.reason },
      contest: mapContest(updated),
    };
  }

  async contestAction(id: string, action: 'open' | 'close_registration' | 'cancel', reason: string) {
    const db = this.database.db;
    const existing = await this.findContest(id);
    if (['published', 'completed', 'cancelled'].includes(existing.status)) {
      throw new KernelError('INVALID_STATE', 'This contest can no longer change state', 409);
    }
    const status = action === 'open' ? 'open' : action === 'close_registration' ? 'judging' : 'cancelled';
    const updated = await db.update(contests).set({ status, updatedAt: new Date() }).where(eq(contests.id, id)).returning();
    const row = updated[0];
    if (!row) throw new KernelError('UNKNOWN', 'Could not update contest', 500);
    return { before: { status: existing.status, note: reason }, contest: mapContest(row) };
  }

  async listRegistrations(query: ContestRegistrationsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.contestId) filters.push(eq(contestRegistrations.contestId, query.contestId));
    if (query.stage) filters.push(eq(contestRegistrations.stage, query.stage));
    if (query.status) filters.push(eq(contestRegistrations.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(contestRegistrations.displayName, pattern),
        ilike(contestRegistrations.entryReference, pattern),
        ilike(contests.title, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(contestRegistrations)
        .innerJoin(contests, eq(contestRegistrations.contestId, contests.id))
        .leftJoin(users, eq(contestRegistrations.userId, users.id))
        .where(where),
      db
        .select({ registration: contestRegistrations, contestTitle: contests.title, userName: users.fullName, userHandle: users.handle })
        .from(contestRegistrations)
        .innerJoin(contests, eq(contestRegistrations.contestId, contests.id))
        .leftJoin(users, eq(contestRegistrations.userId, users.id))
        .where(where)
        .orderBy(desc(contestRegistrations.createdAt), asc(contestRegistrations.displayName))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => mapRegistration(row.registration, row.contestTitle, row.userName, row.userHandle)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async registrationAction(actor: RequestActor, id: string, action: 'approve' | 'reject' | 'qualify' | 'disqualify', reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ registration: contestRegistrations, contestTitle: contests.title, userName: users.fullName, userHandle: users.handle })
      .from(contestRegistrations)
      .innerJoin(contests, eq(contestRegistrations.contestId, contests.id))
      .leftJoin(users, eq(contestRegistrations.userId, users.id))
      .where(eq(contestRegistrations.id, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Contest registration not found', 404);
    const current = existing.registration.status;
    const allowed: Record<typeof action, string[]> = {
      approve: ['submitted', 'under_review'],
      reject: ['submitted', 'under_review', 'approved'],
      qualify: ['submitted', 'approved', 'qualified'],
      disqualify: ['submitted', 'under_review', 'approved', 'qualified'],
    };
    if (!allowed[action].includes(current)) {
      throw new KernelError('INVALID_STATE', `Cannot ${action} a registration with status ${current}`, 409, { from: current, action });
    }
    const status = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : action === 'qualify' ? 'qualified' : 'disqualified';
    const now = new Date();
    const updated = await db
      .update(contestRegistrations)
      .set({
        status,
        reviewedBy: actor.adminId,
        reviewedAt: now,
        rejectionReason: action === 'reject' || action === 'disqualify' ? reason : null,
        updatedAt: now,
      })
      .where(eq(contestRegistrations.id, id))
      .returning();
    const registration = updated[0];
    if (!registration) throw new KernelError('UNKNOWN', 'Could not update registration', 500);
    return {
      before: { status: current, note: reason, actorId: actor.adminId },
      registration: mapRegistration(registration, existing.contestTitle, existing.userName, existing.userHandle),
    };
  }

  async listRounds(query: ContestRoundsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.contestId) filters.push(eq(contestRounds.contestId, query.contestId));
    if (query.status) filters.push(eq(contestRounds.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(contestRounds.name, pattern), ilike(contests.title, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(contestRounds).innerJoin(contests, eq(contestRounds.contestId, contests.id)).where(where),
      db
        .select({ round: contestRounds, contestTitle: contests.title })
        .from(contestRounds)
        .innerJoin(contests, eq(contestRounds.contestId, contests.id))
        .where(where)
        .orderBy(asc(contests.title), asc(contestRounds.stageNumber))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => mapRound(row.round, row.contestTitle)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updateRound(id: string, input: ContestRoundUpdate) {
    const db = this.database.db;
    const rows = await db
      .select({ round: contestRounds, contestTitle: contests.title })
      .from(contestRounds)
      .innerJoin(contests, eq(contestRounds.contestId, contests.id))
      .where(eq(contestRounds.id, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Contest round not found', 404);
    const judgeWeight = input.judgeWeight ?? existing.round.judgeWeight;
    const publicWeight = input.publicWeight ?? existing.round.publicWeight;
    if (judgeWeight + publicWeight !== 100) {
      throw new KernelError('VALIDATION_ERROR', 'Judge and public weights must add up to 100', 400);
    }
    const changes: Partial<typeof contestRounds.$inferInsert> = { updatedAt: new Date() };
    if (input.status !== undefined) changes.status = input.status;
    if (input.judgeWeight !== undefined) changes.judgeWeight = input.judgeWeight;
    if (input.publicWeight !== undefined) changes.publicWeight = input.publicWeight;
    if (input.voteCostCoins !== undefined) changes.voteCostCoins = BigInt(input.voteCostCoins);
    if (input.startsAt !== undefined) changes.startsAt = input.startsAt;
    if (input.endsAt !== undefined) changes.endsAt = input.endsAt;
    const updated = await db.update(contestRounds).set(changes).where(eq(contestRounds.id, id)).returning();
    const round = updated[0];
    if (!round) throw new KernelError('UNKNOWN', 'Could not update contest round', 500);
    return {
      before: {
        status: existing.round.status,
        judgeWeight: existing.round.judgeWeight,
        publicWeight: existing.round.publicWeight,
        voteCostCoins: existing.round.voteCostCoins.toString(),
        note: input.reason,
      },
      round: mapRound(round, existing.contestTitle),
    };
  }

  private async loadSubmission(id: string) {
    const rows = await this.database.db
      .select({
        submission: contestSubmissions,
        contestTitle: contests.title,
        displayName: contestRegistrations.displayName,
        entryReference: contestRegistrations.entryReference,
        roundName: contestRounds.name,
      })
      .from(contestSubmissions)
      .innerJoin(contests, eq(contestSubmissions.contestId, contests.id))
      .innerJoin(contestRegistrations, eq(contestSubmissions.registrationId, contestRegistrations.id))
      .leftJoin(contestRounds, eq(contestSubmissions.roundId, contestRounds.id))
      .where(eq(contestSubmissions.id, id))
      .limit(1);
    return rows[0];
  }

  private mapSubmissionRow(row: NonNullable<Awaited<ReturnType<EngagementContestsService['loadSubmission']>>>) {
    const submission = row.submission;
    return {
      id: submission.id,
      contestId: submission.contestId,
      contestTitle: row.contestTitle,
      registrationId: submission.registrationId,
      contestantName: row.displayName ?? 'Contestant',
      entryReference: row.entryReference,
      roundId: submission.roundId,
      roundName: row.roundName,
      title: submission.title,
      mediaUrl: submission.mediaUrl,
      status: submission.status,
      score: submission.score?.toString() ?? null,
      qualified: submission.qualified,
      createdAt: submission.createdAt.toISOString(),
      updatedAt: submission.updatedAt.toISOString(),
    };
  }

  async listSubmissions(query: ContestSubmissionsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.contestId) filters.push(eq(contestSubmissions.contestId, query.contestId));
    if (query.roundId) filters.push(eq(contestSubmissions.roundId, query.roundId));
    if (query.status) filters.push(eq(contestSubmissions.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(contestSubmissions.title, pattern),
        ilike(contestRegistrations.displayName, pattern),
        ilike(contestRegistrations.entryReference, pattern),
        ilike(contests.title, pattern),
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(contestSubmissions)
        .innerJoin(contests, eq(contestSubmissions.contestId, contests.id))
        .innerJoin(contestRegistrations, eq(contestSubmissions.registrationId, contestRegistrations.id))
        .where(where),
      db
        .select({
          submission: contestSubmissions,
          contestTitle: contests.title,
          displayName: contestRegistrations.displayName,
          entryReference: contestRegistrations.entryReference,
          roundName: contestRounds.name,
        })
        .from(contestSubmissions)
        .innerJoin(contests, eq(contestSubmissions.contestId, contests.id))
        .innerJoin(contestRegistrations, eq(contestSubmissions.registrationId, contestRegistrations.id))
        .leftJoin(contestRounds, eq(contestSubmissions.roundId, contestRounds.id))
        .where(where)
        .orderBy(desc(contestSubmissions.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapSubmissionRow(row)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async submissionAction(actor: RequestActor, id: string, action: 'play' | 'score' | 'qualify' | 'disqualify', score: number | undefined, reason: string) {
    const existing = await this.loadSubmission(id);
    if (!existing) throw new KernelError('NOT_FOUND', 'Contest submission not found', 404);
    const db = this.database.db;
    const now = new Date();
    const changes: Partial<typeof contestSubmissions.$inferInsert> = { updatedAt: now };
    if (action === 'score') {
      if (score === undefined) throw new KernelError('VALIDATION_ERROR', 'Enter a score from 0 to 100', 400);
      changes.score = score.toFixed(2);
      changes.status = 'scored';
    }
    if (action === 'qualify') {
      changes.status = 'qualified';
      changes.qualified = true;
    }
    if (action === 'disqualify') {
      changes.status = 'disqualified';
      changes.qualified = false;
    }
    if (action === 'play') {
      return {
        before: { status: existing.submission.status, note: reason, actorId: actor.adminId },
        submission: this.mapSubmissionRow(existing),
        playbackUrl: existing.submission.mediaUrl,
      };
    }
    await db.update(contestSubmissions).set(changes).where(eq(contestSubmissions.id, id));
    const updated = await this.loadSubmission(id);
    if (!updated) throw new KernelError('UNKNOWN', 'Could not update submission', 500);
    return {
      before: { status: existing.submission.status, score: existing.submission.score?.toString() ?? null, note: reason, actorId: actor.adminId },
      submission: this.mapSubmissionRow(updated),
    };
  }

  async listVotes(query: ContestVotesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.contestId) filters.push(eq(contestVotes.contestId, query.contestId));
    if (query.roundId) filters.push(eq(contestVotes.roundId, query.roundId));
    if (query.verified !== undefined) filters.push(eq(contestVotes.isVerified, query.verified));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(contestRegistrations.displayName, pattern),
        ilike(contestRegistrations.entryReference, pattern),
        ilike(contests.title, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(contestVotes)
        .innerJoin(contests, eq(contestVotes.contestId, contests.id))
        .innerJoin(contestRounds, eq(contestVotes.roundId, contestRounds.id))
        .innerJoin(contestRegistrations, eq(contestVotes.registrationId, contestRegistrations.id))
        .leftJoin(users, eq(contestVotes.voterUserId, users.id))
        .where(where),
      db
        .select({
          vote: contestVotes,
          contestTitle: contests.title,
          roundName: contestRounds.name,
          stageNumber: contestRounds.stageNumber,
          displayName: contestRegistrations.displayName,
          entryReference: contestRegistrations.entryReference,
          voterName: users.fullName,
          voterHandle: users.handle,
        })
        .from(contestVotes)
        .innerJoin(contests, eq(contestVotes.contestId, contests.id))
        .innerJoin(contestRounds, eq(contestVotes.roundId, contestRounds.id))
        .innerJoin(contestRegistrations, eq(contestVotes.registrationId, contestRegistrations.id))
        .leftJoin(users, eq(contestVotes.voterUserId, users.id))
        .where(where)
        .orderBy(desc(contestVotes.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ vote, ...rest }) => ({
        id: vote.id,
        contestId: vote.contestId,
        contestTitle: rest.contestTitle,
        roundId: vote.roundId,
        roundName: rest.roundName,
        stageNumber: rest.stageNumber,
        registrationId: vote.registrationId,
        contestantName: rest.displayName ?? 'Contestant',
        entryReference: rest.entryReference,
        voterUserId: vote.voterUserId,
        voterName: rest.voterName ?? 'Unknown user',
        voterHandle: rest.voterHandle ?? 'unknown',
        voteCostCoins: vote.voteCostCoins.toString(),
        weight: vote.weight,
        isVerified: vote.isVerified,
        createdAt: vote.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async checkVotingAnomalies(contestId: string) {
    const contest = await this.findContest(contestId);
    const db = this.database.db;
    const [duplicateRows, unverifiedRows, outsideRows, totalRows, roundRows] = await Promise.all([
      db.execute<{ round_id: string; registration_id: string; voter_user_id: string; votes: number }>(sql`
        SELECT round_id, registration_id, voter_user_id, count(*)::int AS votes
          FROM contest_votes WHERE contest_id = ${contestId}
         GROUP BY round_id, registration_id, voter_user_id HAVING count(*) > 1
      `),
      db.execute<{ id: string; display_name: string | null }>(sql`
        SELECT v.id, r.display_name
          FROM contest_votes v
          LEFT JOIN contest_registrations r ON r.id = v.registration_id
          LEFT JOIN users u ON u.id = v.voter_user_id
         WHERE v.contest_id = ${contestId}
           AND (v.is_verified = false OR u.email_verified_at IS NULL)
      `),
      db.execute<{ id: string; display_name: string | null }>(sql`
        SELECT v.id, r.display_name
          FROM contest_votes v
          INNER JOIN contest_rounds cr ON cr.id = v.round_id
          LEFT JOIN contest_registrations r ON r.id = v.registration_id
         WHERE v.contest_id = ${contestId}
           AND ((cr.starts_at IS NOT NULL AND v.created_at < cr.starts_at)
             OR (cr.ends_at IS NOT NULL AND v.created_at > cr.ends_at)
             OR cr.status NOT IN ('open','voting'))
      `),
      db.select({ value: count() }).from(contestVotes).where(eq(contestVotes.contestId, contestId)),
      db
        .select({ id: contestRounds.id, stageNumber: contestRounds.stageNumber, name: contestRounds.name, status: contestRounds.status, startsAt: contestRounds.startsAt, endsAt: contestRounds.endsAt })
        .from(contestRounds)
        .where(eq(contestRounds.contestId, contestId))
        .orderBy(asc(contestRounds.stageNumber)),
    ]);
    return {
      contestId,
      contestTitle: contest.title,
      checkedAt: new Date().toISOString(),
      totalVotes: toNumber(totalRows[0]?.value),
      voteWindows: roundRows.map((round) => ({
        roundId: round.id,
        stageNumber: round.stageNumber,
        name: round.name,
        status: round.status,
        startsAt: isoText(round.startsAt),
        endsAt: isoText(round.endsAt),
      })),
      anomalies: {
        duplicates: duplicateRows.map((row) => ({
          roundId: row.round_id,
          registrationId: row.registration_id,
          voterUserId: row.voter_user_id,
          votes: Number(row.votes),
        })),
        unverified: unverifiedRows.map((row) => ({ voteId: row.id, contestantName: row.display_name })),
        outsideWindow: outsideRows.map((row) => ({ voteId: row.id, contestantName: row.display_name })),
      },
      ok: duplicateRows.length === 0 && unverifiedRows.length === 0 && outsideRows.length === 0,
    };
  }

  async checkVoteEligibility(contestId: string, input: ContestVoteEligibility) {
    const db = this.database.db;
    await this.findContest(contestId);
    const [roundRows, registrationRows, voterRows, existingRows, walletRows] = await Promise.all([
      db.select().from(contestRounds).where(and(eq(contestRounds.id, input.roundId), eq(contestRounds.contestId, contestId))).limit(1),
      db.select().from(contestRegistrations).where(and(eq(contestRegistrations.id, input.registrationId), eq(contestRegistrations.contestId, contestId))).limit(1),
      db.select().from(users).where(eq(users.id, input.voterUserId)).limit(1),
      db
        .select({ id: contestVotes.id })
        .from(contestVotes)
        .where(
          and(
            eq(contestVotes.roundId, input.roundId),
            eq(contestVotes.registrationId, input.registrationId),
            eq(contestVotes.voterUserId, input.voterUserId),
          ),
        )
        .limit(1),
      db.execute<{ balance: string }>(sql`
        SELECT COALESCE(sum(balance_minor), 0)::text AS balance FROM wallets
         WHERE user_id = ${input.voterUserId} AND kind = 'coin' AND currency = 'VCOIN'
      `),
    ]);
    const round = roundRows[0];
    if (!round) throw new KernelError('NOT_FOUND', 'Contest round not found for this contest', 404);
    if (!registrationRows[0]) throw new KernelError('NOT_FOUND', 'Contest registration not found for this contest', 404);
    const voter = voterRows[0];
    const voteCostCoins = round.voteCostCoins.toString();
    const base = { roundId: round.id, registrationId: input.registrationId, voterUserId: input.voterUserId, voteCostCoins };
    if (!voter) return { ...base, allowed: false, reasonCode: 'voter_not_found', message: 'Voter account was not found' };
    if (voter.status !== 'active' || (!voter.emailVerifiedAt && !voter.phoneVerifiedAt)) {
      return { ...base, allowed: false, reasonCode: 'unverified_voter', message: 'Only verified active accounts can vote' };
    }
    if (existingRows[0]) {
      return {
        ...base,
        allowed: false,
        reasonCode: 'duplicate_vote',
        message: 'One vote per contestant per stage. This voter already voted for this contestant in this stage.',
        existingVoteId: existingRows[0].id,
      };
    }
    const now = Date.now();
    if (!['open', 'voting'].includes(round.status) || (round.startsAt && round.startsAt.getTime() > now) || (round.endsAt && round.endsAt.getTime() < now)) {
      return { ...base, allowed: false, reasonCode: 'window_closed', message: 'The voting window for this stage is not open' };
    }
    const balance = BigInt(walletRows[0]?.balance ?? '0');
    if (balance < round.voteCostCoins) {
      return { ...base, allowed: false, reasonCode: 'insufficient_coins', message: 'The voter does not have enough V-Coins for this vote' };
    }
    return { ...base, allowed: true, reasonCode: 'eligible', message: 'Vote is eligible under the contest voting rules' };
  }

  async leaderboard(query: ContestLeaderboardQuery) {
    const db = this.database.db;
    const contestRows = query.contestId
      ? await db.select().from(contests).where(eq(contests.id, query.contestId)).limit(1)
      : await db.select().from(contests).orderBy(desc(contests.startsAt), desc(contests.createdAt)).limit(1);
    const contest = contestRows[0];
    if (!contest) throw new KernelError('NOT_FOUND', 'Contest not found', 404);
    const stageFilter = query.stage ? sql`AND r.stage <= ${query.stage}` : sql``;
    const rows = await db.execute<{
      registration_id: string;
      display_name: string | null;
      entry_reference: string | null;
      stage: number;
      registration_status: string;
      score: string;
      votes: number;
      vote_weight: number;
    }>(sql`
      SELECT r.id AS registration_id, r.display_name, r.entry_reference, r.stage, r.status AS registration_status,
             COALESCE(max(s.score), 0)::text AS score,
             count(DISTINCT v.id)::int AS votes,
             COALESCE(sum(v.weight), 0)::int AS vote_weight
        FROM contest_registrations r
        LEFT JOIN contest_submissions s ON s.registration_id = r.id AND s.contest_id = ${contest.id}
        LEFT JOIN contest_votes v ON v.registration_id = r.id AND v.contest_id = ${contest.id}
       WHERE r.contest_id = ${contest.id} ${stageFilter}
       GROUP BY r.id
      HAVING count(s.id) > 0 OR count(v.id) > 0
       ORDER BY COALESCE(max(s.score), 0) DESC, count(DISTINCT v.id) DESC, r.display_name ASC
       LIMIT 100
    `);
    return {
      contestId: contest.id,
      contestTitle: contest.title,
      contestStatus: contest.status,
      published: ['published', 'completed'].includes(contest.status),
      stage: query.stage ?? null,
      items: rows.map((row, index) => ({
        rank: index + 1,
        registrationId: row.registration_id,
        contestantName: row.display_name ?? 'Contestant',
        entryReference: row.entry_reference,
        stage: Number(row.stage),
        registrationStatus: row.registration_status,
        score: row.score,
        votes: Number(row.votes),
        voteWeight: Number(row.vote_weight),
      })),
    };
  }

  async publishLeaderboard(actor: RequestActor, contestId: string, reason: string) {
    const db = this.database.db;
    const existing = await this.findContest(contestId);
    if (existing.status === 'cancelled') throw new KernelError('INVALID_STATE', 'A cancelled contest has no leaderboard to publish', 409);
    const updated = await db
      .update(contests)
      .set({ status: 'published', updatedAt: new Date() })
      .where(eq(contests.id, contestId))
      .returning();
    const row = updated[0];
    if (!row) throw new KernelError('UNKNOWN', 'Could not publish leaderboard', 500);
    const leaderboard = await this.leaderboard({ contestId });
    return {
      before: { status: existing.status, note: reason, actorId: actor.adminId },
      contest: mapContest(row),
      leaderboard,
    };
  }

  async listPrizes(query: ContestPrizesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.contestId) filters.push(eq(contestPrizes.contestId, query.contestId));
    if (query.status) filters.push(eq(contestPrizes.status, query.status));
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(contestPrizes).where(where),
      db
        .select({
          prize: contestPrizes,
          contestTitle: contests.title,
          registrationName: contestRegistrations.displayName,
          payoutReference: creatorPayouts.reference,
          payoutStatus: creatorPayouts.status,
        })
        .from(contestPrizes)
        .innerJoin(contests, eq(contestPrizes.contestId, contests.id))
        .leftJoin(contestRegistrations, eq(contestPrizes.awardedToRegistrationId, contestRegistrations.id))
        .leftJoin(creatorPayouts, eq(contestPrizes.payoutId, creatorPayouts.id))
        .where(where)
        .orderBy(desc(contests.createdAt), asc(contestPrizes.rank))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ prize, contestTitle, registrationName, payoutReference, payoutStatus }) => ({
        id: prize.id,
        contestId: prize.contestId,
        contestTitle,
        rank: prize.rank,
        title: prize.title,
        prizeType: prize.prizeType,
        amountMinor: prize.amountMinor?.toString() ?? null,
        description: prize.description,
        status: prize.status,
        awardedToRegistrationId: prize.awardedToRegistrationId,
        awardedToName: registrationName,
        payoutId: prize.payoutId,
        payoutReference,
        payoutStatus,
        createdAt: prize.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async createPrizePayout(actor: RequestActor, prizeId: string, registrationId: string | undefined, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ prize: contestPrizes, contest: contests })
      .from(contestPrizes)
      .innerJoin(contests, eq(contestPrizes.contestId, contests.id))
      .where(eq(contestPrizes.id, prizeId))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Contest prize not found', 404);
    const prize = existing.prize;
    if (prize.prizeType !== 'cash') throw new KernelError('INVALID_STATE', 'Only cash prizes create a creator payout', 409);
    const amountMinor = prize.amountMinor;
    if (!amountMinor || amountMinor <= 0n) throw new KernelError('INVALID_STATE', 'This prize has no cash amount', 409);
    if (prize.payoutId) throw new KernelError('CONFLICT', 'A payout already exists for this prize', 409);
    if (prize.status === 'cancelled') throw new KernelError('INVALID_STATE', 'A cancelled prize cannot be paid', 409);
    const winnerId = registrationId ?? prize.awardedToRegistrationId;
    if (!winnerId) throw new KernelError('VALIDATION_ERROR', 'Choose the winning registration', 400);
    const winnerRows = await db
      .select({ registration: contestRegistrations })
      .from(contestRegistrations)
      .where(and(eq(contestRegistrations.id, winnerId), eq(contestRegistrations.contestId, prize.contestId)))
      .limit(1);
    const winner = winnerRows[0];
    if (!winner) throw new KernelError('NOT_FOUND', 'Winning registration not found for this contest', 404);
    const creatorRows = await db
      .select({ creator: creators, user: users })
      .from(creators)
      .innerJoin(users, eq(creators.userId, users.id))
      .where(and(eq(creators.userId, winner.registration.userId), sql`${creators.deletedAt} IS NULL`))
      .limit(1);
    const creator = creatorRows[0];
    if (!creator) {
      throw new KernelError('CONTESTANT_CREATOR_REQUIRED', 'The winning contestant needs a creator profile before a prize payout is created', 409);
    }
    const payoutId = uuidv7();
    const reference = `CP-PRIZE-${prize.id.slice(0, 8).toUpperCase()}`;
    await db.transaction(async (tx) => {
      await tx.insert(creatorPayouts).values({
        id: payoutId,
        creatorId: creator.creator.id,
        reference,
        amountMinor,
        currency: existing.contest.currency,
        status: 'pending',
        destination: { method: 'contest_prize', contestId: existing.contest.id, prizeId: prize.id },
        reason: `${existing.contest.title} · ${prize.title}: ${reason}`,
      });
      await tx.insert(creatorPayoutItems).values({
        id: uuidv7(),
        payoutId,
        sourceType: 'contest_prize',
        sourceId: prize.id,
        description: `${existing.contest.title} · ${prize.title} (${winner.registration.displayName ?? 'Contestant'})`,
        amountMinor,
      });
      await tx
        .update(contestPrizes)
        .set({ status: 'awarded', awardedToRegistrationId: winnerId, payoutId, updatedAt: new Date() })
        .where(eq(contestPrizes.id, prizeId));
    });
    return {
      before: { status: prize.status, awardedToRegistrationId: prize.awardedToRegistrationId, payoutId: prize.payoutId, note: reason, actorId: actor.adminId },
      prize: {
        id: prize.id,
        contestId: prize.contestId,
        rank: prize.rank,
        title: prize.title,
        prizeType: prize.prizeType,
        amountMinor: prize.amountMinor?.toString() ?? null,
        status: 'awarded',
        awardedToRegistrationId: winnerId,
        awardedToName: winner.registration.displayName,
        payoutId,
        payoutReference: reference,
        payoutStatus: 'pending',
      },
      payout: {
        id: payoutId,
        reference,
        amountMinor: amountMinor.toString(),
        currency: existing.contest.currency,
        status: 'pending',
        creatorId: creator.creator.id,
        creatorName: creator.user.fullName,
      },
    };
  }

  async reports(contestId?: string) {
    const db = this.database.db;
    const contestRows = contestId
      ? await db.select().from(contests).where(eq(contests.id, contestId)).limit(1)
      : await db.select().from(contests).orderBy(desc(contests.createdAt)).limit(1);
    const contest = contestRows[0];
    if (!contest) throw new KernelError('NOT_FOUND', 'Contest not found', 404);
    const id = contest.id;
    const [kpiRows, regRows, subRows, voteRows, prizeRows] = await Promise.all([
      db.execute<{
        registrations: number;
        approved: number;
        rejected: number;
        qualified: number;
        disqualified: number;
        submissions: number;
        scored_submissions: number;
        qualified_submissions: number;
        votes: number;
        verified_votes: number;
        rounds: number;
        open_rounds: number;
        judges: number;
        assignments: number;
        submitted_scores: number;
        open_conflicts: number;
        prizes: number;
      }>(sql`
        SELECT
          (SELECT count(*) FROM contest_registrations WHERE contest_id = ${id})::int AS registrations,
          (SELECT count(*) FROM contest_registrations WHERE contest_id = ${id} AND status = 'approved')::int AS approved,
          (SELECT count(*) FROM contest_registrations WHERE contest_id = ${id} AND status = 'rejected')::int AS rejected,
          (SELECT count(*) FROM contest_registrations WHERE contest_id = ${id} AND status = 'qualified')::int AS qualified,
          (SELECT count(*) FROM contest_registrations WHERE contest_id = ${id} AND status = 'disqualified')::int AS disqualified,
          (SELECT count(*) FROM contest_submissions WHERE contest_id = ${id})::int AS submissions,
          (SELECT count(*) FROM contest_submissions WHERE contest_id = ${id} AND score IS NOT NULL)::int AS scored_submissions,
          (SELECT count(*) FROM contest_submissions WHERE contest_id = ${id} AND qualified = true)::int AS qualified_submissions,
          (SELECT count(*) FROM contest_votes WHERE contest_id = ${id})::int AS votes,
          (SELECT count(*) FROM contest_votes WHERE contest_id = ${id} AND is_verified = true)::int AS verified_votes,
          (SELECT count(*) FROM contest_rounds WHERE contest_id = ${id})::int AS rounds,
          (SELECT count(*) FROM contest_rounds WHERE contest_id = ${id} AND status IN ('open','voting'))::int AS open_rounds,
          (SELECT count(DISTINCT judge_id) FROM judge_assignments WHERE contest_id = ${id} AND status <> 'removed')::int AS judges,
          (SELECT count(*) FROM judge_assignments WHERE contest_id = ${id} AND status <> 'removed')::int AS assignments,
          (SELECT count(*) FROM contest_scores WHERE contest_id = ${id} AND status = 'submitted')::int AS submitted_scores,
          (SELECT count(*) FROM judge_conflicts WHERE contest_id = ${id} AND status = 'open')::int AS open_conflicts,
          (SELECT count(*) FROM contest_prizes WHERE contest_id = ${id})::int AS prizes
      `),
      db.execute<{ status: string; count: number }>(sql`
        SELECT status, count(*)::int AS count FROM contest_registrations WHERE contest_id = ${id} GROUP BY status ORDER BY status
      `),
      db.execute<{ status: string; count: number }>(sql`
        SELECT status, count(*)::int AS count FROM contest_submissions WHERE contest_id = ${id} GROUP BY status ORDER BY status
      `),
      db.execute<{ round_name: string; stage_number: number; votes: number; verified: number }>(sql`
        SELECT cr.name AS round_name, cr.stage_number,
               count(v.id)::int AS votes,
               count(v.id) FILTER (WHERE v.is_verified = true)::int AS verified
          FROM contest_rounds cr
          LEFT JOIN contest_votes v ON v.round_id = cr.id
         WHERE cr.contest_id = ${id}
         GROUP BY cr.id, cr.name, cr.stage_number
         ORDER BY cr.stage_number
      `),
      db.execute<{ prize_type: string; count: number; amount_minor: string }>(sql`
        SELECT prize_type, count(*)::int AS count, COALESCE(sum(amount_minor), 0)::text AS amount_minor
          FROM contest_prizes WHERE contest_id = ${id} GROUP BY prize_type ORDER BY prize_type
      `),
    ]);
    const kpi = kpiRows[0];
    return {
      contestId: id,
      contestTitle: contest.title,
      status: contest.status,
      generatedAt: new Date().toISOString(),
      kpis: {
        registrations: toNumber(kpi?.registrations),
        approved: toNumber(kpi?.approved),
        rejected: toNumber(kpi?.rejected),
        qualified: toNumber(kpi?.qualified),
        disqualified: toNumber(kpi?.disqualified),
        submissions: toNumber(kpi?.submissions),
        scoredSubmissions: toNumber(kpi?.scored_submissions),
        qualifiedSubmissions: toNumber(kpi?.qualified_submissions),
        votes: toNumber(kpi?.votes),
        verifiedVotes: toNumber(kpi?.verified_votes),
        rounds: toNumber(kpi?.rounds),
        openRounds: toNumber(kpi?.open_rounds),
        judges: toNumber(kpi?.judges),
        assignments: toNumber(kpi?.assignments),
        submittedScores: toNumber(kpi?.submitted_scores),
        openConflicts: toNumber(kpi?.open_conflicts),
        prizes: toNumber(kpi?.prizes),
        prizePoolMinor: contest.prizePoolMinor.toString(),
        currency: contest.currency,
      },
      registrationsByStatus: regRows.map((row) => ({ status: row.status, count: Number(row.count) })),
      submissionsByStatus: subRows.map((row) => ({ status: row.status, count: Number(row.count) })),
      votesByRound: voteRows.map((row) => ({
        roundName: row.round_name,
        stageNumber: Number(row.stage_number),
        votes: Number(row.votes),
        verified: Number(row.verified),
      })),
      prizesByType: prizeRows.map((row) => ({ prizeType: row.prize_type, count: Number(row.count), amountMinor: row.amount_minor })),
    };
  }
}
