import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  distributionDeliveries,
  distributionFeeQuotes,
  distributionProfiles,
  distributionStatusEvents,
  distributionStores,
  eq,
  genres,
  ilike,
  isNull,
  or,
  releasePlatforms,
  releaseTracks,
  releases,
  royaltySplits,
  royaltyStatements,
  sql,
  takedownRequests,
  tracks,
  users,
  type SQL,
} from '@vocalhive/db';
import type {
  DistributionDeliveriesQuery,
  DistributionDeliveryItem,
  DistributionHistory,
  DistributionReleaseDetail,
  DistributionReleaseItem,
  DistributionReleasesQuery,
  DistributionRoyaltiesQuery,
  DistributionRoyaltyItem,
  DistributionSplitItem,
  DistributionSplitsQuery,
  DistributionStats,
  DistributionStoreItem,
  DistributionTakedownItem,
  DistributionTakedownsQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceLedgerService } from '../../finance/application/finance-ledger.service.js';
import { escapeLike, toNumber } from './library-query.js';

type ReleaseRow = typeof releases.$inferSelect;
type ExtraReleaseRow = typeof distributionDeliveries.$inferSelect;
type StoreRow = typeof distributionStores.$inferSelect;

const storeDeliveryCount = sql<number>`(SELECT count(*)::int FROM distribution_deliveries WHERE distribution_deliveries.store_id = "distribution_stores"."id")`;

