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
  users,
  wallets,
  withdrawalEvents,
  withdrawals,
} from '@vocalhive/db';
import type { FinanceWithdrawalListItem, FinanceWithdrawalsQuery } from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceEventsService } from './finance-events.service.js';
import { FinanceLedgerService, clearingAccount } from './finance-ledger.service.js';
import { escapeLike, isUuid, percentage, toNumber } from './finance-query.js';

type WithdrawalRow = typeof withdrawals.$inferSelect;
type UserRow = typeof users.$inferSelect;
type WalletRow = typeof wallets.$inferSelect;

function mapWithdrawal(withdrawal: WithdrawalRow, user: UserRow, wallet: WalletRow): FinanceWithdrawalListItem {
  return {
    id: withdrawal.id,
    reference: withdrawal.reference,
    userId: user.id,
    userName: user.fullName,
    userHandle: user.handle,
    walletId: wallet.id,
    walletCode: wallet.walletCode,
    amountMinor: withdrawal.amountMinor.toString(),
    feeMinor: withdrawal.feeMinor.toString(),
    currency: withdrawal.currency,
    destination: withdrawal.destination,
    kycTier: withdrawal.kycTier,
    pinVerified: withdrawal.pinVerified,
    status: withdrawal.status,
    reason: withdrawal.reason,
    failureReason: withdrawal.failureReason,
    requestedAt: withdrawal.requestedAt.toISOString(),
    processedAt: withdrawal.processedAt?.toISOString() ?? null,
    paidAt: withdrawal.paidAt?.toISOString() ?? null,
    isSample: withdrawal.isSample,
  };
}

const TRANSITIONS = {
  approve: { from: ['pending_review'], to: 'approved' },
  reject: { from: ['pending_review', 'approved'], to: 'rejected' },
  process: { from: ['approved'], to: 'processing' },
  pay: { from: ['processing', 'retrying'], to: 'paid' },
  fail: { from: ['processing'], to: 'failed' },
  retry: { from: ['failed'], to: 'retrying' },
} as const;

type WithdrawalAction = keyof typeof TRANSITIONS;

