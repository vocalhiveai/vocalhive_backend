import { Injectable } from '@nestjs/common';
import { and, battleParticipants, battles, battleVotes, collaborations, count, desc, djProfiles, djShows, eq, ilike, inArray, or, sql, users, uuidv7, type SQL } from '@vocalhive/db';
import type {
  MixhiveBattleCreate,
  MixhiveBattleUpdate,
  MixhiveBattlesQuery,
  MixhiveCollaborationCreate,
  MixhiveCollaborationUpdate,
  MixhiveCollaborationsQuery,
  MixhiveVotesQuery,
} from '@vocalhive/contracts';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './mixhive-query.js';

type BattleRow = typeof battles.$inferSelect;
type ParticipantRow = typeof battleParticipants.$inferSelect;
type ParticipantItem = {
  id: string;
  battleId: string;
  djId: string;
  djName: string;
  votes: number;
  giftCoins: string;
};

/** Mixhive battles, votes, results/leaderboard and collaborations. */
@Injectable()
export class MixhiveBattlesService {
  constructor(private readonly database: DatabaseService) {}

  private mapParticipant(participant: ParticipantRow, stageName: string | null): ParticipantItem {
    return {
      id: participant.id,
      battleId: participant.battleId,
      djId: participant.djId,
      djName: stageName ?? '',
      votes: participant.votes,
      giftCoins: participant.giftCoins.toString(),
    };
  }

  private async participantsFor(battleIds: string[]) {
    const map = new Map<string, ParticipantItem[]>();
    if (battleIds.length === 0) return map;
    const rows = await this.database.db
      .select({ participant: battleParticipants, stageName: djProfiles.stageName })
      .from(battleParticipants)
      .innerJoin(djProfiles, eq(battleParticipants.djId, djProfiles.id))
      .where(inArray(battleParticipants.battleId, battleIds));
    for (const row of rows) {
      const list = map.get(row.participant.battleId) ?? [];
      list.push(this.mapParticipant(row.participant, row.stageName));
      map.set(row.participant.battleId, list);
    }
    return map;
  }

  private mapBattle(
    battle: BattleRow,
    names: { djA: string | null; djB: string | null; winner: string | null },
    participants: ParticipantItem[],
  ) {
    return {
      id: battle.id,
      title: battle.title,
      djAId: battle.djAId,
      djAName: names.djA ?? '',
      djBId: battle.djBId,
      djBName: names.djB ?? '',
      scheduledAt: isoText(battle.scheduledAt),
      startedAt: isoText(battle.startedAt),
      endedAt: isoText(battle.endedAt),
      status: battle.status,
      rules: battle.rules,
      winnerDjId: battle.winnerDjId,
      winnerName: names.winner,
      participants,
      totalVotes: participants.reduce((sum, item) => sum + item.votes, 0),
      totalGiftCoins: participants.reduce((sum, item) => sum + BigInt(item.giftCoins), 0n).toString(),
      createdAt: battle.createdAt.toISOString(),
    };
  }

  private namesFromParticipants(battle: BattleRow, participants: ParticipantItem[]) {
    return {
      djA: participants.find((item) => item.djId === battle.djAId)?.djName ?? null,
      djB: participants.find((item) => item.djId === battle.djBId)?.djName ?? null,
      winner: battle.winnerDjId ? participants.find((item) => item.djId === battle.winnerDjId)?.djName ?? null : null,
    };
  }

  private async getBattle(id: string) {
    const db = this.database.db;
    const rows = await db.select().from(battles).where(eq(battles.id, id)).limit(1);
    const battle = rows[0];
    if (!battle) throw new KernelError('NOT_FOUND', 'Battle not found', 404);
    const participantsMap = await this.participantsFor([id]);
    const participants = participantsMap.get(id) ?? [];
    return {
      battle,
      item: this.mapBattle(battle, this.namesFromParticipants(battle, participants), participants),
    };
  }