/** Distribution: releases, per-store delivery, stores, royalties, splits, takedowns and fee history. */
@Injectable()
export class DistributionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: FinanceLedgerService,
  ) {}

  async stats(): Promise<DistributionStats> {
    const rows = await this.database.db.execute<{
      active_releases: number;
      delivered_platforms: number;
      pending_deliveries: number;
      royalties_30d: string;
      pending_takedowns: number;
    }>(sql`
      SELECT (SELECT count(*)::int FROM releases WHERE deleted_at IS NULL
                AND status IN ('submitted', 'in_review', 'approved', 'delivering', 'live')) AS active_releases,
             (SELECT count(*)::int FROM release_platforms WHERE status = 'delivered') AS delivered_platforms,
             (SELECT count(*)::int FROM distribution_deliveries WHERE status IN ('pending', 'processing')) AS pending_deliveries,
             (SELECT COALESCE(SUM(net_minor), 0)::text FROM royalty_statements
               WHERE created_at >= now() - interval '30 days') AS royalties_30d,
             (SELECT count(*)::int FROM takedown_requests WHERE status = 'pending') AS pending_takedowns
    `);
    const row = rows[0];
    return {
      activeReleases: toNumber(row?.active_releases),
      deliveredPlatforms: toNumber(row?.delivered_platforms),
      pendingDeliveries: toNumber(row?.pending_deliveries),
      royalties30dMinor: row?.royalties_30d ?? '0',
      pendingTakedowns: toNumber(row?.pending_takedowns),
    };
  }

  private baseReleaseQuery() {
    return this.database.db
      .select({
        release: releases,
        user: users,
        genreName: genres.name,
        trackCount: sql<number>`(SELECT count(*)::int FROM release_tracks WHERE release_tracks.release_id = ${releases.id})`,
        storeCount: sql<number>`(SELECT count(*)::int FROM release_platforms WHERE release_platforms.release_id = ${releases.id})`,
        deliveredCount: sql<number>`(SELECT count(*)::int FROM release_platforms WHERE release_platforms.release_id = ${releases.id} AND release_platforms.status = 'delivered')`,
        feeRefunded: sql<boolean>`EXISTS (SELECT 1 FROM distribution_fee_quotes WHERE distribution_fee_quotes.release_id = ${releases.id} AND distribution_fee_quotes.status = 'refunded')`,
      })
      .from(releases)
      .innerJoin(users, eq(releases.userId, users.id))
      .leftJoin(genres, eq(releases.genreId, genres.id));
  }

  private mapRelease(row: {
    release: ReleaseRow;
    user: { fullName: string; handle: string };
    genreName: string | null;
    trackCount: number | string;
    storeCount: number | string;
    deliveredCount: number | string;
    feeRefunded: boolean;
  }): DistributionReleaseItem {
    return {
      id: row.release.id,
      reference: row.release.reference,
      userId: row.release.userId,
      userName: row.user.fullName,
      userHandle: row.user.handle,
      title: row.release.title,
      artistName: row.release.artistName,
      releaseType: row.release.releaseType,
      genreName: row.genreName,
      language: row.release.language,
      releaseDate: row.release.releaseDate,
      status: row.release.status,
      upc: row.release.upc,
      copyright: row.release.copyright,
      rightsConfirmed: row.release.rightsConfirmed,
      feeCoins: row.release.feeCoins.toString(),
      rejectionReason: row.release.rejectionReason,
      submittedAt: row.release.submittedAt?.toISOString() ?? null,
      liveAt: row.release.liveAt?.toISOString() ?? null,
      trackCount: toNumber(row.trackCount),
      storeCount: toNumber(row.storeCount),
      deliveredCount: toNumber(row.deliveredCount),
      feeRefunded: Boolean(row.feeRefunded),
      createdAt: row.release.createdAt.toISOString(),
    };
  }

  private async loadReleaseItem(id: string): Promise<DistributionReleaseItem> {
    const rows = await this.baseReleaseQuery().where(and(eq(releases.id, id), isNull(releases.deletedAt))).limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('RELEASE_NOT_FOUND', 'Distribution release not found', 404);
    return this.mapRelease(row);
  }

  async listReleases(query: DistributionReleasesQuery) {
    const conditions: SQL[] = [isNull(releases.deletedAt)];
    if (query.status) conditions.push(eq(releases.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(releases.reference, pattern),
        ilike(releases.title, pattern),
        ilike(releases.artistName, pattern),
        ilike(releases.upc, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = and(...conditions);
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(releases)
        .innerJoin(users, eq(releases.userId, users.id))
        .where(where),
      this.baseReleaseQuery()
        .where(where)
        .orderBy(desc(releases.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => this.mapRelease(row)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  private mapDelivery(delivery: ExtraReleaseRow, release: { reference: string; title: string }, store: { name: string }): DistributionDeliveryItem {
    return {
      id: delivery.id,
      releaseId: delivery.releaseId,
      releaseReference: release.reference,
      releaseTitle: release.title,
      storeId: delivery.storeId,
      storeName: store.name,
      attempt: delivery.attempt,
      status: delivery.status,
      providerRef: delivery.providerRef,
      error: delivery.error,
      startedAt: delivery.startedAt?.toISOString() ?? null,
      finishedAt: delivery.finishedAt?.toISOString() ?? null,
      createdAt: delivery.createdAt.toISOString(),
    };
  }

  private async loadDeliveryItem(id: string): Promise<DistributionDeliveryItem> {
    const rows = await this.database.db
      .select({ delivery: distributionDeliveries, release: releases, store: distributionStores })
      .from(distributionDeliveries)
      .innerJoin(releases, eq(distributionDeliveries.releaseId, releases.id))
      .innerJoin(distributionStores, eq(distributionDeliveries.storeId, distributionStores.id))
      .where(eq(distributionDeliveries.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('DELIVERY_NOT_FOUND', 'Distribution delivery not found', 404);
    return this.mapDelivery(row.delivery, row.release, row.store);
  }

  async releaseDetail(id: string): Promise<DistributionReleaseDetail> {
    const rows = await this.baseReleaseQuery().where(and(eq(releases.id, id), isNull(releases.deletedAt))).limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('RELEASE_NOT_FOUND', 'Distribution release not found', 404);
    const base = this.mapRelease(row);
    const [profileRows, trackRows, platformRows, deliveryRows, eventRows, feeRows, royaltyRows, takedownRows] = await Promise.all([
      row.release.profileId
        ? this.database.db.select().from(distributionProfiles).where(eq(distributionProfiles.id, row.release.profileId)).limit(1)
        : Promise.resolve([]),
      this.database.db
        .select({ item: releaseTracks, track: tracks })
        .from(releaseTracks)
        .innerJoin(tracks, eq(releaseTracks.trackId, tracks.id))
        .where(eq(releaseTracks.releaseId, id))
        .orderBy(releaseTracks.position),
      this.database.db
        .select({ platform: releasePlatforms, store: distributionStores })
        .from(releasePlatforms)
        .innerJoin(distributionStores, eq(releasePlatforms.storeId, distributionStores.id))
        .where(eq(releasePlatforms.releaseId, id))
        .orderBy(distributionStores.sortOrder, distributionStores.name),
      this.database.db
        .select({ delivery: distributionDeliveries, store: distributionStores })
        .from(distributionDeliveries)
        .innerJoin(distributionStores, eq(distributionDeliveries.storeId, distributionStores.id))
        .where(eq(distributionDeliveries.releaseId, id))
        .orderBy(desc(distributionDeliveries.createdAt)),
      this.database.db
        .select()
        .from(distributionStatusEvents)
        .where(eq(distributionStatusEvents.releaseId, id))
        .orderBy(distributionStatusEvents.createdAt),
      this.database.db
        .select()
        .from(distributionFeeQuotes)
        .where(eq(distributionFeeQuotes.releaseId, id))
        .orderBy(desc(distributionFeeQuotes.createdAt)),
      this.database.db
        .select()
        .from(royaltyStatements)
        .where(eq(royaltyStatements.releaseId, id))
        .orderBy(desc(royaltyStatements.createdAt)),
      this.database.db
        .select()
        .from(takedownRequests)
        .where(eq(takedownRequests.releaseId, id))
        .orderBy(desc(takedownRequests.createdAt)),
    ]);
    const profile = profileRows[0];
    return {
      ...base,
      profile: profile
        ? {
            id: profile.id,
            artistName: profile.artistName,
            labelName: profile.labelName,
            email: profile.email,
            completed: profile.completed,
          }
        : null,
      tracks: trackRows.map(({ item, track }) => ({
        id: item.id,
        trackId: item.trackId,
        title: track.title,
        artistName: track.artistName,
        isrc: item.isrc ?? track.isrc,
        position: item.position,
      })),
      platforms: platformRows.map(({ platform, store }) => ({
        id: platform.id,
        storeId: platform.storeId,
        storeName: store.name,
        status: platform.status,
        storeUrl: platform.storeUrl,
        deliveredAt: platform.deliveredAt?.toISOString() ?? null,
        error: platform.error,
      })),
      deliveries: deliveryRows.map(({ delivery, store }) => this.mapDelivery(delivery, row.release, store)),
      events: eventRows.map((event) => ({
        id: event.id,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        note: event.note,
        actorType: event.actorType,
        createdAt: event.createdAt.toISOString(),
      })),
      feeQuotes: feeRows.map((fee) => ({
        id: fee.id,
        coins: fee.coins.toString(),
        status: fee.status,
        transactionId: fee.transactionId,
        createdAt: fee.createdAt.toISOString(),
      })),
      royalties: royaltyRows.map((royalty) => ({
        id: royalty.id,
        periodStart: royalty.periodStart,
        periodEnd: royalty.periodEnd,
        platform: royalty.platform,
        streams: royalty.streams.toString(),
        netMinor: royalty.netMinor.toString(),
        currency: royalty.currency,
        status: royalty.status,
      })),
      takedowns: takedownRows.map((takedown) => ({
        id: takedown.id,
        reason: takedown.reason,
        status: takedown.status,
        createdAt: takedown.createdAt.toISOString(),
        decidedAt: takedown.decidedAt?.toISOString() ?? null,
      })),
    };
  }

  private async loadReleaseRow(id: string): Promise<ReleaseRow> {
    const rows = await this.database.db
      .select()
      .from(releases)
      .where(and(eq(releases.id, id), isNull(releases.deletedAt)))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('RELEASE_NOT_FOUND', 'Distribution release not found', 404);
    return row;
  }

  private insertReleaseEvent(
    tx: Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0],
    releaseId: string,
    fromStatus: string | null,
    toStatus: string,
    note: string,
    actorId: string | null,
  ) {
    return tx.insert(distributionStatusEvents).values({
      releaseId,
      fromStatus,
      toStatus,
      note,
      actorType: actorId ? 'admin' : 'system',
      actorId,
    });
  }

  async approveRelease(actor: RequestActor, id: string, reason: string) {
    const release = await this.loadReleaseRow(id);
    if (!['submitted', 'in_review'].includes(release.status)) {
      throw new KernelError('RELEASE_INVALID_TRANSITION', `Only a submitted or in-review release can be approved. Current status: ${release.status}`, 409);
    }
    const now = new Date();
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(releases)
        .set({ status: 'approved', rejectionReason: null, updatedAt: now })
        .where(eq(releases.id, id));
      await this.insertReleaseEvent(tx, id, release.status, 'approved', `Approved by admin: ${reason}`, actor.adminId);
    });
    return { before: { status: release.status }, release: await this.loadReleaseItem(id) };
  }

  async rejectRelease(actor: RequestActor, id: string, reason: string) {
    const release = await this.loadReleaseRow(id);
    if (!['submitted', 'in_review', 'approved'].includes(release.status)) {
      throw new KernelError('RELEASE_INVALID_TRANSITION', `This release cannot be rejected from status ${release.status}`, 409);
    }
    const now = new Date();
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(releases)
        .set({ status: 'rejected', rejectionReason: reason, updatedAt: now })
        .where(eq(releases.id, id));
      await this.insertReleaseEvent(tx, id, release.status, 'rejected', `Rejected by admin: ${reason}`, actor.adminId);
    });
    return { before: { status: release.status }, release: await this.loadReleaseItem(id) };
  }

  async resubmitRelease(actor: RequestActor, id: string, reason: string) {
    const release = await this.loadReleaseRow(id);
    if (release.status !== 'rejected') {
      throw new KernelError('RELEASE_INVALID_TRANSITION', `Only a rejected release can be resubmitted. Current status: ${release.status}`, 409);
    }
    const now = new Date();
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(releases)
        .set({ status: 'submitted', rejectionReason: null, submittedAt: now, updatedAt: now })
        .where(eq(releases.id, id));
      await this.insertReleaseEvent(tx, id, release.status, 'submitted', `Resubmitted by admin: ${reason}`, actor.adminId);
    });
    return { before: { status: release.status }, release: await this.loadReleaseItem(id) };
  }

  async refundReleaseFee(actor: RequestActor, id: string, reason: string) {
    const release = await this.loadReleaseRow(id);
    const feeRows = await this.database.db
      .select()
      .from(distributionFeeQuotes)
      .where(eq(distributionFeeQuotes.releaseId, id))
      .orderBy(desc(distributionFeeQuotes.createdAt))
      .limit(1);
    const fee = feeRows[0];
    if (!fee || fee.status === 'refunded') {
      throw new KernelError('FEE_NOT_REFUNDABLE', 'There is no refundable distribution fee for this release', 409);
    }
    if (release.feeCoins <= 0n) {
      throw new KernelError('FEE_NOT_REFUNDABLE', 'This release has no fee to refund', 409);
    }
    const refund = await this.ledger.refundCoins({
      userId: release.userId,
      amountMinor: release.feeCoins,
      reference: `DIST-REFUND-${release.reference}`,
      idempotencyKey: `distribution-fee-refund:${release.id}`,
      reason: `Distribution fee refund for ${release.reference}: ${reason}`,
      metadata: { releaseId: release.id, feeQuoteId: fee.id, actorId: actor.adminId },
    });
    const now = new Date();
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(distributionFeeQuotes)
        .set({ status: 'refunded', transactionId: refund.transactionId, updatedAt: now })
        .where(eq(distributionFeeQuotes.id, fee.id));
      await this.insertReleaseEvent(tx, id, release.status, release.status, `Distribution fee refunded: ${reason}`, actor.adminId);
    });
    return {
      before: { feeStatus: fee.status, feeCoins: release.feeCoins.toString(), releaseStatus: release.status },
      release: await this.loadReleaseItem(id),
    };
  }

  async listDeliveries(query: DistributionDeliveriesQuery) {
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(distributionDeliveries.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(releases.reference, pattern),
        ilike(releases.title, pattern),
        ilike(distributionStores.name, pattern),
        ilike(distributionDeliveries.providerRef, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(distributionDeliveries)
        .innerJoin(releases, eq(distributionDeliveries.releaseId, releases.id))
        .innerJoin(distributionStores, eq(distributionDeliveries.storeId, distributionStores.id))
        .where(where),
      this.database.db
        .select({ delivery: distributionDeliveries, release: releases, store: distributionStores })
        .from(distributionDeliveries)
        .innerJoin(releases, eq(distributionDeliveries.releaseId, releases.id))
        .innerJoin(distributionStores, eq(distributionDeliveries.storeId, distributionStores.id))
        .where(where)
        .orderBy(desc(distributionDeliveries.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map(({ delivery, release, store }) => this.mapDelivery(delivery, release, store)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  async retryDelivery(actor: RequestActor, id: string, reason: string) {
    const rows = await this.database.db
      .select({ delivery: distributionDeliveries, release: releases, store: distributionStores })
      .from(distributionDeliveries)
      .innerJoin(releases, eq(distributionDeliveries.releaseId, releases.id))
      .innerJoin(distributionStores, eq(distributionDeliveries.storeId, distributionStores.id))
      .where(eq(distributionDeliveries.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('DELIVERY_NOT_FOUND', 'Distribution delivery not found', 404);
    if (row.delivery.status === 'delivered') {
      throw new KernelError('DELIVERY_ALREADY_DELIVERED', 'This store delivery is already complete', 409);
    }
    const now = new Date();
    const attempt = row.delivery.attempt + 1;
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(distributionDeliveries)
        .set({
          status: 'delivered',
          attempt,
          providerRef: `mock-${row.store.key}-${attempt}`,
          error: null,
          startedAt: row.delivery.startedAt ?? now,
          finishedAt: now,
        })
        .where(eq(distributionDeliveries.id, id));
      await tx
        .insert(releasePlatforms)
        .values({ releaseId: row.delivery.releaseId, storeId: row.delivery.storeId, status: 'delivered', deliveredAt: now })
        .onConflictDoUpdate({
          target: [releasePlatforms.releaseId, releasePlatforms.storeId],
          set: { status: 'delivered', deliveredAt: now, error: null },
        });
      const remaining = await tx
        .select({ value: count() })
        .from(releasePlatforms)
        .where(and(eq(releasePlatforms.releaseId, row.delivery.releaseId), sql`${releasePlatforms.status} <> 'delivered'`));
      const remainingCount = toNumber(remaining[0]?.value);
      if (remainingCount === 0 && ['approved', 'delivering'].includes(row.release.status)) {
        await tx.update(releases).set({ status: 'live', liveAt: now, updatedAt: now }).where(eq(releases.id, row.release.id));
        await this.insertReleaseEvent(tx, row.release.id, row.release.status, 'live', `All store deliveries completed: ${reason}`, actor.adminId);
      } else if (row.release.status === 'approved') {
        await tx.update(releases).set({ status: 'delivering', updatedAt: now }).where(eq(releases.id, row.release.id));
        await this.insertReleaseEvent(tx, row.release.id, 'approved', 'delivering', `Retried store delivery for ${row.store.name}: ${reason}`, actor.adminId);
      }
    });
    return {
      before: { status: row.delivery.status, attempt: row.delivery.attempt },
      delivery: await this.loadDeliveryItem(id),
    };
  }

  private mapStore(row: { store: StoreRow; deliveryCount: number | string }): DistributionStoreItem {
    return {
      id: row.store.id,
      key: row.store.key,
      name: row.store.name,
      enabled: row.store.enabled,
      leadTimeDays: row.store.leadTimeDays,
      logoUrl: row.store.logoUrl,
      sortOrder: row.store.sortOrder,
      deliveryCount: toNumber(row.deliveryCount),
    };
  }

  private async loadStoreItem(id: string): Promise<DistributionStoreItem> {
    const rows = await this.database.db
      .select({ store: distributionStores, deliveryCount: storeDeliveryCount })
      .from(distributionStores)
      .where(eq(distributionStores.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('STORE_NOT_FOUND', 'Distribution store not found', 404);
    return this.mapStore(row);
  }

  async listStores(): Promise<DistributionStoreItem[]> {
    const rows = await this.database.db
      .select({ store: distributionStores, deliveryCount: storeDeliveryCount })
      .from(distributionStores)
      .orderBy(distributionStores.sortOrder, distributionStores.name);
    return rows.map((row) => this.mapStore(row));
  }

  async updateStore(id: string, input: { enabled?: boolean; leadTimeDays?: number; reason: string }) {
    const rows = await this.database.db.select().from(distributionStores).where(eq(distributionStores.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('STORE_NOT_FOUND', 'Distribution store not found', 404);
    await this.database.db
      .update(distributionStores)
      .set({
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.leadTimeDays !== undefined ? { leadTimeDays: input.leadTimeDays } : {}),
        updatedAt: new Date(),
      })
      .where(eq(distributionStores.id, id));
    return {
      before: { enabled: existing.enabled, leadTimeDays: existing.leadTimeDays },
      store: await this.loadStoreItem(id),
    };
  }

  private mapRoyalty(row: {
    statement: typeof royaltyStatements.$inferSelect;
    userName: string;
    releaseTitle: string | null;
  }): DistributionRoyaltyItem {
    return {
      id: row.statement.id,
      userId: row.statement.userId,
      userName: row.userName,
      releaseId: row.statement.releaseId,
      releaseTitle: row.releaseTitle,
      periodStart: row.statement.periodStart,
      periodEnd: row.statement.periodEnd,
      platform: row.statement.platform,
      streams: row.statement.streams.toString(),
      grossMinor: row.statement.grossMinor.toString(),
      deductionsMinor: row.statement.deductionsMinor.toString(),
      netMinor: row.statement.netMinor.toString(),
      currency: row.statement.currency,
      status: row.statement.status,
      paidAt: row.statement.paidAt?.toISOString() ?? null,
      createdAt: row.statement.createdAt.toISOString(),
    };
  }

  private async loadRoyaltyItem(id: string): Promise<DistributionRoyaltyItem> {
    const rows = await this.database.db
      .select({ statement: royaltyStatements, userName: users.fullName, releaseTitle: releases.title })
      .from(royaltyStatements)
      .innerJoin(users, eq(royaltyStatements.userId, users.id))
      .leftJoin(releases, eq(royaltyStatements.releaseId, releases.id))
      .where(eq(royaltyStatements.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('ROYALTY_NOT_FOUND', 'Royalty statement not found', 404);
    return this.mapRoyalty(row);
  }

  async listRoyalties(query: DistributionRoyaltiesQuery) {
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(royaltyStatements.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(users.fullName, pattern),
        ilike(releases.title, pattern),
        ilike(royaltyStatements.platform, pattern),
        ilike(sql<string>`${royaltyStatements.periodStart}::text`, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(royaltyStatements)
        .innerJoin(users, eq(royaltyStatements.userId, users.id))
        .leftJoin(releases, eq(royaltyStatements.releaseId, releases.id))
        .where(where),
      this.database.db
        .select({ statement: royaltyStatements, userName: users.fullName, releaseTitle: releases.title })
        .from(royaltyStatements)
        .innerJoin(users, eq(royaltyStatements.userId, users.id))
        .leftJoin(releases, eq(royaltyStatements.releaseId, releases.id))
        .where(where)
        .orderBy(desc(royaltyStatements.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => this.mapRoyalty(row)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  async payRoyalty(actor: RequestActor, id: string, reason: string) {
    const rows = await this.database.db.select().from(royaltyStatements).where(eq(royaltyStatements.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('ROYALTY_NOT_FOUND', 'Royalty statement not found', 404);
    if (existing.status === 'paid') {
      throw new KernelError('ROYALTY_ALREADY_PAID', 'This royalty statement is already marked paid', 409);
    }
    const now = new Date();
    await this.database.db
      .update(royaltyStatements)
      .set({ status: 'paid', paidAt: now })
      .where(eq(royaltyStatements.id, id));
    return {
      before: { status: existing.status, actorId: actor.adminId, reason },
      royalty: await this.loadRoyaltyItem(id),
    };
  }

  private mapSplit(row: {
    split: typeof royaltySplits.$inferSelect;
    trackTitle: string | null;
    releaseTitle: string | null;
    payeeUserName: string | null;
  }): DistributionSplitItem {
    return {
      id: row.split.id,
      trackId: row.split.trackId,
      trackTitle: row.trackTitle,
      releaseId: row.split.releaseId,
      releaseTitle: row.releaseTitle,
      payeeUserId: row.split.payeeUserId,
      payeeName: row.payeeUserName ?? row.split.payeeName,
      percent: row.split.percent,
      role: row.split.role,
      status: row.split.status,
      approvedAt: row.split.approvedAt?.toISOString() ?? null,
      createdAt: row.split.createdAt.toISOString(),
    };
  }

  private async loadSplitItem(id: string): Promise<DistributionSplitItem> {
    const rows = await this.database.db
      .select({
        split: royaltySplits,
        trackTitle: tracks.title,
        releaseTitle: releases.title,
        payeeUserName: users.fullName,
      })
      .from(royaltySplits)
      .leftJoin(tracks, eq(royaltySplits.trackId, tracks.id))
      .leftJoin(releases, eq(royaltySplits.releaseId, releases.id))
      .leftJoin(users, eq(royaltySplits.payeeUserId, users.id))
      .where(eq(royaltySplits.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('SPLIT_NOT_FOUND', 'Royalty split not found', 404);
    return this.mapSplit(row);
  }

  async listSplits(query: DistributionSplitsQuery) {
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(royaltySplits.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(royaltySplits.payeeName, pattern),
        ilike(users.fullName, pattern),
        ilike(tracks.title, pattern),
        ilike(releases.title, pattern),
        ilike(royaltySplits.role, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(royaltySplits)
        .leftJoin(tracks, eq(royaltySplits.trackId, tracks.id))
        .leftJoin(releases, eq(royaltySplits.releaseId, releases.id))
        .leftJoin(users, eq(royaltySplits.payeeUserId, users.id))
        .where(where),
      this.database.db
        .select({
          split: royaltySplits,
          trackTitle: tracks.title,
          releaseTitle: releases.title,
          payeeUserName: users.fullName,
        })
        .from(royaltySplits)
        .leftJoin(tracks, eq(royaltySplits.trackId, tracks.id))
        .leftJoin(releases, eq(royaltySplits.releaseId, releases.id))
        .leftJoin(users, eq(royaltySplits.payeeUserId, users.id))
        .where(where)
        .orderBy(desc(royaltySplits.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => this.mapSplit(row)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  async approveSplit(actor: RequestActor, id: string, reason: string) {
    const rows = await this.database.db.select().from(royaltySplits).where(eq(royaltySplits.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('SPLIT_NOT_FOUND', 'Royalty split not found', 404);
    if (existing.status !== 'pending') {
      throw new KernelError('SPLIT_INVALID_TRANSITION', `Only a pending split can be approved. Current status: ${existing.status}`, 409);
    }
    const now = new Date();
    await this.database.db
      .update(royaltySplits)
      .set({ status: 'approved', approvedBy: actor.adminId, approvedAt: now, updatedAt: now })
      .where(eq(royaltySplits.id, id));
    return {
      before: { status: existing.status, reason },
      split: await this.loadSplitItem(id),
    };
  }

  private mapTakedown(row: {
    takedown: typeof takedownRequests.$inferSelect;
    releaseTitle: string | null;
    trackTitle: string | null;
  }): DistributionTakedownItem {
    return {
      id: row.takedown.id,
      releaseId: row.takedown.releaseId,
      releaseTitle: row.releaseTitle,
      trackId: row.takedown.trackId,
      trackTitle: row.trackTitle,
      reason: row.takedown.reason,
      status: row.takedown.status,
      note: row.takedown.note,
      decidedAt: row.takedown.decidedAt?.toISOString() ?? null,
      createdAt: row.takedown.createdAt.toISOString(),
    };
  }

  private async loadTakedownItem(id: string): Promise<DistributionTakedownItem> {
    const rows = await this.database.db
      .select({ takedown: takedownRequests, releaseTitle: releases.title, trackTitle: tracks.title })
      .from(takedownRequests)
      .leftJoin(releases, eq(takedownRequests.releaseId, releases.id))
      .leftJoin(tracks, eq(takedownRequests.trackId, tracks.id))
      .where(eq(takedownRequests.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('TAKEDOWN_NOT_FOUND', 'Takedown request not found', 404);
    return this.mapTakedown(row);
  }

  async listTakedowns(query: DistributionTakedownsQuery) {
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(takedownRequests.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(takedownRequests.reason, pattern),
        ilike(releases.title, pattern),
        ilike(releases.reference, pattern),
        ilike(tracks.title, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(takedownRequests)
        .leftJoin(releases, eq(takedownRequests.releaseId, releases.id))
        .leftJoin(tracks, eq(takedownRequests.trackId, tracks.id))
        .where(where),
      this.database.db
        .select({ takedown: takedownRequests, releaseTitle: releases.title, trackTitle: tracks.title })
        .from(takedownRequests)
        .leftJoin(releases, eq(takedownRequests.releaseId, releases.id))
        .leftJoin(tracks, eq(takedownRequests.trackId, tracks.id))
        .where(where)
        .orderBy(desc(takedownRequests.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => this.mapTakedown(row)),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  async decideTakedown(actor: RequestActor, id: string, decision: 'approve' | 'reject', reason: string) {
    const rows = await this.database.db.select().from(takedownRequests).where(eq(takedownRequests.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('TAKEDOWN_NOT_FOUND', 'Takedown request not found', 404);
    if (existing.status !== 'pending') {
      throw new KernelError('TAKEDOWN_ALREADY_DECIDED', `This takedown request is already ${existing.status}`, 409);
    }
    const now = new Date();
    const nextStatus = decision === 'approve' ? 'approved' : 'rejected';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(takedownRequests)
        .set({ status: nextStatus, note: reason, decidedBy: actor.adminId, decidedAt: now, updatedAt: now })
        .where(eq(takedownRequests.id, id));
      if (decision === 'approve' && existing.releaseId) {
        const releaseRows = await tx.select().from(releases).where(eq(releases.id, existing.releaseId)).limit(1);
        const release = releaseRows[0];
        if (release && release.status !== 'taken_down') {
          await tx.update(releases).set({ status: 'taken_down', updatedAt: now }).where(eq(releases.id, release.id));
          await this.insertReleaseEvent(tx, release.id, release.status, 'taken_down', `Takedown approved: ${reason}`, actor.adminId);
        }
      }
      if (existing.trackId) {
        if (decision === 'approve') {
          await tx.update(tracks).set({ status: 'taken_down', updatedAt: now }).where(eq(tracks.id, existing.trackId));
        } else {
          await tx
            .update(tracks)
            .set({ status: 'published', updatedAt: now })
            .where(and(eq(tracks.id, existing.trackId), eq(tracks.status, 'takedown_pending')));
        }
      }
    });
    return {
      before: { status: existing.status },
      takedown: await this.loadTakedownItem(id),
    };
  }

  async history(): Promise<DistributionHistory> {
    const [eventRows, feeRows] = await Promise.all([
      this.database.db
        .select({ event: distributionStatusEvents, release: releases })
        .from(distributionStatusEvents)
        .innerJoin(releases, eq(distributionStatusEvents.releaseId, releases.id))
        .orderBy(desc(distributionStatusEvents.createdAt))
        .limit(100),
      this.database.db
        .select({ fee: distributionFeeQuotes, release: releases })
        .from(distributionFeeQuotes)
        .innerJoin(releases, eq(distributionFeeQuotes.releaseId, releases.id))
        .orderBy(desc(distributionFeeQuotes.createdAt))
        .limit(100),
    ]);
    return {
      events: eventRows.map(({ event, release }) => ({
        id: event.id,
        releaseId: release.id,
        releaseReference: release.reference,
        releaseTitle: release.title,
        fromStatus: event.fromStatus,
        toStatus: event.toStatus,
        note: event.note,
        actorType: event.actorType,
        createdAt: event.createdAt.toISOString(),
      })),
      fees: feeRows.map(({ fee, release }) => ({
        id: fee.id,
        releaseId: release.id,
        releaseReference: release.reference,
        releaseTitle: release.title,
        coins: fee.coins.toString(),
        status: fee.status,
        transactionId: fee.transactionId,
        createdAt: fee.createdAt.toISOString(),
      })),
    };
  }
}
