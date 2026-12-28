import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
  auditLogs,
  kycVerifications,
  moderationCases,
  securityEvents,
  supportTickets,
  userProfiles,
  userSessions,
  userStatusHistory,
  users,
  wallets,
} from '@vocalhive/db';
import type {
  PeopleKycRecord,
  PeopleUserDetail,
  PeopleUserListItem,
  PeopleUsersQuery,
  PeopleWalletSummary,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { StorageService } from '../../../platform/infrastructure/storage.service.js';
import { PeopleEventsService } from './people-events.service.js';
import { mapKycRecord } from './people-kyc.js';
import { escapeLike, toNumber } from './people-query.js';

type UserRow = typeof users.$inferSelect;
type ProfileRow = typeof userProfiles.$inferSelect;
type WalletRow = typeof wallets.$inferSelect;

function statusSnapshot(user: UserRow) {
  return {
    status: user.status,
    suspendedAt: user.suspendedAt?.toISOString() ?? null,
    suspensionReason: user.suspensionReason,
  };
}

function mapWallet(row: WalletRow): PeopleWalletSummary {
  return {
    id: row.id,
    walletCode: row.walletCode,
    kind: row.kind,
    currency: row.currency,
    balanceMinor: row.balanceMinor.toString(),
    status: row.status,
    lastActivityAt: row.lastActivityAt?.toISOString() ?? null,
  };
}

function mapUser(row: UserRow, kycStatus: PeopleUserListItem['kycStatus'], walletRows: PeopleWalletSummary[]): PeopleUserListItem {
  return {
    id: row.id,
    fullName: row.fullName,
    handle: row.handle,
    email: row.email,
    phone: row.phone,
    status: row.status,
    kycTier: row.kycTier,
    kycStatus,
    wallets: walletRows,
    joinedAt: row.createdAt.toISOString(),
    lastActiveAt: row.lastActiveAt?.toISOString() ?? null,
    suspendedAt: row.suspendedAt?.toISOString() ?? null,
    suspensionReason: row.suspensionReason,
    isSample: row.isSample,
  };
}

@Injectable()
export class PeopleUsersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly storage: StorageService,
    private readonly events: PeopleEventsService,
  ) {}

  async list(query: PeopleUsersQuery) {
    const conditions: SQL[] = [isNull(users.deletedAt)];
    if (query.status) conditions.push(eq(users.status, query.status));
    if (query.kycStatus) {
      conditions.push(
        sql`(SELECT ${kycVerifications.status} FROM ${kycVerifications} WHERE ${kycVerifications.userId} = ${users.id} ORDER BY ${kycVerifications.createdAt} DESC LIMIT 1) = ${query.kycStatus}`,
      );
    }
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
        ilike(users.email, pattern),
        ilike(users.phone, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = and(...conditions);
    const order =
      query.sort === 'name'
        ? users.fullName
        : query.sort === 'last_active'
          ? desc(users.lastActiveAt)
          : desc(users.createdAt);

    const [totalRows, statsRows, rows] = await Promise.all([
      this.database.db.select({ value: count() }).from(users).where(where),
      this.database.db.execute<{ total: number; active: number; suspended: number; kyc_pending: number }>(sql`
        SELECT
          count(*)::int AS total,
          count(*) FILTER (WHERE status = 'active')::int AS active,
          count(*) FILTER (WHERE status = 'suspended')::int AS suspended,
          (SELECT count(DISTINCT user_id)::int FROM kyc_verifications WHERE status = 'pending') AS kyc_pending
        FROM users WHERE deleted_at IS NULL
      `),
      this.database.db
        .select()
        .from(users)
        .where(where)
        .orderBy(order)
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    const stats = statsRows[0];
    const ids = rows.map((row) => row.id);
    const [kycRows, walletRows] = ids.length
      ? await Promise.all([
          this.database.db
            .select()
            .from(kycVerifications)
            .where(inArray(kycVerifications.userId, ids))
            .orderBy(desc(kycVerifications.createdAt)),
          this.database.db.select().from(wallets).where(inArray(wallets.userId, ids)).orderBy(desc(wallets.balanceMinor)),
        ])
      : [[], []];

    const latestKyc = new Map<string, PeopleKycRecord['status']>();
    for (const row of kycRows) {
      if (!latestKyc.has(row.userId)) latestKyc.set(row.userId, row.status);
    }
    const walletsByUser = new Map<string, PeopleWalletSummary[]>();
    for (const row of walletRows) {
      const list = walletsByUser.get(row.userId) ?? [];
      list.push(mapWallet(row));
      walletsByUser.set(row.userId, list);
    }
    const items = rows.map((row) =>
      mapUser(row, (latestKyc.get(row.id) as PeopleUserListItem['kycStatus']) ?? 'unverified', walletsByUser.get(row.id) ?? []),
    );

    return {
      items,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        stats: {
          total: toNumber(stats?.total),
          active: toNumber(stats?.active),
          suspended: toNumber(stats?.suspended),
          kycPending: toNumber(stats?.kyc_pending),
        },
      },
    };
  }

  async detail(userId: string): Promise<PeopleUserDetail> {
    const profileRows = await this.database.db
      .select({ user: users, profile: userProfiles })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);
    const record = profileRows[0];
    if (!record) throw new KernelError('USER_NOT_FOUND', 'User not found', 404);
    const profile: ProfileRow | null = record.profile;

    const [kycRows, walletRows, sessionRows, historyRows, securityRows, ticketRows, moderationRows, auditRows] = await Promise.all([
      this.database.db
        .select()
        .from(kycVerifications)
        .where(eq(kycVerifications.userId, userId))
        .orderBy(desc(kycVerifications.createdAt)),
      this.database.db.select().from(wallets).where(eq(wallets.userId, userId)).orderBy(desc(wallets.balanceMinor)),
      this.database.db.select().from(userSessions).where(eq(userSessions.userId, userId)).orderBy(desc(userSessions.lastSeenAt)),
      this.database.db.select().from(userStatusHistory).where(eq(userStatusHistory.userId, userId)).orderBy(desc(userStatusHistory.createdAt)),
      this.database.db.select().from(securityEvents).where(eq(securityEvents.userId, userId)).orderBy(desc(securityEvents.createdAt)).limit(25),
      this.database.db.select().from(supportTickets).where(eq(supportTickets.userId, userId)).orderBy(desc(supportTickets.createdAt)).limit(25),
      this.database.db
        .select()
        .from(moderationCases)
        .where(eq(moderationCases.reportedByUserId, userId))
        .orderBy(desc(moderationCases.createdAt))
        .limit(25),
      this.database.db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.targetType, 'user'), eq(auditLogs.targetId, userId)))
        .orderBy(desc(auditLogs.createdAt))
        .limit(25),
    ]);

    const kyc = await Promise.all(kycRows.map((row) => mapKycRecord(this.storage, row)));
    const latestStatus = (kycRows[0]?.status as PeopleUserListItem['kycStatus']) ?? 'unverified';
    const walletSummaries = walletRows.map(mapWallet);
    const base = mapUser(record.user, latestStatus, walletSummaries);
    const now = Date.now();

    return {
      profile: {
        ...base,
        bio: profile?.bio ?? null,
        country: profile?.country ?? null,
        region: profile?.region ?? null,
        city: profile?.city ?? null,
        timezone: profile?.timezone ?? null,
        locale: profile?.locale ?? null,
        dateOfBirth: profile?.dateOfBirth ?? null,
        emailVerifiedAt: record.user.emailVerifiedAt?.toISOString() ?? null,
        phoneVerifiedAt: record.user.phoneVerifiedAt?.toISOString() ?? null,
      },
      kycVerifications: kyc,
      wallets: walletSummaries,
      sessions: sessionRows.map((row) => ({
        id: row.id,
        deviceName: row.deviceName,
        platform: row.platform,
        ip: row.ip,
        userAgent: row.userAgent,
        lastSeenAt: row.lastSeenAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        revokedAt: row.revokedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        active: !row.revokedAt && row.expiresAt.getTime() > now,
      })),
      statusHistory: historyRows.map((row) => ({
        id: row.id,
        fromStatus: row.fromStatus,
        toStatus: row.toStatus,
        reason: row.reason,
        actorId: row.actorId,
        createdAt: row.createdAt.toISOString(),
      })),
      securityEvents: securityRows.map((row) => ({
        id: row.id,
        type: row.type,
        severity: row.severity,
        ip: row.ip,
        description: row.description,
        createdAt: row.createdAt.toISOString(),
      })),
      supportTickets: ticketRows.map((row) => ({
        id: row.id,
        reference: row.reference,
        subject: row.subject,
        category: row.category,
        priority: row.priority,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
      })),
      moderationHistory: moderationRows.map((row) => ({
        id: row.id,
        caseNumber: row.caseNumber,
        contentType: row.contentType,
        reason: row.reason,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
      })),
      auditTrail: auditRows.map((row) => ({
        id: row.id,
        action: row.action,
        actorEmail: row.actorEmail,
        targetType: row.targetType,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async suspend(actor: RequestActor, userId: string, reason: string) {
    const user = await this.loadUser(userId);
    if (user.status === 'suspended') throw new KernelError('USER_ALREADY_SUSPENDED', 'User is already suspended', 409);
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ status: 'suspended', suspendedAt: now, suspensionReason: reason, updatedAt: now })
        .where(eq(users.id, userId));
      await tx.insert(userStatusHistory).values({
        userId,
        fromStatus: user.status,
        toStatus: 'suspended',
        reason,
        actorId: actor.adminId,
      });
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'people.user.suspended',
        aggregateType: 'user',
        aggregateId: userId,
        userId,
        templateKey: 'account_suspended',
        title: 'Your account has been suspended',
        body: `Your VocalHive account was suspended. Reason: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: statusSnapshot(user),
      user: await this.summary(userId),
    };
  }

  async reactivate(actor: RequestActor, userId: string, reason?: string) {
    const user = await this.loadUser(userId);
    if (user.status === 'active') throw new KernelError('USER_ALREADY_ACTIVE', 'User is already active', 409);
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ status: 'active', suspendedAt: null, suspensionReason: null, updatedAt: now })
        .where(eq(users.id, userId));
      await tx.insert(userStatusHistory).values({
        userId,
        fromStatus: user.status,
        toStatus: 'active',
        reason: reason ?? 'Reactivated by admin',
        actorId: actor.adminId,
      });
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'people.user.reactivated',
        aggregateType: 'user',
        aggregateId: userId,
        userId,
        templateKey: 'account_reactivated',
        title: 'Your account has been reactivated',
        body: 'Your VocalHive account is active again.',
      });
    });
    await this.events.wake(outboxId);
    return {
      before: statusSnapshot(user),
      user: await this.summary(userId),
    };
  }

  async forceLogout(userId: string, reason?: string) {
    const user = await this.loadUser(userId);
    const now = new Date();
    let revokedSessions = 0;
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      const revoked = await tx
        .update(userSessions)
        .set({ revokedAt: now })
        .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt), gt(userSessions.expiresAt, now)))
        .returning({ id: userSessions.id });
      revokedSessions = revoked.length;
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'people.user.force_logout',
        aggregateType: 'user',
        aggregateId: userId,
        userId,
        templateKey: 'force_logout',
        title: 'You were signed out',
        body: reason ? `An administrator signed you out. Reason: ${reason}` : 'An administrator signed you out of all devices.',
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { userId: user.id, revokedSessions },
      revokedSessions,
    };
  }

  async reviewKyc(
    actor: RequestActor,
    userId: string,
    kycId: string,
    input: { decision: 'approve' | 'reject'; tier?: number; reason?: string },
  ) {
    const user = await this.loadUser(userId);
    const kycRows = await this.database.db
      .select()
      .from(kycVerifications)
      .where(and(eq(kycVerifications.id, kycId), eq(kycVerifications.userId, userId)))
      .limit(1);
    const record = kycRows[0];
    if (!record) throw new KernelError('KYC_NOT_FOUND', 'KYC submission not found', 404);
    if (record.status !== 'pending') throw new KernelError('KYC_ALREADY_REVIEWED', 'This KYC submission was already reviewed', 409);
    const now = new Date();
    const approved = input.decision === 'approve';
    const tier = input.tier ?? record.tier;
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(kycVerifications)
        .set({
          status: approved ? 'approved' : 'rejected',
          tier,
          reviewNote: input.reason ?? null,
          reviewedBy: actor.adminId,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(kycVerifications.id, kycId));
      if (approved) {
        await tx
          .update(users)
          .set({ kycTier: Math.max(user.kycTier, tier), updatedAt: now })
          .where(eq(users.id, userId));
      }
      outboxId = await this.events.queueNotification(tx, {
        eventType: approved ? 'people.kyc.approved' : 'people.kyc.rejected',
        aggregateType: 'user',
        aggregateId: userId,
        userId,
        templateKey: approved ? 'kyc_approved' : 'kyc_rejected',
        title: approved ? 'Your KYC verification was approved' : 'Your KYC verification needs attention',
        body: approved
          ? `Your identity verification was approved at tier ${tier}.`
          : `Your KYC submission was rejected. Reason: ${input.reason ?? 'Not provided'}`,
      });
    });
    await this.events.wake(outboxId);
    const updated = await this.database.db.select().from(kycVerifications).where(eq(kycVerifications.id, kycId)).limit(1);
    return {
      before: { status: record.status, tier: record.tier, userKycTier: user.kycTier },
      kyc: updated[0] ? await mapKycRecord(this.storage, updated[0]) : null,
    };
  }

  private async loadUser(userId: string): Promise<UserRow> {
    const rows = await this.database.db
      .select()
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);
    const user = rows[0];
    if (!user) throw new KernelError('USER_NOT_FOUND', 'User not found', 404);
    return user;
  }

  private async summary(userId: string): Promise<PeopleUserListItem> {
    const user = await this.loadUser(userId);
    const [kycRows, walletRows] = await Promise.all([
      this.database.db
        .select()
        .from(kycVerifications)
        .where(eq(kycVerifications.userId, userId))
        .orderBy(desc(kycVerifications.createdAt))
        .limit(1),
      this.database.db.select().from(wallets).where(eq(wallets.userId, userId)).orderBy(desc(wallets.balanceMinor)),
    ]);
    return mapUser(user, (kycRows[0]?.status as PeopleUserListItem['kycStatus']) ?? 'unverified', walletRows.map(mapWallet));
  }
}