  async list(query: MixhiveBattlesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(battles.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(battles.title, pattern),
        sql`EXISTS (SELECT 1 FROM battle_participants bp JOIN dj_profiles p ON p.id = bp.dj_id WHERE bp.battle_id = ${battles.id} AND p.stage_name ILIKE ${pattern})`,
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(battles).where(where),
      db
        .select()
        .from(battles)
        .where(where)
        .orderBy(desc(battles.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const participants = await this.participantsFor(rows.map((battle) => battle.id));
    return {
      items: rows.map((battle) => {
        const list = participants.get(battle.id) ?? [];
        return this.mapBattle(battle, this.namesFromParticipants(battle, list), list);
      }),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async create(input: MixhiveBattleCreate) {
    const db = this.database.db;
    const profiles = await db
      .select({ id: djProfiles.id })
      .from(djProfiles)
      .where(or(eq(djProfiles.id, input.djAId), eq(djProfiles.id, input.djBId)));
    if (profiles.length < 2) throw new KernelError('VALIDATION_ERROR', 'Choose two existing DJ profiles', 400);
    const id = uuidv7();
    await db.transaction(async (tx) => {
      await tx.insert(battles).values({
        id,
        title: input.title,
        djAId: input.djAId,
        djBId: input.djBId,
        scheduledAt: input.scheduledAt ?? null,
        status: 'draft',
        rules: input.rules ?? { sample: true, rounds: 3 },
      });
      await tx.insert(battleParticipants).values([
        { id: uuidv7(), battleId: id, djId: input.djAId },
        { id: uuidv7(), battleId: id, djId: input.djBId },
      ]);
    });
    return { before: { note: input.reason }, battle: (await this.getBattle(id)).item };
  }

  async update(id: string, input: MixhiveBattleUpdate) {
    const db = this.database.db;
    const existing = await this.getBattle(id);
    if (!['draft', 'scheduled'].includes(existing.battle.status)) {
      throw new KernelError('INVALID_STATE', 'Only draft or scheduled battles can be edited', 409);
    }
    const nextA = input.djAId ?? existing.battle.djAId;
    const nextB = input.djBId ?? existing.battle.djBId;
    if (nextA === nextB) throw new KernelError('VALIDATION_ERROR', 'Choose two different DJs', 400);
    if (input.djAId || input.djBId) {
      if (existing.battle.status !== 'draft') throw new KernelError('INVALID_STATE', 'DJs can only change while the battle is a draft', 409);
      const profiles = await db
        .select({ id: djProfiles.id })
        .from(djProfiles)
        .where(or(eq(djProfiles.id, nextA), eq(djProfiles.id, nextB)));
      if (profiles.length < 2) throw new KernelError('VALIDATION_ERROR', 'Choose two existing DJ profiles', 400);
    }
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(battles)
        .set({
          title: input.title ?? existing.battle.title,
          djAId: nextA,
          djBId: nextB,
          scheduledAt: input.scheduledAt ?? existing.battle.scheduledAt,
          rules: input.rules ?? existing.battle.rules,
          updatedAt: now,
        })
        .where(eq(battles.id, id));
      if (input.djAId || input.djBId) {
        await tx.delete(battleParticipants).where(eq(battleParticipants.battleId, id));
        await tx.insert(battleParticipants).values([
          { id: uuidv7(), battleId: id, djId: nextA },
          { id: uuidv7(), battleId: id, djId: nextB },
        ]);
      }
    });
    return { before: { title: existing.battle.title, status: existing.battle.status, note: input.reason }, battle: (await this.getBattle(id)).item };
  }

  async action(id: string, action: 'start' | 'close-voting' | 'publish-results' | 'cancel') {
    const db = this.database.db;
    const existing = await this.getBattle(id);
    const current = existing.battle;
    const now = new Date();
    const changes: Partial<typeof battles.$inferInsert> = { updatedAt: now };
    if (action === 'start') {
      if (!['draft', 'scheduled'].includes(current.status)) throw new KernelError('INVALID_STATE', 'Only draft or scheduled battles can start', 409);
      changes.status = 'live';
      changes.startedAt = now;
    } else if (action === 'close-voting') {
      if (current.status !== 'live') throw new KernelError('INVALID_STATE', 'Only a live battle can close voting', 409);
      changes.status = 'voting_closed';
      changes.endedAt = now;
    } else if (action === 'publish-results') {
      if (current.status !== 'voting_closed') throw new KernelError('INVALID_STATE', 'Close voting before publishing results', 409);
      const participants = existing.item.participants;
      const sorted = [...participants].sort((a, b) => b.votes - a.votes || Number(BigInt(b.giftCoins) - BigInt(a.giftCoins)));
      const winner = sorted[0];
      const runnerUp = sorted[1];
      if (winner && runnerUp && winner.votes === runnerUp.votes && winner.giftCoins === runnerUp.giftCoins) {
        changes.winnerDjId = null;
      } else {
        changes.winnerDjId = winner?.djId ?? null;
      }
      changes.status = 'completed';
    } else {
      if (!['draft', 'scheduled', 'live'].includes(current.status)) {
        throw new KernelError('INVALID_STATE', 'This battle can no longer be cancelled', 409);
      }
      changes.status = 'cancelled';
      changes.endedAt = now;
    }
    await db.update(battles).set(changes).where(eq(battles.id, id));
    return { before: { status: current.status }, battle: (await this.getBattle(id)).item };
  }

  async listVotes(query: MixhiveVotesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.battleId) filters.push(eq(battleVotes.battleId, query.battleId));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(battles.title, pattern), ilike(users.fullName, pattern), ilike(djProfiles.stageName, pattern));
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(battleVotes)
        .innerJoin(battles, eq(battleVotes.battleId, battles.id))
        .innerJoin(users, eq(battleVotes.voterUserId, users.id))
        .leftJoin(djProfiles, eq(battleVotes.participantDjId, djProfiles.id))
        .where(where),
      db
        .select({
          vote: battleVotes,
          battleTitle: battles.title,
          voterName: users.fullName,
          djName: djProfiles.stageName,
        })
        .from(battleVotes)
        .innerJoin(battles, eq(battleVotes.battleId, battles.id))
        .innerJoin(users, eq(battleVotes.voterUserId, users.id))
        .leftJoin(djProfiles, eq(battleVotes.participantDjId, djProfiles.id))
        .where(where)
        .orderBy(desc(battleVotes.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ vote, battleTitle, voterName, djName }) => ({
        id: vote.id,
        battleId: vote.battleId,
        battleTitle,
        voterUserId: vote.voterUserId,
        voterName,
        participantDjId: vote.participantDjId,
        djName,
        weight: vote.weight,
        createdAt: vote.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async leaderboard() {
    const rows = await this.database.db.execute<{
      id: string;
      stage_name: string;
      wins: number;
      votes: number;
      gift_coins: string;
    }>(sql`
      SELECT p.id, p.stage_name,
             (SELECT count(*) FROM battles b WHERE b.winner_dj_id = p.id AND b.status = 'completed')::int AS wins,
             (SELECT COALESCE(sum(bp.votes), 0) FROM battle_participants bp WHERE bp.dj_id = p.id)::int AS votes,
             (SELECT COALESCE(sum(bp.gift_coins), 0) FROM battle_participants bp WHERE bp.dj_id = p.id)::text AS gift_coins
        FROM dj_profiles p
       WHERE p.deleted_at IS NULL
       ORDER BY wins DESC, votes DESC, p.stage_name
       LIMIT 100
    `);
    return {
      items: rows.map((row, index) => ({
        rank: index + 1,
        id: row.id,
        stageName: row.stage_name,
        wins: Number(row.wins ?? 0),
        votes: Number(row.votes ?? 0),
        giftCoins: row.gift_coins,
      })),
    };
  }

  private mapCollaboration(
    collaboration: typeof collaborations.$inferSelect,
    hostName: string | null,
    djName: string | null,
    showTitle: string | null,
  ) {
    return {
      id: collaboration.id,
      title: collaboration.title,
      hostUserId: collaboration.hostUserId,
      hostName: hostName ?? '',
      collaboratorDjId: collaboration.collaboratorDjId,
      collaboratorDjName: djName,
      showId: collaboration.showId,
      showTitle,
      status: collaboration.status,
      scheduledAt: isoText(collaboration.scheduledAt),
      createdAt: collaboration.createdAt.toISOString(),
    };
  }

  async listCollaborations(query: MixhiveCollaborationsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(collaborations.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(collaborations.title, pattern), ilike(users.fullName, pattern), ilike(djProfiles.stageName, pattern));
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(collaborations)
        .innerJoin(users, eq(collaborations.hostUserId, users.id))
        .leftJoin(djProfiles, eq(collaborations.collaboratorDjId, djProfiles.id))
        .where(where),
      db
        .select({
          collaboration: collaborations,
          hostName: users.fullName,
          djName: djProfiles.stageName,
          showTitle: djShows.title,
        })
        .from(collaborations)
        .innerJoin(users, eq(collaborations.hostUserId, users.id))
        .leftJoin(djProfiles, eq(collaborations.collaboratorDjId, djProfiles.id))
        .leftJoin(djShows, eq(collaborations.showId, djShows.id))
        .where(where)
        .orderBy(desc(collaborations.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => this.mapCollaboration(row.collaboration, row.hostName, row.djName, row.showTitle)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  private async collaborationItem(id: string) {
    const rows = await this.database.db
      .select({
        collaboration: collaborations,
        hostName: users.fullName,
        djName: djProfiles.stageName,
        showTitle: djShows.title,
      })
      .from(collaborations)
      .innerJoin(users, eq(collaborations.hostUserId, users.id))
      .leftJoin(djProfiles, eq(collaborations.collaboratorDjId, djProfiles.id))
      .leftJoin(djShows, eq(collaborations.showId, djShows.id))
      .where(eq(collaborations.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Collaboration not found', 404);
    return this.mapCollaboration(row.collaboration, row.hostName, row.djName, row.showTitle);
  }

  async createCollaboration(input: MixhiveCollaborationCreate) {
    const db = this.database.db;
    const hostRows = await db.select({ id: users.id }).from(users).where(eq(users.id, input.hostUserId)).limit(1);
    if (!hostRows[0]) throw new KernelError('VALIDATION_ERROR', 'Host user not found', 400);
    if (input.collaboratorDjId) {
      const djRows = await db.select({ id: djProfiles.id }).from(djProfiles).where(eq(djProfiles.id, input.collaboratorDjId)).limit(1);
      if (!djRows[0]) throw new KernelError('VALIDATION_ERROR', 'Collaborator DJ not found', 400);
    }
    if (input.showId) {
      const showRows = await db.select({ id: djShows.id }).from(djShows).where(eq(djShows.id, input.showId)).limit(1);
      if (!showRows[0]) throw new KernelError('VALIDATION_ERROR', 'Show not found', 400);
    }
    const id = uuidv7();
    await db.insert(collaborations).values({
      id,
      title: input.title,
      hostUserId: input.hostUserId,
      collaboratorDjId: input.collaboratorDjId ?? null,
      showId: input.showId ?? null,
      status: input.status,
      scheduledAt: input.scheduledAt ?? null,
    });
    return { before: { note: input.reason }, collaboration: await this.collaborationItem(id) };
  }

  async updateCollaboration(id: string, input: MixhiveCollaborationUpdate) {
    const db = this.database.db;
    const rows = await db.select().from(collaborations).where(eq(collaborations.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Collaboration not found', 404);
    if (input.collaboratorDjId) {
      const djRows = await db.select({ id: djProfiles.id }).from(djProfiles).where(eq(djProfiles.id, input.collaboratorDjId)).limit(1);
      if (!djRows[0]) throw new KernelError('VALIDATION_ERROR', 'Collaborator DJ not found', 400);
    }
    if (input.showId) {
      const showRows = await db.select({ id: djShows.id }).from(djShows).where(eq(djShows.id, input.showId)).limit(1);
      if (!showRows[0]) throw new KernelError('VALIDATION_ERROR', 'Show not found', 400);
    }
    await db
      .update(collaborations)
      .set({
        title: input.title ?? existing.title,
        collaboratorDjId: input.collaboratorDjId ?? existing.collaboratorDjId,
        showId: input.showId ?? existing.showId,
        scheduledAt: input.scheduledAt ?? existing.scheduledAt,
        status: input.status ?? existing.status,
        updatedAt: new Date(),
      })
      .where(eq(collaborations.id, id));
    return { before: { status: existing.status, note: input.reason }, collaboration: await this.collaborationItem(id) };
  }
}

