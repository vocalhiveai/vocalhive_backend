import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, ilike, inArray, mixhiveJobs, orderItems, orders, or, products, sellers, sql, users, uuidv7, type SQL } from '@vocalhive/db';
import type { MixhiveOrdersQuery, MixhiveProductsQuery, MixhiveSellersQuery } from '@vocalhive/contracts';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceLedgerService } from '../../finance/application/finance-ledger.service.js';
import { FinanceRevenueService } from '../../finance/application/finance-revenue.service.js';
import { MixhiveEventsService } from './mixhive-events.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './mixhive-query.js';

type ProductRow = typeof products.$inferSelect;
type OrderRow = typeof orders.$inferSelect;
type SellerRow = typeof sellers.$inferSelect;
type UserRow = typeof users.$inferSelect;

const PRODUCT_TRANSITIONS: Record<string, string[]> = {
  pending: ['active', 'paused', 'rejected'],
  active: ['paused', 'rejected'],
  paused: ['active', 'rejected'],
  rejected: ['pending', 'active'],
};

const ORDER_TRANSITIONS: Record<string, string[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['tracking', 'delivered', 'cancelled'],
  tracking: ['delivered', 'cancelled'],
  delivered: [],
  disputed: [],
  refunded: [],
  cancelled: [],
};

const ORDER_REFUNDABLE = ['confirmed', 'tracking', 'delivered', 'disputed'];

function percentOf(amountMinor: bigint, ratePercent: string): bigint {
  const basisPoints = BigInt(Math.round(Number(ratePercent || '0') * 100));
  return (amountMinor * basisPoints) / 10_000n;
}