@Injectable()
export class FinanceWithdrawalsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: FinanceLedgerService,
    private readonly events: FinanceEventsService,
  ) {}

  async list(query: FinanceWithdrawalsQuery) {
    const conditions: SQL[] = [];
    if (query.status) conditions.push(eq(withdrawals.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(withdrawals.reference, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
        ilike(wallets.walletCode, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, statsRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(withdrawals)
        .innerJoin(users, eq(withdrawals.userId, users.id))
        .where(where),
      this.database.db.execute<{
        pending_count: number;
        pending_value: string;
        paid_30d: string;
        paid_30d_count: number;
        failed_count: number;
        total_count: number;
      }>(sql`
        SELECT
          count(*) FILTER (WHERE status = 'pending_review')::int AS pending_count,
          COALESCE(SUM(amount_minor) FILTER (WHERE status = 'pending_review'), 0)::text AS pending_value,
          COALESCE(SUM(amount_minor) FILTER (WHERE status = 'paid' AND created_at >= now() - interval '30 days'), 0)::text AS paid_30d,
          count(*) FILTER (WHERE status = 'paid' AND created_at >= now() - interval '30 days')::int AS paid_30d_count,
          count(*) FILTER (WHERE status = 'failed')::int AS failed_count,
          count(*)::int AS total_count
        FROM withdrawals
      `),
      this.database.db
        .select({ withdrawal: withdrawals, user: users, wallet: wallets })
        .from(withdrawals)
        .innerJoin(users, eq(withdrawals.userId, users.id))
        .innerJoin(wallets, eq(withdrawals.walletId, wallets.id))
        .where(where)
        .orderBy(desc(withdrawals.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    const stats = statsRows[0];
    const totalCount = toNumber(stats?.total_count);
    const failureRate = percentage(toNumber(stats?.failed_count), totalCount);
    return {
      items: rows.map((row) => mapWithdrawal(row.withdrawal, row.user, row.wallet)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        stats: {
          pendingCount: toNumber(stats?.pending_count),
          pendingValueMinor: stats?.pending_value ?? '0',
          paid30dMinor: stats?.paid_30d ?? '0',
          paid30dCount: toNumber(stats?.paid_30d_count),
          failureRate,
          totalCount,
        },
      },
    };
  }

  async detail(ref: string) {
    const loaded = await this.loadWithdrawal(ref);
    const eventRows = await this.database.db
      .select()
      .from(withdrawalEvents)
      .where(eq(withdrawalEvents.withdrawalId, loaded.withdrawal.id))
      .orderBy(withdrawalEvents.createdAt);
    return {
      ...mapWithdrawal(loaded.withdrawal, loaded.user, loaded.wallet),
      events: eventRows.map((row) => ({
        id: row.id,
        fromStatus: row.fromStatus,
        toStatus: row.toStatus,
        note: row.note,
        actorId: row.actorId,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  approve(actor: RequestActor, ref: string, reason: string) {
    return this.transition(actor, ref, 'approve', reason);
  }

  reject(actor: RequestActor, ref: string, reason: string) {
    return this.transition(actor, ref, 'reject', reason);
  }

  process(actor: RequestActor, ref: string, reason: string) {
    return this.transition(actor, ref, 'process', reason);
  }

  pay(actor: RequestActor, ref: string, reason: string) {
    return this.transition(actor, ref, 'pay', reason);
  }

  fail(actor: RequestActor, ref: string, reason: string) {
    return this.transition(actor, ref, 'fail', reason);
  }

  retry(actor: RequestActor, ref: string, reason: string) {
    return this.transition(actor, ref, 'retry', reason);
  }

  private async transition(actor: RequestActor, ref: string, action: WithdrawalAction, reason: string) {
    const loaded = await this.loadWithdrawal(ref);
    const withdrawal = loaded.withdrawal;
    const rule = TRANSITIONS[action];
    if (!(rule.from as readonly string[]).includes(withdrawal.status)) {
      throw new KernelError(
        'WITHDRAWAL_INVALID_TRANSITION',
        `Cannot ${action} a withdrawal with status ${withdrawal.status}`,
        409,
        { from: withdrawal.status, action },
      );
    }
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      const set: Partial<typeof withdrawals.$inferInsert> = { status: rule.to, updatedAt: now };
      if (action === 'approve') {
        set.approvedBy = actor.adminId;
      } else if (action === 'reject') {
        set.failureReason = reason;
        set.processedBy = actor.adminId;
        set.processedAt = now;
      } else if (action === 'process' || action === 'retry') {
        set.failureReason = null;
        set.processedBy = actor.adminId;
        set.processedAt = now;
        const total = withdrawal.amountMinor + withdrawal.feeMinor;
        await this.ledger.postJournal(tx, {
          currency: withdrawal.currency,
          reference: `WDT-${withdrawal.reference}`,
          memo: `Withdrawal ${withdrawal.reference}: ${reason}`,
          entries: [
            { walletId: loaded.wallet.id, amountMinor: -total, memo: `Withdrawal ${withdrawal.reference}` },
            { account: clearingAccount(withdrawal.currency), amountMinor: total, memo: `Withdrawal ${withdrawal.reference}` },
          ],
          walletTransaction: {
            walletId: loaded.wallet.id,
            type: 'withdrawal',
            amountMinor: total,
            reference: `WDT-${withdrawal.reference}`,
            idempotencyKey: `withdrawal:${withdrawal.id}:debit`,
            description: `Withdrawal ${withdrawal.reference} (fee ${withdrawal.feeMinor.toString()} minor units)`,
            metadata: { withdrawalId: withdrawal.id, feeMinor: withdrawal.feeMinor.toString(), reason, actorId: actor.adminId },
          },
        });
      } else if (action === 'pay') {
        set.paidAt = now;
        set.processedBy = actor.adminId;
        set.processedAt = now;
        set.failureReason = null;
      } else if (action === 'fail') {
        set.failureReason = reason;
        set.processedBy = actor.adminId;
      }
      await tx.update(withdrawals).set(set).where(eq(withdrawals.id, withdrawal.id));
      await tx.insert(withdrawalEvents).values({
        withdrawalId: withdrawal.id,
        fromStatus: withdrawal.status,
        toStatus: rule.to,
        note: reason,
        actorId: actor.adminId,
      });

      const labels: Record<WithdrawalAction, { title: string; body: string; template: string }> = {
        approve: {
          title: 'Your withdrawal was approved',
          body: `Withdrawal ${withdrawal.reference} was approved and will be processed.`,
          template: 'withdrawal_approved',
        },
        reject: {
          title: 'Your withdrawal was rejected',
          body: `Withdrawal ${withdrawal.reference} was rejected. Reason: ${reason}`,
          template: 'withdrawal_rejected',
        },
        process: {
          title: 'Your withdrawal is processing',
          body: `Withdrawal ${withdrawal.reference} is being processed.`,
          template: 'withdrawal_processing',
        },
        pay: {
          title: 'Your withdrawal was paid',
          body: `Withdrawal ${withdrawal.reference} was sent to your bank account.`,
          template: 'withdrawal_paid',
        },
        fail: {
          title: 'Your withdrawal failed',
          body: `Withdrawal ${withdrawal.reference} failed. Reason: ${reason}`,
          template: 'withdrawal_failed',
        },
        retry: {
          title: 'Your withdrawal is being retried',
          body: `Withdrawal ${withdrawal.reference} is queued for another payout attempt.`,
          template: 'withdrawal_retrying',
        },
      };
      outboxId = await this.events.queueNotification(tx, {
        eventType: `finance.withdrawal.${action}`,
        aggregateType: 'withdrawal',
        aggregateId: withdrawal.id,
        userId: loaded.user.id,
        templateKey: labels[action].template,
        title: labels[action].title,
        body: labels[action].body,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: {
        status: withdrawal.status,
        failureReason: withdrawal.failureReason,
        paidAt: withdrawal.paidAt?.toISOString() ?? null,
      },
      withdrawal: await this.detail(withdrawal.id),
    };
  }

  private async loadWithdrawal(ref: string): Promise<{ withdrawal: WithdrawalRow; user: UserRow; wallet: WalletRow }> {
    const byIdOrRef = isUuid(ref) ? eq(withdrawals.id, ref) : eq(withdrawals.reference, ref);
    const rows = await this.database.db
      .select({ withdrawal: withdrawals, user: users, wallet: wallets })
      .from(withdrawals)
      .innerJoin(users, eq(withdrawals.userId, users.id))
      .innerJoin(wallets, eq(withdrawals.walletId, wallets.id))
      .where(byIdOrRef)
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('WITHDRAWAL_NOT_FOUND', 'Withdrawal not found', 404);
    return row;
  }
}
