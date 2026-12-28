import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  isNull,
  or,
  sql,
  type SQL,
  creatorPayouts,
  creators,
  kycVerifications,
  tracks,
  userProfiles,
  users,
} from '@vocalhive/db';
import type { PeopleCreatorDetail, PeopleCreatorListItem, PeopleCreatorsQuery } from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { StorageService } from '../../../platform/infrastructure/storage.service.js';
import { PeopleEventsService } from './people-events.service.js';
import { mapKycRecord } from './people-kyc.js';
import { escapeLike, toNumber } from './people-query.js';

type CreatorRow = typeof creators.$inferSelect;
type UserRow = typeof users.$inferSelect;

function mapCreator(creator: CreatorRow, user: UserRow): PeopleCreatorListItem {
  return {
    id: creator.id,
    userId: creator.userId,
    displayName: user.fullName,
    handle: user.handle,
    email: user.email,
    creatorType: creator.creatorType,
    status: creator.status,
    followersCount: creator.followersCount,
    totalEarningsMinor: creator.totalEarningsMinor.toString(),
    currency: creator.currency,
    featured: creator.featured,
    verifiedAt: creator.verifiedAt?.toISOString() ?? null,
    rejectionReason: creator.rejectionReason,
    createdAt: creator.createdAt.toISOString(),
    isSample: creator.isSample,
  };
}