/** Mixhive Marketplace: products, orders/refunds, sellers, disputes and seller payouts. */
@Injectable()
export class MixhiveMarketplaceService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: FinanceLedgerService,
    private readonly revenue: FinanceRevenueService,
    private readonly events: MixhiveEventsService,
  ) {}

  private mapProduct(product: ProductRow, sellerName: string, sellerStatus: string, ownerName: string | null) {
    return {
      id: product.id,
      sellerId: product.sellerId,
      sellerName,
      sellerStatus,
      ownerName: ownerName ?? '',
      name: product.name,
      category: product.category,
      description: product.description,
      priceMinor: product.priceMinor.toString(),
      currency: product.currency,
      stock: product.stock,
      imageUrl: product.imageUrl,
      status: product.status,
      createdAt: product.createdAt.toISOString(),
    };
  }

  private async loadProducts(where: SQL | undefined, page?: { page: number; pageSize: number }) {
    const db = this.database.db;
    const baseQuery = db
      .select({ product: products, sellerName: sellers.businessName, sellerStatus: sellers.status, ownerName: users.fullName })
      .from(products)
      .innerJoin(sellers, eq(products.sellerId, sellers.id))
      .innerJoin(users, eq(sellers.userId, users.id))
      .where(where)
      .orderBy(desc(products.createdAt));
    const rows = page ? await baseQuery.limit(page.pageSize).offset((page.page - 1) * page.pageSize) : await baseQuery;
    return rows.map((row) => this.mapProduct(row.product, row.sellerName, row.sellerStatus, row.ownerName));
  }

  async listProducts(query: MixhiveProductsQuery) {
    const filters: SQL[] = [sql`${products.deletedAt} is null`];
    if (query.status) filters.push(eq(products.status, query.status));
    if (query.category) filters.push(eq(products.category, query.category));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(products.name, pattern),
        ilike(products.category, pattern),
        ilike(sellers.businessName, pattern),
      );
      if (search) filters.push(search);
    }
    const where = and(...filters);
    const totalRows = await this.database.db
      .select({ value: count() })
      .from(products)
      .innerJoin(sellers, eq(products.sellerId, sellers.id))
      .where(where);
    return {
      items: await this.loadProducts(where, { page: query.page, pageSize: query.pageSize }),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updateProduct(id: string, status: string) {
    const db = this.database.db;
    const rows = await db
      .select({ product: products, sellerName: sellers.businessName, sellerStatus: sellers.status, ownerName: users.fullName })
      .from(products)
      .innerJoin(sellers, eq(products.sellerId, sellers.id))
      .innerJoin(users, eq(sellers.userId, users.id))
      .where(eq(products.id, id))
      .limit(1);
    const row = rows[0];
    if (!row || row.product.deletedAt) throw new KernelError('NOT_FOUND', 'Product not found', 404);
    if (!PRODUCT_TRANSITIONS[row.product.status]?.includes(status)) {
      throw new KernelError('INVALID_STATE', `Cannot move a product from ${row.product.status} to ${status}`, 409);
    }
    const now = new Date();
    const [updated] = await db.update(products).set({ status, updatedAt: now }).where(eq(products.id, id)).returning();
    if (!updated) throw new KernelError('UNKNOWN', 'Could not update product', 500);
    return {
      before: { status: row.product.status },
      product: this.mapProduct(updated, row.sellerName, row.sellerStatus, row.ownerName),
    };
  }

  private async orderItemsFor(orderIds: string[]) {
    if (orderIds.length === 0) return new Map<string, Array<{ id: string; productId: string; productName: string; quantity: number; unitPriceMinor: string; totalMinor: string }>>();
    const rows = await this.database.db
      .select({ item: orderItems, productName: products.name })
      .from(orderItems)
      .innerJoin(products, eq(orderItems.productId, products.id))
      .where(inArray(orderItems.orderId, orderIds));
    const map = new Map<string, Array<{ id: string; productId: string; productName: string; quantity: number; unitPriceMinor: string; totalMinor: string }>>();
    for (const row of rows) {
      const list = map.get(row.item.orderId) ?? [];
      list.push({
        id: row.item.id,
        productId: row.item.productId,
        productName: row.productName,
        quantity: row.item.quantity,
        unitPriceMinor: row.item.unitPriceMinor.toString(),
        totalMinor: row.item.totalMinor.toString(),
      });
      map.set(row.item.orderId, list);
    }
    return map;
  }

  private mapOrder(order: OrderRow, customerName: string, items: Array<{ id: string; productId: string; productName: string; quantity: number; unitPriceMinor: string; totalMinor: string }>) {
    return {
      id: order.id,
      reference: order.reference,
      userId: order.userId,
      customerName: order.customerName ?? customerName,
      accountName: customerName,
      status: order.status,
      subtotalMinor: order.subtotalMinor.toString(),
      feesMinor: order.feesMinor.toString(),
      totalMinor: order.totalMinor.toString(),
      currency: order.currency,
      shippingAddress: order.shippingAddress,
      items,
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
    };
  }

  private async getOrder(id: string) {
    const db = this.database.db;
    const rows = await db
      .select({ order: orders, customerName: users.fullName })
      .from(orders)
      .innerJoin(users, eq(orders.userId, users.id))
      .where(eq(orders.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Order not found', 404);
    const items = await this.orderItemsFor([id]);
    const order = this.mapOrder(row.order, row.customerName, items.get(id) ?? []);
    return { order: row.order, item: order };
  }

  async listOrders(query: MixhiveOrdersQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(orders.status, query.status));
    if (query.view === 'disputes') filters.push(eq(orders.status, 'disputed'));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(
        ilike(orders.reference, pattern),
        ilike(orders.customerName, pattern),
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
      );
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(orders).innerJoin(users, eq(orders.userId, users.id)).where(where),
      db
        .select({ order: orders, customerName: users.fullName })
        .from(orders)
        .innerJoin(users, eq(orders.userId, users.id))
        .where(where)
        .orderBy(desc(orders.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const items = await this.orderItemsFor(rows.map((row) => row.order.id));
    return {
      items: rows.map((row) => this.mapOrder(row.order, row.customerName, items.get(row.order.id) ?? [])),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updateOrderStatus(id: string, status: string, reason: string) {
    const db = this.database.db;
    const { order, item } = await this.getOrder(id);
    if (!ORDER_TRANSITIONS[order.status]?.includes(status)) {
      throw new KernelError('INVALID_STATE', `Cannot move an order from ${order.status} to ${status}`, 409);
    }
    const now = new Date();
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx.update(orders).set({ status, updatedAt: now }).where(eq(orders.id, id));
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'mixhive.order.status_changed',
        aggregateType: 'order',
        aggregateId: id,
        userId: order.userId,
        title: 'Order status updated',
        body: `Order ${order.reference} is now ${status}: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return { before: { status: order.status }, order: { ...item, status, updatedAt: now.toISOString() } };
  }

  async refundOrder(id: string, reason: string) {
    const db = this.database.db;
    const { order, item } = await this.getOrder(id);
    if (!ORDER_REFUNDABLE.includes(order.status)) {
      throw new KernelError('INVALID_STATE', `Cannot refund an order in ${order.status} status`, 409);
    }
    if (order.totalMinor <= 0n) throw new KernelError('VALIDATION_ERROR', 'Order has no amount to refund', 400);
    const idempotencyKey = `mixhive-order-refund:${order.id}`;
    const existingKeys = await this.ledger.existingTransactionKeys([idempotencyKey]);
    if (existingKeys.has(idempotencyKey)) throw new KernelError('CONFLICT', 'A refund was already issued for this order', 409);
    const refund = await this.ledger.refundCash({
      userId: order.userId,
      amountMinor: order.totalMinor,
      currency: order.currency,
      reference: `REFUND-${order.reference}`,
      idempotencyKey,
      reason,
      metadata: { orderId: order.id, source: 'mixhive_order_refund' },
    });
    const now = new Date();
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx.update(orders).set({ status: 'refunded', updatedAt: now }).where(eq(orders.id, id));
      for (const line of item.items) {
        await tx
          .update(products)
          .set({ stock: sql`${products.stock} + ${line.quantity}`, updatedAt: now })
          .where(eq(products.id, line.productId));
      }
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'mixhive.order.refunded',
        aggregateType: 'order',
        aggregateId: id,
        userId: order.userId,
        title: 'Order refund issued',
        body: `A refund of ${order.totalMinor.toString()} ${order.currency} was sent to your cash wallet: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: order.status, refundAmountMinor: order.totalMinor.toString() },
      refund: {
        transactionId: refund.transactionId,
        amountMinor: order.totalMinor.toString(),
        currency: order.currency,
        balanceMinor: refund.balanceMinor,
        replayed: refund.replayed,
      },
      order: { ...item, status: 'refunded', updatedAt: now.toISOString() },
    };
  }

  async resolveOrderDispute(id: string, outcome: 'completed' | 'refunded', reason: string) {
    if (outcome === 'refunded') return this.refundOrder(id, reason);
    const db = this.database.db;
    const { order, item } = await this.getOrder(id);
    if (order.status !== 'disputed') throw new KernelError('INVALID_STATE', 'Only disputed orders can be resolved', 409);
    const now = new Date();
    let outboxId = '';
    await db.transaction(async (tx) => {
      await tx.update(orders).set({ status: 'delivered', updatedAt: now }).where(eq(orders.id, id));
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'mixhive.order.dispute_resolved',
        aggregateType: 'order',
        aggregateId: id,
        userId: order.userId,
        title: 'Order dispute resolved',
        body: `Your order dispute was resolved in favour of delivery: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return { before: { status: order.status }, order: { ...item, status: 'delivered', updatedAt: now.toISOString() } };
  }

  private mapSeller(seller: SellerRow, user: UserRow, productCount: number) {
    return {
      id: seller.id,
      userId: seller.userId,
      ownerName: user.fullName,
      ownerEmail: user.email,
      businessName: seller.businessName,
      status: seller.status,
      payoutDetails: seller.payoutDetails,
      productCount,
      createdAt: seller.createdAt.toISOString(),
    };
  }

  async listSellers(query: MixhiveSellersQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(sellers.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const search = or(ilike(sellers.businessName, pattern), ilike(users.fullName, pattern), ilike(users.email, pattern));
      if (search) filters.push(search);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(sellers).innerJoin(users, eq(sellers.userId, users.id)).where(where),
      db
        .select({ seller: sellers, user: users })
        .from(sellers)
        .innerJoin(users, eq(sellers.userId, users.id))
        .where(where)
        .orderBy(desc(sellers.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const counts = new Map<string, number>();
    if (rows.length > 0) {
      const productCounts = await db
        .select({ sellerId: products.sellerId, value: count() })
        .from(products)
        .where(inArray(products.sellerId, rows.map((row) => row.seller.id)))
        .groupBy(products.sellerId);
      for (const row of productCounts) counts.set(row.sellerId, toNumber(row.value));
    }
    return {
      items: rows.map((row) => this.mapSeller(row.seller, row.user, counts.get(row.seller.id) ?? 0)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async updateSeller(id: string, status: string) {
    const db = this.database.db;
    const rows = await db
      .select({ seller: sellers, user: users })
      .from(sellers)
      .innerJoin(users, eq(sellers.userId, users.id))
      .where(eq(sellers.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Seller not found', 404);
    const updated = await db.update(sellers).set({ status, updatedAt: new Date() }).where(eq(sellers.id, id)).returning();
    const seller = updated[0];
    if (!seller) throw new KernelError('UNKNOWN', 'Could not update seller', 500);
    const productCounts = await db.select({ value: count() }).from(products).where(eq(products.sellerId, id));
    const summary = this.mapSeller(seller, row.user, toNumber(productCounts[0]?.value));
    return {
      before: { status: row.seller.status },
      seller: summary,
      summary,
    };
  }

  private async payoutData() {
    const db = this.database.db;
    const jobs = await db
      .select()
      .from(mixhiveJobs)
      .where(eq(mixhiveJobs.type, 'seller_payout'))
      .orderBy(desc(mixhiveJobs.createdAt));
    const paidOrderIds = new Set<string>();
    const history = jobs.map((job) => {
      const result = (job.result ?? {}) as Record<string, unknown>;
      const orderIds = Array.isArray(result.orderIds) ? result.orderIds.filter((value): value is string => typeof value === 'string') : [];
      for (const orderId of orderIds) paidOrderIds.add(orderId);
      return {
        id: job.id,
        sellerId: job.referenceId,
        sellerName: typeof result.sellerName === 'string' ? result.sellerName : '',
        status: job.status,
        orderCount: orderIds.length,
        orderIds,
        grossMinor: typeof result.grossMinor === 'string' ? result.grossMinor : '0',
        commissionPercent: typeof result.commissionPercent === 'string' ? result.commissionPercent : '0',
        commissionMinor: typeof result.commissionMinor === 'string' ? result.commissionMinor : '0',
        netMinor: typeof result.netMinor === 'string' ? result.netMinor : '0',
        currency: typeof result.currency === 'string' ? result.currency : 'NGN',
        reason: typeof result.reason === 'string' ? result.reason : '',
        createdAt: job.createdAt.toISOString(),
        completedAt: isoText(job.completedAt),
      };
    });

    const rows = await db.execute<{
      order_id: string;
      seller_id: string;
      business_name: string;
      owner_name: string;
      currency: string;
      total_minor: string;
    }>(sql`
      SELECT o.id AS order_id, p.seller_id, s.business_name, u.full_name AS owner_name, o.currency, oi.total_minor::text AS total_minor
        FROM orders o
        JOIN order_items oi ON oi.order_id = o.id
        JOIN products p ON p.id = oi.product_id
        JOIN sellers s ON s.id = p.seller_id
        JOIN users u ON u.id = s.user_id
       WHERE o.status = 'delivered'
       ORDER BY o.created_at DESC
    `);
    const groups = new Map<
      string,
      { sellerId: string; sellerName: string; ownerName: string; currency: string; grossMinor: bigint; orderIds: Set<string> }
    >();
    for (const row of rows) {
      if (paidOrderIds.has(row.order_id)) continue;
      const group =
        groups.get(row.seller_id) ??
        {
          sellerId: row.seller_id,
          sellerName: row.business_name,
          ownerName: row.owner_name,
          currency: row.currency,
          grossMinor: 0n,
          orderIds: new Set<string>(),
        };
      group.grossMinor += BigInt(row.total_minor);
      group.orderIds.add(row.order_id);
      groups.set(row.seller_id, group);
    }
    const rules = await this.revenue.mixhivePricingRules();
    const commissionPercent = rules.find((rule) => rule.key === 'mixhive.commission')?.ratePercent ?? '0';
    const pending = [...groups.values()].map((group) => {
      const commissionMinor = percentOf(group.grossMinor, commissionPercent);
      const netMinor = group.grossMinor - commissionMinor;
      return {
        sellerId: group.sellerId,
        sellerName: group.sellerName,
        ownerName: group.ownerName,
        currency: group.currency,
        orderCount: group.orderIds.size,
        orderIds: [...group.orderIds],
        grossMinor: group.grossMinor.toString(),
        commissionPercent,
        commissionMinor: commissionMinor.toString(),
        netMinor: netMinor.toString(),
      };
    });
    return { pending, history };
  }

  async listPayouts() {
    const data = await this.payoutData();
    return {
      items: data.pending,
      history: data.history,
      summary: {
        pendingCount: data.pending.length,
        pendingNetMinor: data.pending.reduce((sum, item) => sum + BigInt(item.netMinor), 0n).toString(),
        paidCount: data.history.length,
        paidNetMinor: data.history.reduce((sum, item) => sum + BigInt(item.netMinor), 0n).toString(),
      },
    };
  }

  async releaseSellerPayout(sellerId: string, reason: string) {
    const data = await this.payoutData();
    const pending = data.pending.find((item) => item.sellerId === sellerId);
    if (!pending) throw new KernelError('INVALID_STATE', 'No eligible delivered orders are pending payout for this seller', 409);
    const id = uuidv7();
    const now = new Date();
    const result = {
      sellerName: pending.sellerName,
      orderIds: pending.orderIds,
      grossMinor: pending.grossMinor,
      commissionPercent: pending.commissionPercent,
      commissionMinor: pending.commissionMinor,
      netMinor: pending.netMinor,
      currency: pending.currency,
      reason,
    };
    await this.database.db.insert(mixhiveJobs).values({
      id,
      type: 'seller_payout',
      referenceId: sellerId,
      status: 'completed',
      attempts: 1,
      result,
      startedAt: now,
      completedAt: now,
    });
    return {
      before: { sellerId, pendingNetMinor: pending.netMinor },
      payout: {
        id,
        sellerId,
        ...result,
        status: 'completed',
        createdAt: now.toISOString(),
        completedAt: now.toISOString(),
      },
    };
  }
}
