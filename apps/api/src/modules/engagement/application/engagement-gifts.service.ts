import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  giftCategories,
  giftTransactions,
  gifts,
  ilike,
  inArray,
  or,
  sql,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type {
  GiftCategoryUpdate,
  GiftCreate,
  GiftTransactionsQuery,
  GiftUpdate,
  GiftsQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceLedgerService } from '../../finance/application/finance-ledger.service.js';
import { EngagementEventsService } from './engagement-events.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './engagement-query.js';

type GiftRow = typeof gifts.$inferSelect;
type TransactionRow = typeof giftTransactions.$inferSelect;

function mapGift(gift: GiftRow, categoryName: string) {
  return {
    id: gift.id,
    name: gift.name,
    description: gift.description,
    categoryId: gift.categoryId,
    categoryName,
    coinCost: gift.coinCost.toString(),
    imageUrl: gift.imageUrl,
    animationUrl: gift.animationUrl,
    isFeatured: gift.isFeatured,
    sentCount: gift.sentCount.toString(),
    status: gift.status,
    sortOrder: gift.sortOrder,
    createdAt: gift.createdAt.toISOString(),
    updatedAt: gift.updatedAt.toISOString(),
  };
}

function mapTransaction(
  txn: TransactionRow,
  giftName: string,
  senderName: string,
  senderHandle: string,
  receiverName: string,
  receiverHandle: string,
) {
  return {
    id: txn.id,
    giftId: txn.giftId,
    giftName,
    senderUserId: txn.senderUserId,
    senderName,
    senderHandle,
    receiverUserId: txn.receiverUserId,
    receiverName,
    receiverHandle,
    quantity: txn.quantity,
    coinsTotal: txn.coinsTotal.toString(),
    context: txn.context,
    contextId: txn.contextId,
    status: txn.status,
    flaggedReason: txn.flaggedReason,
    transactionId: txn.transactionId,
    createdAt: txn.createdAt.toISOString(),
  };
}

