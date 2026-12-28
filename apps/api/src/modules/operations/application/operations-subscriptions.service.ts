import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  coupons,
  desc,
  eq,
  ilike,
  or,
  sql,
  subscriptionEvents,
  subscriptionPlans,
  subscriptions,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type {
  BillingEventsQuery,
  CouponCreate,
  CouponUpdate,
  CouponsQuery,
  SubscriberAction,
  SubscriberRefund,
  SubscribersQuery,
  SubscriptionPlanCreate,
  SubscriptionPlanUpdate,
  SubscriptionPlansQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceLedgerService } from '../../finance/application/finance-ledger.service.js';
import { OperationsEventsService } from './operations-events.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './operations-query.js';

type PlanRow = typeof subscriptionPlans.$inferSelect;

function mapPlan(plan: PlanRow) {
  const features = Array.isArray(plan.features)
    ? (plan.features as Array<{ key?: string; label?: string; included?: boolean }>)
    : [];
  return {
    id: plan.id,
    key: plan.key,
    name: plan.name,
    description: plan.description,
    priceMinor: plan.priceMinor.toString(),
    currency: plan.currency,
    interval: plan.interval,
    trialDays: plan.trialDays,
    features,
    status: plan.status,
    sortOrder: plan.sortOrder,
    createdAt: plan.createdAt.toISOString(),
    updatedAt: plan.updatedAt.toISOString(),
  };
}

