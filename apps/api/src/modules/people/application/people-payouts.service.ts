import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  or,
  sql,
  type SQL,
  creatorPayouts,
  creators,
  users,
} from '@vocalhive/db';
import type { PeoplePayoutListItem, PeoplePayoutsQuery } from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { PeopleEventsService } from './people-events.service.js';
import { escapeLike, toNumber } from './people-query.js';

type PayoutRow = typeof creatorPayouts.$inferSelect;
type CreatorRow = typeof creators.$inferSelect;
type UserRow = typeof users.$inferSelect;

function mapPayout(payout: PayoutRow, creator: CreatorRow, user: UserRow): PeoplePayoutListItem {
  return {
    id: payout.id,
    reference: payout.reference,
    creatorId: creator.id,
    creatorName: user.fullName,
    creatorHandle: user.handle,
    amountMinor: payout.amountMinor.toString(),
    currency: payout.currency,
    destination: payout.destination,
    status: payout.status,
    reason: payout.reason,
    failureReason: payout.failureReason,
    createdAt: payout.createdAt.toISOString(),
    processedAt: payout.processedAt?.toISOString() ?? null,
    paidAt: payout.paidAt?.toISOString() ?? null,
    isSample: payout.isSample,
  };
}

const TRANSITIONS = {
  approve: { from: ['pending', 'held'], to: 'approved' },
  hold: { from: ['pending', 'approved'], to: 'held' },
  mark_paid: { from: ['approved'], to: 'paid' },
  retry: { from: ['failed'], to: 'pending' },
} as const;

type PayoutAction = keyof typeof TRANSITIONS;

@Injectable()
export class PeoplePayoutsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly events: PeopleEventsService,
  ) {}

  async list(query: PeoplePayoutsQuery) {
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(creatorPayouts.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(creatorPayouts.reference, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRows, statsRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(creatorPayouts)
        .innerJoin(creators, eq(creatorPayouts.creatorId, creators.id))
        .innerJoin(users, eq(creators.userId, users.id))
        .where(where),
      this.database.db.execute<{
        pending_count: number;
        pending_value: string;
        approved_count: number;
        paid_count: number;
        failed_count: number;
      }>(sql`
        SELECT
          count(*) FILTER (WHERE status = 'pending')::int AS pending_count,
          COALESCE(SUM(amount_minor) FILTER (WHERE status = 'pending'), 0)::text AS pending_value,
          count(*) FILTER (WHERE status = 'approved')::int AS approved_count,
          count(*) FILTER (WHERE status = 'paid')::int AS paid_count,
          count(*) FILTER (WHERE status = 'failed')::int AS failed_count
        FROM creator_payouts
      `),
      this.database.db
        .select({ payout: creatorPayouts, creator: creators, user: users })
        .from(creatorPayouts)
        .innerJoin(creators, eq(creatorPayouts.creatorId, creators.id))
        .innerJoin(users, eq(creators.userId, users.id))
        .where(where)
        .orderBy(desc(creatorPayouts.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    const stats = statsRows[0];
    return {
      items: rows.map((row) => mapPayout(row.payout, row.creator, row.user)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        stats: {
          pendingCount: toNumber(stats?.pending_count),
          pendingValueMinor: String(stats?.pending_value ?? '0'),
          approvedCount: toNumber(stats?.approved_count),
          paidCount: toNumber(stats?.paid_count),
          failedCount: toNumber(stats?.failed_count),
        },
      },
    };
  }

  async approve(actor: RequestActor, payoutId: string, reason: string) {
    return this.transition(actor, payoutId, 'approve', reason);
  }

  async hold(actor: RequestActor, payoutId: string, reason: string) {
    return this.transition(actor, payoutId, 'hold', reason);
  }

  async markPaid(actor: RequestActor, payoutId: string, reason: string) {
    return this.transition(actor, payoutId, 'mark_paid', reason);
  }

  async retry(actor: RequestActor, payoutId: string, reason: string) {
    return this.transition(actor, payoutId, 'retry', reason);
  }

  private async transition(actor: RequestActor, payoutId: string, action: PayoutAction, reason: string) {
    const row = await this.loadPayout(payoutId);
    const rule = TRANSITIONS[action];
    if (!(rule.from as readonly string[]).includes(row.payout.status)) {
      throw new KernelError(
        'PAYOUT_INVALID_TRANSITION',
        `Cannot ${action.replace('_', ' ')} a payout with status ${row.payout.status}`,
        409,
        { from: row.payout.status, action },
      );
    }
    const now = new Date();
    const set =
      action === 'mark_paid'
        ? { status: rule.to, reason, paidAt: now, processedAt: now, processedBy: actor.adminId, failureReason: null, updatedAt: now }
        : action === 'retry'
          ? { status: rule.to, reason, failureReason: null, paidAt: null, processedAt: null, processedBy: null, updatedAt: now }
          : { status: rule.to, reason, processedAt: now, processedBy: actor.adminId, updatedAt: now };

    const labels: Record<PayoutAction, { title: string; body: string }> = {
      approve: { title: 'Your creator payout was approved', body: `Payout ${row.payout.reference} was approved and is being prepared.` },
      hold: { title: 'Your creator payout is on hold', body: `Payout ${row.payout.reference} is on hold. Reason: ${reason}` },
      mark_paid: { title: 'Your creator payout was paid', body: `Payout ${row.payout.reference} was marked as paid.` },
      retry: { title: 'Your creator payout is being retried', body: `Payout ${row.payout.reference} was queued for a new attempt.` },
    };
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx.update(creatorPayouts).set(set).where(eq(creatorPayouts.id, payoutId));
      outboxId = await this.events.queueNotification(tx, {
        eventType: `people.creator_payout.${action}`,
        aggregateType: 'creator_payout',
        aggregateId: payoutId,
        userId: row.user.id,
        templateKey: `creator_payout_${action}`,
        title: labels[action].title,
        body: labels[action].body,
      });
    });
    await this.events.wake(outboxId);
    const updated = await this.loadPayout(payoutId);
    return {
      before: {
        status: row.payout.status,
        reason: row.payout.reason,
        paidAt: row.payout.paidAt?.toISOString() ?? null,
        failureReason: row.payout.failureReason,
      },
      payout: mapPayout(updated.payout, updated.creator, updated.user),
    };
  }

  private async loadPayout(payoutId: string): Promise<{ payout: PayoutRow; creator: CreatorRow; user: UserRow }> {
    const rows = await this.database.db
      .select({ payout: creatorPayouts, creator: creators, user: users })
      .from(creatorPayouts)
      .innerJoin(creators, eq(creatorPayouts.creatorId, creators.id))
      .innerJoin(users, eq(creators.userId, users.id))
      .where(eq(creatorPayouts.id, payoutId))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('PAYOUT_NOT_FOUND', 'Creator payout not found', 404);
    return row;
  }
}