/** Gifts catalogue, categories, pricing and transactions (build.md Phase 12). */
@Injectable()
export class EngagementGiftsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: FinanceLedgerService,
    private readonly events: EngagementEventsService,
  ) {}

  async overview() {
    const rows = await this.database.db.execute<{
      active_gifts: number;
      total_gifts: number;
      categories: number;
      active_categories: number;
      sent_30d: number;
      coins_volume: string;
      flagged_transactions: number;
      refunded_transactions: number;
      completed_transactions: number;
    }>(sql`
      SELECT
        (SELECT count(*) FROM gifts WHERE deleted_at IS NULL AND status = 'active')::int AS active_gifts,
        (SELECT count(*) FROM gifts WHERE deleted_at IS NULL)::int AS total_gifts,
        (SELECT count(*) FROM gift_categories)::int AS categories,
        (SELECT count(*) FROM gift_categories WHERE is_active = true)::int AS active_categories,
        (SELECT COALESCE(sum(quantity), 0)::int FROM gift_transactions
          WHERE status IN ('completed','flagged') AND created_at >= now() - interval '30 days') AS sent_30d,
        (SELECT COALESCE(sum(coins_total), 0)::text FROM gift_transactions
          WHERE status IN ('completed','flagged')) AS coins_volume,
        (SELECT count(*) FROM gift_transactions WHERE status = 'flagged')::int AS flagged_transactions,
        (SELECT count(*) FROM gift_transactions WHERE status = 'refunded')::int AS refunded_transactions,
        (SELECT count(*) FROM gift_transactions WHERE status = 'completed')::int AS completed_transactions
    `);
    const kpi = rows[0];
    return {
      kpis: {
        activeGifts: toNumber(kpi?.active_gifts),
        totalGifts: toNumber(kpi?.total_gifts),
        categories: toNumber(kpi?.categories),
        activeCategories: toNumber(kpi?.active_categories),
        sent30d: toNumber(kpi?.sent_30d),
        coinsVolume: kpi?.coins_volume ?? '0',
        flaggedTransactions: toNumber(kpi?.flagged_transactions),
        refundedTransactions: toNumber(kpi?.refunded_transactions),
        completedTransactions: toNumber(kpi?.completed_transactions),
      },
    };
  }

  async listCategories() {
    const rows = await this.database.db.execute<{
      id: string;
      name: string;
      slug: string;
      sort_order: number;
      is_active: boolean;
      gift_count: number;
      active_gift_count: number;
      total_sent: string;
      min_cost: string;
      max_cost: string;
      average_cost: string;
    }>(sql`
      SELECT c.id, c.name, c.slug, c.sort_order, c.is_active,
        count(g.id) FILTER (WHERE g.deleted_at IS NULL)::int AS gift_count,
        count(g.id) FILTER (WHERE g.deleted_at IS NULL AND g.status = 'active')::int AS active_gift_count,
        COALESCE(sum(g.sent_count) FILTER (WHERE g.deleted_at IS NULL), 0)::text AS total_sent,
        COALESCE(min(g.coin_cost) FILTER (WHERE g.deleted_at IS NULL), 0)::text AS min_cost,
        COALESCE(max(g.coin_cost) FILTER (WHERE g.deleted_at IS NULL), 0)::text AS max_cost,
        COALESCE(round(avg(g.coin_cost) FILTER (WHERE g.deleted_at IS NULL)), 0)::text AS average_cost
      FROM gift_categories c
      LEFT JOIN gifts g ON g.category_id = c.id
      GROUP BY c.id
      ORDER BY c.sort_order ASC, c.name ASC
    `);
    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        sortOrder: Number(row.sort_order),
        isActive: row.is_active,
        giftCount: Number(row.gift_count),
        activeGiftCount: Number(row.active_gift_count),
        totalSent: row.total_sent,
        minCoinCost: row.min_cost,
        maxCoinCost: row.max_cost,
        averageCoinCost: row.average_cost,
      })),
    };
  }

  async updateCategory(id: string, input: GiftCategoryUpdate) {
    const db = this.database.db;
    const existingRows = await db.select().from(giftCategories).where(eq(giftCategories.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Gift category not found', 404);
    if (input.name !== undefined && input.name !== existing.name) {
      const clash = await db.select({ id: giftCategories.id }).from(giftCategories).where(eq(giftCategories.name, input.name)).limit(1);
      if (clash[0]) throw new KernelError('CONFLICT', 'A gift category with this name already exists', 409);
    }
    const changes: Partial<typeof giftCategories.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) changes.name = input.name;
    if (input.sortOrder !== undefined) changes.sortOrder = input.sortOrder;
    if (input.isActive !== undefined) changes.isActive = input.isActive;
    const updated = await db.update(giftCategories).set(changes).where(eq(giftCategories.id, id)).returning();
    const category = updated[0];
    if (!category) throw new KernelError('UNKNOWN', 'Could not update gift category', 500);
    return {
      before: { name: existing.name, sortOrder: existing.sortOrder, isActive: existing.isActive, note: input.reason },
      category,
    };
  }

  async listGifts(query: GiftsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [sql`${gifts.deletedAt} IS NULL`];
    if (query.categoryId) filters.push(eq(gifts.categoryId, query.categoryId));
    if (query.status) filters.push(eq(gifts.status, query.status));
    if (query.featured !== undefined) filters.push(eq(gifts.isFeatured, query.featured));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(gifts.name, pattern), ilike(giftCategories.name, pattern), ilike(gifts.description, pattern));
      if (match) filters.push(match);
    }
    const where = and(...filters);
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(gifts)
        .innerJoin(giftCategories, eq(gifts.categoryId, giftCategories.id))
        .where(where),
      db
        .select({ gift: gifts, categoryName: giftCategories.name })
        .from(gifts)
        .innerJoin(giftCategories, eq(gifts.categoryId, giftCategories.id))
        .where(where)
        .orderBy(asc(gifts.sortOrder), asc(gifts.name))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map(({ gift, categoryName }) => mapGift(gift, categoryName)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async createGift(input: GiftCreate) {
    const db = this.database.db;
    const category = await db.select({ id: giftCategories.id, name: giftCategories.name }).from(giftCategories).where(eq(giftCategories.id, input.categoryId)).limit(1);
    if (!category[0]) throw new KernelError('NOT_FOUND', 'Gift category not found', 404);
    const inserted = await db
      .insert(gifts)
      .values({
        id: uuidv7(),
        categoryId: input.categoryId,
        name: input.name,
        description: input.description ?? null,
        coinCost: BigInt(input.coinCost),
        imageUrl: input.imageUrl ?? null,
        animationUrl: input.animationUrl ?? null,
        isFeatured: input.isFeatured,
        sentCount: 0n,
        status: input.status,
        sortOrder: input.sortOrder,
      })
      .returning();
    const gift = inserted[0];
    if (!gift) throw new KernelError('UNKNOWN', 'Could not create gift', 500);
    return { before: { note: input.reason }, gift: mapGift(gift, category[0].name) };
  }

  async updateGift(id: string, input: GiftUpdate) {
    const db = this.database.db;
    const rows = await db
      .select({ gift: gifts, categoryName: giftCategories.name })
      .from(gifts)
      .innerJoin(giftCategories, eq(gifts.categoryId, giftCategories.id))
      .where(and(eq(gifts.id, id), sql`${gifts.deletedAt} IS NULL`))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Gift not found', 404);
    let categoryName = existing.categoryName;
    if (input.categoryId !== undefined && input.categoryId !== existing.gift.categoryId) {
      const category = await db.select({ name: giftCategories.name }).from(giftCategories).where(eq(giftCategories.id, input.categoryId)).limit(1);
      if (!category[0]) throw new KernelError('NOT_FOUND', 'Gift category not found', 404);
      categoryName = category[0].name;
    }
    const changes: Partial<typeof gifts.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) changes.name = input.name;
    if (input.categoryId !== undefined) changes.categoryId = input.categoryId;
    if (input.description !== undefined) changes.description = input.description;
    if (input.coinCost !== undefined) changes.coinCost = BigInt(input.coinCost);
    if (input.imageUrl !== undefined) changes.imageUrl = input.imageUrl;
    if (input.animationUrl !== undefined) changes.animationUrl = input.animationUrl;
    if (input.isFeatured !== undefined) changes.isFeatured = input.isFeatured;
    if (input.status !== undefined) changes.status = input.status;
    if (input.sortOrder !== undefined) changes.sortOrder = input.sortOrder;
    const updated = await db.update(gifts).set(changes).where(eq(gifts.id, id)).returning();
    const gift = updated[0];
    if (!gift) throw new KernelError('UNKNOWN', 'Could not update gift', 500);
    return {
      before: { name: existing.gift.name, coinCost: existing.gift.coinCost.toString(), status: existing.gift.status, note: input.reason },
      gift: mapGift(gift, categoryName),
    };
  }

  async cloneGift(id: string, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ gift: gifts, categoryName: giftCategories.name })
      .from(gifts)
      .innerJoin(giftCategories, eq(gifts.categoryId, giftCategories.id))
      .where(and(eq(gifts.id, id), sql`${gifts.deletedAt} IS NULL`))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Gift not found', 404);
    const inserted = await db
      .insert(gifts)
      .values({
        id: uuidv7(),
        categoryId: existing.gift.categoryId,
        name: `${existing.gift.name} Copy`.slice(0, 120),
        description: existing.gift.description,
        coinCost: existing.gift.coinCost,
        imageUrl: existing.gift.imageUrl,
        animationUrl: existing.gift.animationUrl,
        isFeatured: false,
        sentCount: 0n,
        status: 'disabled',
        sortOrder: existing.gift.sortOrder + 1,
      })
      .returning();
    const gift = inserted[0];
    if (!gift) throw new KernelError('UNKNOWN', 'Could not clone gift', 500);
    return { before: { note: reason }, gift: mapGift(gift, rows[0].categoryName) };
  }

  async listTransactions(query: GiftTransactionsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(giftTransactions.status, query.status));
    if (query.context) filters.push(eq(giftTransactions.context, query.context));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(gifts.name, pattern),
        ilike(giftTransactions.context, pattern),
        ilike(giftTransactions.flaggedReason, pattern),
        sql`${giftTransactions.id}::text ILIKE ${pattern}`,
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(giftTransactions).innerJoin(gifts, eq(giftTransactions.giftId, gifts.id)).where(where),
      db
        .select({
          txn: giftTransactions,
          giftName: gifts.name,
          senderName: users.fullName,
          senderHandle: users.handle,
        })
        .from(giftTransactions)
        .innerJoin(gifts, eq(giftTransactions.giftId, gifts.id))
        .innerJoin(users, eq(giftTransactions.senderUserId, users.id))
        .where(where)
        .orderBy(desc(giftTransactions.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const receiverIds = [...new Set(rows.map((row) => row.txn.receiverUserId))];
    const receiverRows = receiverIds.length
      ? await db.select({ id: users.id, fullName: users.fullName, handle: users.handle }).from(users).where(inArray(users.id, receiverIds))
      : [];
    const receivers = new Map(receiverRows.map((row) => [row.id, row]));
    return {
      items: rows.map((row) => {
        const receiver = receivers.get(row.txn.receiverUserId);
        return mapTransaction(row.txn, row.giftName, row.senderName, row.senderHandle, receiver?.fullName ?? 'Unknown user', receiver?.handle ?? 'unknown');
      }),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async flagTransaction(id: string, reason: string) {
    const db = this.database.db;
    const existingRows = await db.select().from(giftTransactions).where(eq(giftTransactions.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Gift transaction not found', 404);
    if (existing.status !== 'completed' && existing.status !== 'flagged') {
      throw new KernelError('INVALID_STATE', 'Only completed or flagged gift transactions can be flagged', 409);
    }
    const updated = await db
      .update(giftTransactions)
      .set({ status: 'flagged', flaggedReason: reason })
      .where(eq(giftTransactions.id, id))
      .returning();
    const txn = updated[0];
    if (!txn) throw new KernelError('UNKNOWN', 'Could not flag gift transaction', 500);
    return { before: { status: existing.status, flaggedReason: existing.flaggedReason, note: reason }, transaction: txn };
  }

  async refundTransaction(actor: RequestActor, id: string, reason: string) {
    const db = this.database.db;
    const rows = await db
      .select({ txn: giftTransactions, giftName: gifts.name })
      .from(giftTransactions)
      .innerJoin(gifts, eq(giftTransactions.giftId, gifts.id))
      .where(eq(giftTransactions.id, id))
      .limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Gift transaction not found', 404);
    if (!['completed', 'flagged', 'refunded'].includes(existing.txn.status)) {
      throw new KernelError('INVALID_STATE', 'This gift transaction cannot be refunded', 409);
    }
    const refund = await this.ledger.refundCoins({
      userId: existing.txn.senderUserId,
      amountMinor: existing.txn.coinsTotal,
      reference: `GIFT-REFUND-${existing.txn.id.slice(0, 8).toUpperCase()}`,
      idempotencyKey: `gift-refund:${existing.txn.id}`,
      reason: `Gift refund: ${reason}`,
      metadata: { giftTransactionId: existing.txn.id, giftId: existing.txn.giftId, actorId: actor.adminId },
    });
    if (existing.txn.status !== 'refunded') {
      const outboxId = await db.transaction(async (tx) => {
        await tx
          .update(giftTransactions)
          .set({ status: 'refunded', flaggedReason: reason, transactionId: refund.transactionId })
          .where(eq(giftTransactions.id, id));
        return this.events.queueNotification(tx, {
          eventType: 'engagement.gift.refunded',
          aggregateType: 'gift_transaction',
          aggregateId: id,
          userId: existing.txn.senderUserId,
          templateKey: 'gift_refunded',
          title: 'Gift refund processed',
          body: `${existing.txn.coinsTotal.toString()} V-Coins were returned to your wallet under a V-Coin refund.`,
        });
      });
      await this.events.wake(outboxId);
    }
    const updatedRows = await db
      .select({
        txn: giftTransactions,
        giftName: gifts.name,
        senderName: users.fullName,
        senderHandle: users.handle,
      })
      .from(giftTransactions)
      .innerJoin(gifts, eq(giftTransactions.giftId, gifts.id))
      .innerJoin(users, eq(giftTransactions.senderUserId, users.id))
      .where(eq(giftTransactions.id, id))
      .limit(1);
    const row = updatedRows[0];
    if (!row) throw new KernelError('UNKNOWN', 'Could not load refunded transaction', 500);
    const receiverRows = await db.select({ fullName: users.fullName, handle: users.handle }).from(users).where(eq(users.id, row.txn.receiverUserId)).limit(1);
    const receiver = receiverRows[0];
    return {
      before: { status: existing.txn.status, flaggedReason: existing.txn.flaggedReason, transactionId: existing.txn.transactionId, note: reason },
      transaction: mapTransaction(row.txn, row.giftName, row.senderName, row.senderHandle, receiver?.fullName ?? 'Unknown user', receiver?.handle ?? 'unknown'),
      refund: {
        transactionId: refund.transactionId,
        replayed: refund.replayed,
        amountMinor: existing.txn.coinsTotal.toString(),
        balanceMinor: refund.balanceMinor,
        currency: 'VCOIN',
        createdAt: isoText(existing.txn.createdAt),
      },
    };
  }
}