/** Subscription plans, subscribers, coupons, billing events and analytics (build.md Phase 13). */
@Injectable()
export class OperationsSubscriptionsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: FinanceLedgerService,
    private readonly events: OperationsEventsService,
  ) {}

  async overview() {
    const rows = await this.database.db.execute<{
      active_subscribers: number;
      total_subscribers: number;
      cancelled_30d: number;
      plans: number;
      published_plans: number;
      mrr_minor: string;
      arr_minor: string;
    }>(sql`
      SELECT
        (SELECT count(*) FROM subscriptions WHERE status IN ('active','trialing'))::int AS active_subscribers,
        (SELECT count(*) FROM subscriptions)::int AS total_subscribers,
        (SELECT count(*) FROM subscriptions WHERE status = 'cancelled' AND cancelled_at >= now() - interval '30 days')::int AS cancelled_30d,
        (SELECT count(*) FROM subscription_plans)::int AS plans,
        (SELECT count(*) FROM subscription_plans WHERE status = 'published')::int AS published_plans,
        (
          SELECT COALESCE(sum(CASE
            WHEN sp.interval = 'yearly' THEN sp.price_minor / 12
            WHEN sp.interval = 'quarterly' THEN sp.price_minor / 3
            ELSE sp.price_minor END), 0)::text
          FROM subscriptions s
          INNER JOIN subscription_plans sp ON sp.id = s.plan_id
          WHERE s.status IN ('active','trialing')
        ) AS mrr_minor,
        (
          SELECT (COALESCE(sum(CASE
            WHEN sp.interval = 'yearly' THEN sp.price_minor / 12
            WHEN sp.interval = 'quarterly' THEN sp.price_minor / 3
            ELSE sp.price_minor END), 0) * 12)::text
          FROM subscriptions s
          INNER JOIN subscription_plans sp ON sp.id = s.plan_id
          WHERE s.status IN ('active','trialing')
        ) AS arr_minor
    `);
    const kpi = rows[0];
    const active = toNumber(kpi?.active_subscribers);
    const cancelled30d = toNumber(kpi?.cancelled_30d);
    const mrr = kpi?.mrr_minor ?? '0';
    const arr = kpi?.arr_minor ?? '0';
    const arpu = active > 0 ? (BigInt(mrr) / BigInt(active)).toString() : '0';
    const churnBase = active + cancelled30d;
    const churnPercent = churnBase > 0 ? Number(((cancelled30d / churnBase) * 100).toFixed(2)) : 0;
    return {
      kpis: {
        activeSubscribers: active,
        totalSubscribers: toNumber(kpi?.total_subscribers),
        mrrMinor: mrr,
        arrMinor: arr,
        arpuMinor: arpu,
        churnPercent,
        plans: toNumber(kpi?.plans),
        publishedPlans: toNumber(kpi?.published_plans),
      },
    };
  }

  async listPlans(query: SubscriptionPlansQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(subscriptionPlans.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(subscriptionPlans.name, pattern), ilike(subscriptionPlans.key, pattern), ilike(subscriptionPlans.description, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(subscriptionPlans).where(where),
      db
        .select()
        .from(subscriptionPlans)
        .where(where)
        .orderBy(asc(subscriptionPlans.sortOrder), asc(subscriptionPlans.name))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows.map(mapPlan), meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize) };
  }

  async createPlan(input: SubscriptionPlanCreate) {
    const db = this.database.db;
    const clash = await db.select({ id: subscriptionPlans.id }).from(subscriptionPlans).where(eq(subscriptionPlans.key, input.key)).limit(1);
    if (clash[0]) throw new KernelError('CONFLICT', 'A plan with this key already exists', 409);
    const inserted = await db
      .insert(subscriptionPlans)
      .values({
        id: uuidv7(),
        key: input.key,
        name: input.name,
        description: input.description ?? null,
        priceMinor: BigInt(input.priceMinor),
        currency: input.currency.toUpperCase(),
        interval: input.interval,
        trialDays: input.trialDays,
        features: input.features as unknown as Record<string, unknown>,
        status: 'draft',
        sortOrder: input.sortOrder,
      })
      .returning();
    const plan = inserted[0];
    if (!plan) throw new KernelError('UNKNOWN', 'Could not create subscription plan', 500);
    return { before: { note: input.reason }, plan: mapPlan(plan) };
  }

  async updatePlan(id: string, input: SubscriptionPlanUpdate) {
    const db = this.database.db;
    const rows = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Subscription plan not found', 404);
    const changes: Partial<typeof subscriptionPlans.$inferInsert> = { updatedAt: new Date() };
    if (input.name !== undefined) changes.name = input.name;
    if (input.description !== undefined) changes.description = input.description;
    if (input.priceMinor !== undefined) changes.priceMinor = BigInt(input.priceMinor);
    if (input.currency !== undefined) changes.currency = input.currency.toUpperCase();
    if (input.interval !== undefined) changes.interval = input.interval;
    if (input.trialDays !== undefined) changes.trialDays = input.trialDays;
    if (input.features !== undefined) changes.features = input.features as unknown as Record<string, unknown>;
    if (input.sortOrder !== undefined) changes.sortOrder = input.sortOrder;
    const updated = await db.update(subscriptionPlans).set(changes).where(eq(subscriptionPlans.id, id)).returning();
    const plan = updated[0];
    if (!plan) throw new KernelError('UNKNOWN', 'Could not update subscription plan', 500);
    return {
      before: { name: existing.name, priceMinor: existing.priceMinor.toString(), status: existing.status, note: input.reason },
      plan: mapPlan(plan),
    };
  }

  async planAction(id: string, action: 'publish' | 'archive', reason: string) {
    const db = this.database.db;
    const rows = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Subscription plan not found', 404);
    const nextStatus = action === 'publish' ? 'published' : 'archived';
    if (existing.status === nextStatus) {
      throw new KernelError('CONFLICT', `This plan is already ${nextStatus}`, 409);
    }
    const updated = await db
      .update(subscriptionPlans)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(subscriptionPlans.id, id))
      .returning();
    const plan = updated[0];
    if (!plan) throw new KernelError('UNKNOWN', 'Could not update subscription plan', 500);
    return { before: { status: existing.status, note: reason }, plan: mapPlan(plan) };
  }

  async listSubscribers(query: SubscribersQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(subscriptions.status, query.status));
    if (query.planId) filters.push(eq(subscriptions.planId, query.planId));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
        ilike(users.handle, pattern),
        ilike(subscriptionPlans.name, pattern),
        sql`${subscriptions.id}::text ILIKE ${pattern}`,
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(subscriptions)
        .innerJoin(users, eq(subscriptions.userId, users.id))
        .innerJoin(subscriptionPlans, eq(subscriptions.planId, subscriptionPlans.id))
        .where(where),
      db
        .select({ subscription: subscriptions, userName: users.fullName, userEmail: users.email, userHandle: users.handle, plan: subscriptionPlans })
        .from(subscriptions)
        .innerJoin(users, eq(subscriptions.userId, users.id))
        .innerJoin(subscriptionPlans, eq(subscriptions.planId, subscriptionPlans.id))
        .where(where)
        .orderBy(desc(subscriptions.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.subscription.id,
        userId: row.subscription.userId,
        userName: row.userName,
        userEmail: row.userEmail,
        userHandle: row.userHandle,
        planId: row.subscription.planId,
        planName: row.plan.name,
        planInterval: row.plan.interval,
        priceMinor: row.plan.priceMinor.toString(),
        currency: row.plan.currency,
        status: row.subscription.status,
        startedAt: row.subscription.startedAt.toISOString(),
        currentPeriodStart: row.subscription.currentPeriodStart.toISOString(),
        currentPeriodEnd: row.subscription.currentPeriodEnd.toISOString(),
        cancelAtPeriodEnd: row.subscription.cancelAtPeriodEnd,
        cancelledAt: isoText(row.subscription.cancelledAt),
        createdAt: row.subscription.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  private async loadSubscriber(id: string) {
    const db = this.database.db;
    const rows = await db
      .select({ subscription: subscriptions, plan: subscriptionPlans, userEmail: users.email, userName: users.fullName })
      .from(subscriptions)
      .innerJoin(subscriptionPlans, eq(subscriptions.planId, subscriptionPlans.id))
      .innerJoin(users, eq(subscriptions.userId, users.id))
      .where(eq(subscriptions.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Subscription not found', 404);
    return row;
  }

  async subscriberAction(actor: RequestActor, id: string, input: SubscriberAction) {
    const loaded = await this.loadSubscriber(id);
    const existing = loaded.subscription;
    if (input.action === 'cancel') {
      if (!['trialing', 'active', 'past_due'].includes(existing.status)) {
        throw new KernelError('CONFLICT', `Subscription is already ${existing.status}`, 409);
      }
      const now = new Date();
      let outboxId = '';
      const updated = await this.database.db.transaction(async (tx) => {
        const rows = await tx
          .update(subscriptions)
          .set({ status: 'cancelled', cancelAtPeriodEnd: true, cancelledAt: now, updatedAt: now })
          .where(eq(subscriptions.id, id))
          .returning();
        await tx.insert(subscriptionEvents).values({
          id: uuidv7(),
          subscriptionId: id,
          type: 'cancelled',
          data: { reason: input.reason, actorId: actor.adminId },
          actorId: actor.adminId,
        });
        outboxId = await this.events.queueNotification(tx, {
          eventType: 'operations.subscription.cancelled',
          aggregateType: 'subscription',
          aggregateId: id,
          userId: existing.userId,
          title: 'Subscription cancelled',
          body: `Your ${loaded.plan.name} subscription was cancelled by support.`,
          templateKey: 'subscription_cancelled',
        });
        return rows[0];
      });
      await this.events.wake(outboxId);
      if (!updated) throw new KernelError('UNKNOWN', 'Could not cancel subscription', 500);
      return {
        before: { status: existing.status, currentPeriodEnd: existing.currentPeriodEnd.toISOString(), note: input.reason },
        subscription: { id: updated.id, status: updated.status, cancelledAt: isoText(updated.cancelledAt) },
      };
    }
    if (!['trialing', 'active', 'past_due'].includes(existing.status)) {
      throw new KernelError('CONFLICT', `Cannot extend a ${existing.status} subscription`, 409);
    }
    const days = input.days;
    if (!days) throw new KernelError('VALIDATION_ERROR', 'Enter the number of days to extend', 400);
    const base = existing.currentPeriodEnd.getTime() > Date.now() ? existing.currentPeriodEnd : new Date();
    const nextEnd = new Date(base.getTime() + days * 86_400_000);
    const updated = await this.database.db.transaction(async (tx) => {
      const rows = await tx
        .update(subscriptions)
        .set({ currentPeriodEnd: nextEnd, status: existing.status === 'trialing' ? 'trialing' : 'active', updatedAt: new Date() })
        .where(eq(subscriptions.id, id))
        .returning();
      await tx.insert(subscriptionEvents).values({
        id: uuidv7(),
        subscriptionId: id,
        type: 'extended',
        data: { days, previousEnd: existing.currentPeriodEnd.toISOString(), reason: input.reason, actorId: actor.adminId },
        actorId: actor.adminId,
      });
      return rows[0];
    });
    if (!updated) throw new KernelError('UNKNOWN', 'Could not extend subscription', 500);
    return {
      before: { status: existing.status, currentPeriodEnd: existing.currentPeriodEnd.toISOString(), note: input.reason },
      subscription: { id: updated.id, status: updated.status, currentPeriodEnd: updated.currentPeriodEnd.toISOString() },
    };
  }

  async refundSubscriber(actor: RequestActor, id: string, input: SubscriberRefund) {
    const loaded = await this.loadSubscriber(id);
    const existing = loaded.subscription;
    if (existing.status === 'trialing') {
      throw new KernelError('CONFLICT', 'A trial subscription has no paid amount to refund', 409);
    }
    const amountMinor = input.amountMinor ? BigInt(input.amountMinor) : loaded.plan.priceMinor;
    if (amountMinor <= 0n) throw new KernelError('VALIDATION_ERROR', 'Refund amount must be greater than zero', 400);
    if (amountMinor > loaded.plan.priceMinor) {
      throw new KernelError('VALIDATION_ERROR', 'Refund amount cannot exceed the plan price', 400);
    }
    const currency = loaded.plan.currency.toUpperCase();
    const refund =
      currency === 'VCOIN'
        ? await this.ledger.refundCoins({
            userId: existing.userId,
            amountMinor,
            reference: `SUB-REFUND-${id.slice(0, 8).toUpperCase()}`,
            idempotencyKey: `subscription-refund:${id}`,
            reason: `Subscription refund: ${input.reason}`,
            metadata: { subscriptionId: id, actorId: actor.adminId },
          })
        : await this.ledger.refundCash({
            userId: existing.userId,
            amountMinor,
            currency,
            reference: `SUB-REFUND-${id.slice(0, 8).toUpperCase()}`,
            idempotencyKey: `subscription-refund:${id}`,
            reason: `Subscription refund: ${input.reason}`,
            metadata: { subscriptionId: id, actorId: actor.adminId },
          });
    if (!refund.replayed) {
      let outboxId = '';
      await this.database.db.transaction(async (tx) => {
        await tx
          .update(subscriptions)
          .set({ status: 'cancelled', cancelAtPeriodEnd: true, cancelledAt: new Date(), updatedAt: new Date() })
          .where(eq(subscriptions.id, id));
        await tx.insert(subscriptionEvents).values({
          id: uuidv7(),
          subscriptionId: id,
          type: 'refunded',
          data: { amountMinor: amountMinor.toString(), currency, reason: input.reason, actorId: actor.adminId },
          actorId: actor.adminId,
        });
        outboxId = await this.events.queueNotification(tx, {
          eventType: 'operations.subscription.refunded',
          aggregateType: 'subscription',
          aggregateId: id,
          userId: existing.userId,
          title: 'Subscription refund processed',
          body: 'Your subscription refund was processed and returned to your wallet.',
          templateKey: 'subscription_refunded',
        });
      });
      await this.events.wake(outboxId);
    }
    return {
      before: { status: existing.status, amountMinor: loaded.plan.priceMinor.toString(), note: input.reason },
      refund: {
        transactionId: refund.transactionId,
        replayed: refund.replayed,
        amountMinor: amountMinor.toString(),
        currency,
        balanceMinor: refund.balanceMinor,
      },
    };
  }

  async listCoupons(query: CouponsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(coupons.status, query.status));
    if (query.search) filters.push(ilike(coupons.code, `%${escapeLike(query.search)}%`));
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(coupons).where(where),
      db
        .select()
        .from(coupons)
        .where(where)
        .orderBy(desc(coupons.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((coupon) => ({
        id: coupon.id,
        code: coupon.code,
        discountType: coupon.discountType,
        percentOff: coupon.percentOff,
        amountMinor: coupon.amountMinor?.toString() ?? null,
        maxRedemptions: coupon.maxRedemptions,
        redemptions: coupon.redemptions,
        expiresAt: isoText(coupon.expiresAt),
        status: coupon.status,
        createdAt: coupon.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async createCoupon(input: CouponCreate) {
    const db = this.database.db;
    const clash = await db.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, input.code)).limit(1);
    if (clash[0]) throw new KernelError('CONFLICT', 'A coupon with this code already exists', 409);
    const inserted = await db
      .insert(coupons)
      .values({
        id: uuidv7(),
        code: input.code,
        discountType: input.discountType,
        percentOff: input.discountType === 'percent' ? (input.percentOff ?? null) : null,
        amountMinor: input.discountType === 'fixed' ? BigInt(input.amountMinor ?? '0') : null,
        maxRedemptions: input.maxRedemptions ?? null,
        expiresAt: input.expiresAt ?? null,
        status: 'active',
      })
      .returning();
    const coupon = inserted[0];
    if (!coupon) throw new KernelError('UNKNOWN', 'Could not create coupon', 500);
    return { before: { note: input.reason }, coupon: { id: coupon.id, code: coupon.code, status: coupon.status } };
  }

  async updateCoupon(id: string, input: CouponUpdate) {
    const db = this.database.db;
    const rows = await db.select().from(coupons).where(eq(coupons.id, id)).limit(1);
    const existing = rows[0];
    if (!existing) throw new KernelError('NOT_FOUND', 'Coupon not found', 404);
    const changes: Partial<typeof coupons.$inferInsert> = { updatedAt: new Date() };
    if (input.status !== undefined) changes.status = input.status;
    if (input.maxRedemptions !== undefined) changes.maxRedemptions = input.maxRedemptions;
    if (input.expiresAt !== undefined) changes.expiresAt = input.expiresAt;
    const updated = await db.update(coupons).set(changes).where(eq(coupons.id, id)).returning();
    const coupon = updated[0];
    if (!coupon) throw new KernelError('UNKNOWN', 'Could not update coupon', 500);
    return {
      before: { code: existing.code, status: existing.status, maxRedemptions: existing.maxRedemptions, note: input.reason },
      coupon: { id: coupon.id, code: coupon.code, status: coupon.status, maxRedemptions: coupon.maxRedemptions, expiresAt: isoText(coupon.expiresAt) },
    };
  }

  async listBillingEvents(query: BillingEventsQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.type) filters.push(eq(subscriptionEvents.type, query.type));
    if (query.subscriptionId) filters.push(eq(subscriptionEvents.subscriptionId, query.subscriptionId));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(ilike(subscriptionEvents.type, pattern), ilike(users.fullName, pattern), ilike(users.email, pattern));
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(subscriptionEvents)
        .innerJoin(subscriptions, eq(subscriptionEvents.subscriptionId, subscriptions.id))
        .innerJoin(users, eq(subscriptions.userId, users.id))
        .where(where),
      db
        .select({
          event: subscriptionEvents,
          userName: users.fullName,
          userEmail: users.email,
          planName: subscriptionPlans.name,
        })
        .from(subscriptionEvents)
        .innerJoin(subscriptions, eq(subscriptionEvents.subscriptionId, subscriptions.id))
        .innerJoin(users, eq(subscriptions.userId, users.id))
        .innerJoin(subscriptionPlans, eq(subscriptions.planId, subscriptionPlans.id))
        .where(where)
        .orderBy(desc(subscriptionEvents.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.event.id,
        subscriptionId: row.event.subscriptionId,
        type: row.event.type,
        data: row.event.data,
        actorId: row.event.actorId,
        userName: row.userName,
        userEmail: row.userEmail,
        planName: row.planName,
        createdAt: row.event.createdAt.toISOString(),
      })),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  async analytics(days: number) {
    const db = this.database.db;
    const [currentRows, mrrRows, churnRows, planMixRows, eventCountRows, failedRows] = await Promise.all([
      db.execute<{ active_subscribers: number; mrr_minor: string; cancelled_30d: number }>(sql`
        SELECT
          (SELECT count(*) FROM subscriptions WHERE status IN ('active','trialing'))::int AS active_subscribers,
          (SELECT COALESCE(sum(CASE
              WHEN sp.interval = 'yearly' THEN sp.price_minor / 12
              WHEN sp.interval = 'quarterly' THEN sp.price_minor / 3
              ELSE sp.price_minor END), 0)::text
            FROM subscriptions s INNER JOIN subscription_plans sp ON sp.id = s.plan_id
            WHERE s.status IN ('active','trialing')) AS mrr_minor,
          (SELECT count(*) FROM subscriptions WHERE status = 'cancelled' AND cancelled_at >= now() - interval '30 days')::int AS cancelled_30d
      `),
      db.execute<{ period: string; value: string }>(sql`
        SELECT to_char(date_trunc('month', s.started_at), 'YYYY-MM') AS period,
               COALESCE(sum(CASE WHEN sp.interval = 'yearly' THEN sp.price_minor / 12
                 WHEN sp.interval = 'quarterly' THEN sp.price_minor / 3 ELSE sp.price_minor END), 0)::text AS value
          FROM subscriptions s INNER JOIN subscription_plans sp ON sp.id = s.plan_id
         WHERE s.started_at >= now() - (${days} * interval '1 day')
         GROUP BY 1 ORDER BY 1 ASC
      `),
      db.execute<{ period: string; value: number }>(sql`
        SELECT to_char(date_trunc('month', COALESCE(s.cancelled_at, s.updated_at)), 'YYYY-MM') AS period,
               count(*)::int AS value
          FROM subscriptions s
         WHERE s.status = 'cancelled'
           AND COALESCE(s.cancelled_at, s.updated_at) >= now() - (${days} * interval '1 day')
         GROUP BY 1 ORDER BY 1 ASC
      `),
      db.execute<{ plan: string; value: number }>(sql`
        SELECT sp.name AS plan, count(*)::int AS value
          FROM subscriptions s INNER JOIN subscription_plans sp ON sp.id = s.plan_id
         WHERE s.status IN ('active','trialing')
         GROUP BY sp.name ORDER BY value DESC
      `),
      db.execute<{ event_type: string; value: number }>(sql`
        SELECT type AS event_type, count(*)::int AS value
          FROM subscription_events
         WHERE type IN ('upgraded','downgraded')
           AND created_at >= now() - (${days} * interval '1 day')
         GROUP BY type
      `),
      db.execute<{
        id: string;
        created_at: Date | string;
        user_name: string;
        user_email: string | null;
        plan_name: string;
        data: Record<string, unknown> | null;
      }>(sql`
        SELECT e.id, e.created_at, u.full_name AS user_name, u.email AS user_email, sp.name AS plan_name, e.data
          FROM subscription_events e
          INNER JOIN subscriptions s ON s.id = e.subscription_id
          INNER JOIN users u ON u.id = s.user_id
          INNER JOIN subscription_plans sp ON sp.id = s.plan_id
         WHERE e.type IN ('payment_failed','failed_payment')
           AND e.created_at >= now() - (${days} * interval '1 day')
         ORDER BY e.created_at DESC LIMIT 50
      `),
    ]);
    const current = currentRows[0];
    const mrr = current?.mrr_minor ?? '0';
    const active = toNumber(current?.active_subscribers);
    const cancelled = toNumber(current?.cancelled_30d);
    const churn = active + cancelled > 0 ? Number(((cancelled / (active + cancelled)) * 100).toFixed(2)) : 0;
    const eventCount = (type: string) => toNumber(eventCountRows.find((row) => row.event_type === type)?.value);
    const failedPayments = failedRows.map((row) => ({
      id: row.id,
      createdAt: isoText(row.created_at),
      userName: row.user_name,
      userEmail: row.user_email,
      planName: row.plan_name,
      amountMinor: String(row.data?.amountMinor ?? '0'),
      reason: String(row.data?.reason ?? 'Payment failed'),
    }));
    return {
      range: { days },
      kpis: {
        activeSubscribers: active,
        mrrMinor: mrr,
        arpuMinor: active > 0 ? (BigInt(mrr) / BigInt(active)).toString() : '0',
        churnPercent: churn,
        upgrades: eventCount('upgraded'),
        downgrades: eventCount('downgraded'),
        failedPayments: failedPayments.length,
      },
      charts: {
        mrrGrowth: {
          labels: mrrRows.map((row) => row.period),
          series: [{ name: 'MRR (minor)', data: mrrRows.map((row) => Number(row.value)) }],
        },
        churnTrend: {
          labels: churnRows.map((row) => row.period),
          series: [{ name: 'Cancelled subscriptions', data: churnRows.map((row) => toNumber(row.value)) }],
        },
        planMix: {
          labels: planMixRows.map((row) => row.plan),
          series: [{ name: 'Active subscribers', data: planMixRows.map((row) => toNumber(row.value)) }],
        },
        cohortRevenue: {
          labels: mrrRows.map((row) => row.period),
          series: [{ name: 'Cohort MRR (minor)', data: mrrRows.map((row) => Number(row.value)) }],
        },
      },
      tables: {
        failedPayments,
      },
    };
  }
}