@Injectable()
export class PeopleCreatorsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly storage: StorageService,
    private readonly events: PeopleEventsService,
  ) {}

  async list(query: PeopleCreatorsQuery) {
    const conditions: SQL[] = [isNull(creators.deletedAt)];
    if (query.status) conditions.push(eq(creators.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(users.fullName, pattern), ilike(users.handle, pattern), ilike(users.email, pattern));
      if (match) conditions.push(match);
    }
    const where = and(...conditions);
    const order =
      query.sort === 'name'
        ? users.fullName
        : query.sort === 'followers'
          ? desc(creators.followersCount)
          : query.sort === 'earnings'
            ? desc(creators.totalEarningsMinor)
            : desc(creators.createdAt);

    const [totalRows, statsRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(creators)
        .innerJoin(users, eq(creators.userId, users.id))
        .where(where),
      this.database.db.execute<{ total: number; verified: number; pending: number; top_earnings: string }>(sql`
        SELECT
          count(*)::int AS total,
          count(*) FILTER (WHERE status = 'verified')::int AS verified,
          count(*) FILTER (WHERE status = 'pending')::int AS pending,
          COALESCE(MAX(total_earnings_minor), 0)::text AS top_earnings
        FROM creators WHERE deleted_at IS NULL
      `),
      this.database.db
        .select({ creator: creators, user: users })
        .from(creators)
        .innerJoin(users, eq(creators.userId, users.id))
        .where(where)
        .orderBy(order)
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    const stats = statsRows[0];
    return {
      items: rows.map((row) => mapCreator(row.creator, row.user)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        stats: {
          total: toNumber(stats?.total),
          verified: toNumber(stats?.verified),
          pendingApproval: toNumber(stats?.pending),
          topEarningsMinor: String(stats?.top_earnings ?? '0'),
        },
      },
    };
  }

  async detail(creatorId: string): Promise<PeopleCreatorDetail> {
    const { creator, user } = await this.loadCreator(creatorId);
    const [profileRows, payoutRows, payoutStatsRows, giftRows, trackRows, kycRows] = await Promise.all([
      this.database.db.select().from(userProfiles).where(eq(userProfiles.userId, user.id)).limit(1),
      this.database.db
        .select()
        .from(creatorPayouts)
        .where(eq(creatorPayouts.creatorId, creatorId))
        .orderBy(desc(creatorPayouts.createdAt))
        .limit(25),
      this.database.db.execute<{ count: number; paid: string; pending: string }>(sql`
        SELECT
          count(*)::int AS count,
          COALESCE(SUM(amount_minor) FILTER (WHERE status = 'paid'), 0)::text AS paid,
          COALESCE(SUM(amount_minor) FILTER (WHERE status IN ('pending', 'approved', 'held')), 0)::text AS pending
        FROM creator_payouts WHERE creator_id = ${creatorId}
      `),
      this.database.db.execute<{ count: number; coins: string }>(sql`
        SELECT count(*)::int AS count, COALESCE(SUM(coins_total), 0)::text AS coins
        FROM gift_transactions WHERE receiver_user_id = ${user.id} AND status = 'completed'
      `),
      this.database.db
        .select()
        .from(tracks)
        .where(and(eq(tracks.ownerUserId, user.id), isNull(tracks.deletedAt)))
        .orderBy(desc(tracks.createdAt))
        .limit(10),
      this.database.db
        .select()
        .from(kycVerifications)
        .where(eq(kycVerifications.userId, user.id))
        .orderBy(desc(kycVerifications.createdAt)),
    ]);
    const profile = profileRows[0] ?? null;
    const payoutStats = payoutStatsRows[0];
    const base = mapCreator(creator, user);
    return {
      ...base,
      profile: {
        bio: profile?.bio ?? null,
        country: profile?.country ?? null,
        region: profile?.region ?? null,
        city: profile?.city ?? null,
        emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
        phoneVerifiedAt: user.phoneVerifiedAt?.toISOString() ?? null,
        kycTier: user.kycTier,
      },
      earnings: {
        totalEarningsMinor: creator.totalEarningsMinor.toString(),
        paidPayoutsMinor: String(payoutStats?.paid ?? '0'),
        pendingPayoutsMinor: String(payoutStats?.pending ?? '0'),
        payoutCount: toNumber(payoutStats?.count),
      },
      giftStats: {
        giftsReceivedCount: toNumber(giftRows[0]?.count),
        coinsReceived: String(giftRows[0]?.coins ?? '0'),
      },
      payouts: payoutRows.map((row) => ({
        id: row.id,
        reference: row.reference,
        amountMinor: row.amountMinor.toString(),
        currency: row.currency,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
        paidAt: row.paidAt?.toISOString() ?? null,
      })),
      tracks: trackRows.map((row) => ({
        id: row.id,
        title: row.title,
        status: row.status,
        streamCount: row.streamCount.toString(),
        createdAt: row.createdAt.toISOString(),
      })),
      audience: {
        followersCount: creator.followersCount,
        country: profile?.country ?? null,
        region: profile?.region ?? null,
        city: profile?.city ?? null,
      },
      kycVerifications: await Promise.all(kycRows.map((row) => mapKycRecord(this.storage, row))),
    };
  }

  async verify(actor: RequestActor, creatorId: string) {
    const { creator, user } = await this.loadCreator(creatorId);
    if (creator.status === 'verified') throw new KernelError('CREATOR_ALREADY_VERIFIED', 'Creator is already verified', 409);
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(creators)
        .set({ status: 'verified', verifiedAt: now, verifiedBy: actor.adminId, rejectionReason: null, updatedAt: now })
        .where(eq(creators.id, creatorId));
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'people.creator.verified',
        aggregateType: 'creator',
        aggregateId: creatorId,
        userId: user.id,
        templateKey: 'creator_verified',
        title: 'Your creator account is verified',
        body: 'You can now publish and earn on VocalHive.',
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: creator.status, verifiedAt: creator.verifiedAt?.toISOString() ?? null },
      creator: mapCreator(await this.reloadCreator(creatorId), user),
    };
  }

  async reject(creatorId: string, reason: string) {
    const { creator, user } = await this.loadCreator(creatorId);
    if (creator.status === 'rejected') throw new KernelError('CREATOR_ALREADY_REJECTED', 'Creator is already rejected', 409);
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(creators)
        .set({ status: 'rejected', verifiedAt: null, verifiedBy: null, rejectionReason: reason, updatedAt: now })
        .where(eq(creators.id, creatorId));
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'people.creator.rejected',
        aggregateType: 'creator',
        aggregateId: creatorId,
        userId: user.id,
        templateKey: 'creator_rejected',
        title: 'Your creator application was rejected',
        body: `Your creator application was rejected. Reason: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: creator.status, rejectionReason: creator.rejectionReason },
      creator: mapCreator(await this.reloadCreator(creatorId), user),
    };
  }

  async suspend(creatorId: string, reason: string) {
    const { creator, user } = await this.loadCreator(creatorId);
    if (creator.status === 'suspended') throw new KernelError('CREATOR_ALREADY_SUSPENDED', 'Creator is already suspended', 409);
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(creators)
        .set({ status: 'suspended', rejectionReason: reason, updatedAt: now })
        .where(eq(creators.id, creatorId));
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'people.creator.suspended',
        aggregateType: 'creator',
        aggregateId: creatorId,
        userId: user.id,
        templateKey: 'creator_suspended',
        title: 'Your creator account was suspended',
        body: `Your creator account was suspended. Reason: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: creator.status, rejectionReason: creator.rejectionReason },
      creator: mapCreator(await this.reloadCreator(creatorId), user),
    };
  }

  async setFeatured(creatorId: string, featured: boolean) {
    const { creator, user } = await this.loadCreator(creatorId);
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx.update(creators).set({ featured, updatedAt: now }).where(eq(creators.id, creatorId));
      outboxId = await this.events.queueNotification(tx, {
        eventType: featured ? 'people.creator.featured' : 'people.creator.unfeatured',
        aggregateType: 'creator',
        aggregateId: creatorId,
        userId: user.id,
        templateKey: featured ? 'creator_featured' : 'creator_unfeatured',
        title: featured ? 'You are now a featured creator' : 'Featured creator status removed',
        body: featured
          ? 'Your creator profile is now featured on VocalHive.'
          : 'Your creator profile is no longer featured on VocalHive.',
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { featured: creator.featured },
      creator: mapCreator(await this.reloadCreator(creatorId), user),
    };
  }

  private async loadCreator(creatorId: string): Promise<{ creator: CreatorRow; user: UserRow }> {
    const rows = await this.database.db
      .select({ creator: creators, user: users })
      .from(creators)
      .innerJoin(users, eq(creators.userId, users.id))
      .where(and(eq(creators.id, creatorId), isNull(creators.deletedAt)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('CREATOR_NOT_FOUND', 'Creator not found', 404);
    return row;
  }

  private async reloadCreator(creatorId: string): Promise<CreatorRow> {
    return (await this.loadCreator(creatorId)).creator;
  }
}
