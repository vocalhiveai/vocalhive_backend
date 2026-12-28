import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  disputeMessages,
  disputes,
  eq,
  ilike,
  or,
  sql,
  users,
  uuidv7,
  type SQL,
} from '@vocalhive/db';
import type { DisputeAction, DisputeDecision, DisputeMessageInput, DisputesQuery } from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceLedgerService } from '../../finance/application/finance-ledger.service.js';
import { OperationsEventsService } from './operations-events.service.js';
import { escapeLike, isoText, pageMeta, toNumber } from './operations-query.js';

type DisputeRow = typeof disputes.$inferSelect;

function mapDispute(dispute: DisputeRow, userName: string, userEmail: string | null, userHandle: string) {
  const ageHours = Math.max(0, Math.floor((Date.now() - dispute.createdAt.getTime()) / 3_600_000));
  return {
    id: dispute.id,
    reference: dispute.reference,
    userId: dispute.userId,
    userName,
    userEmail,
    userHandle,
    type: dispute.type,
    linkedType: dispute.linkedType,
    linkedId: dispute.linkedId,
    amountMinor: dispute.amountMinor?.toString() ?? null,
    currency: dispute.currency,
    status: dispute.status,
    reason: dispute.reason,
    resolution: dispute.resolution,
    resolvedBy: dispute.resolvedBy,
    resolvedAt: isoText(dispute.resolvedAt),
    ageHours,
    createdAt: dispute.createdAt.toISOString(),
    updatedAt: dispute.updatedAt.toISOString(),
  };
}

const STATUS_ACTIONS: Record<DisputeAction['action'], { from: string[]; to: string }> = {
  start_review: { from: ['open'], to: 'under_review' },
  escalate: { from: ['open', 'under_review'], to: 'escalated' },
};

/** Dispute queue, thread, linked evidence and decisions with finance reversals (build.md Phase 13). */
@Injectable()
export class OperationsDisputesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: FinanceLedgerService,
    private readonly events: OperationsEventsService,
  ) {}

  async overview() {
    const rows = await this.database.db.execute<{
      open: number;
      under_review: number;
      escalated: number;
      resolved: number;
      total: number;
      open_amount_minor: string;
    }>(sql`
      SELECT
        count(*) FILTER (WHERE status = 'open')::int AS open,
        count(*) FILTER (WHERE status = 'under_review')::int AS under_review,
        count(*) FILTER (WHERE status = 'escalated')::int AS escalated,
        count(*) FILTER (WHERE status = 'resolved')::int AS resolved,
        count(*)::int AS total,
        COALESCE(sum(amount_minor) FILTER (WHERE status <> 'resolved'), 0)::text AS open_amount_minor
      FROM disputes
    `);
    const kpi = rows[0];
    return {
      kpis: {
        open: toNumber(kpi?.open),
        underReview: toNumber(kpi?.under_review),
        escalated: toNumber(kpi?.escalated),
        resolved: toNumber(kpi?.resolved),
        total: toNumber(kpi?.total),
        openAmountMinor: kpi?.open_amount_minor ?? '0',
      },
    };
  }

  async list(query: DisputesQuery) {
    const db = this.database.db;
    const filters: SQL[] = [];
    if (query.status) filters.push(eq(disputes.status, query.status));
    if (query.type) filters.push(eq(disputes.type, query.type));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(disputes.reference, pattern),
        ilike(disputes.reason, pattern),
        ilike(disputes.type, pattern),
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
        ilike(users.handle, pattern),
      );
      if (match) filters.push(match);
    }
    const where = filters.length ? and(...filters) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(disputes).innerJoin(users, eq(disputes.userId, users.id)).where(where),
      db
        .select({
          dispute: disputes,
          userName: users.fullName,
          userEmail: users.email,
          userHandle: users.handle,
        })
        .from(disputes)
        .innerJoin(users, eq(disputes.userId, users.id))
        .where(where)
        .orderBy(desc(disputes.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => mapDispute(row.dispute, row.userName, row.userEmail, row.userHandle)),
      meta: pageMeta(toNumber(totalRows[0]?.value), query.page, query.pageSize),
    };
  }

  private async loadDispute(id: string) {
    const rows = await this.database.db
      .select({
        dispute: disputes,
        userName: users.fullName,
        userEmail: users.email,
        userHandle: users.handle,
      })
      .from(disputes)
      .innerJoin(users, eq(disputes.userId, users.id))
      .where(eq(disputes.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('NOT_FOUND', 'Dispute not found', 404);
    return row;
  }

  private async linkedRecord(dispute: DisputeRow) {
    const { linkedType: type, linkedId: id } = dispute;
    if (!type || !id) return null;
    if (type === 'booking') {
      const rows = await this.database.db.execute<{ reference: string; status: string; amount_minor: string; currency: string; event_date: string | null }>(sql`
        SELECT reference, status, amount_minor::text AS amount_minor, currency, event_date::text AS event_date FROM bookings WHERE id::text = ${id} OR reference = ${id} LIMIT 1
      `);
      const row = rows[0];
      return row
        ? { type, id, label: row.reference, status: row.status, amountMinor: row.amount_minor, currency: row.currency, meta: { eventDate: row.event_date } }
        : null;
    }
    if (type === 'withdrawal') {
      const rows = await this.database.db.execute<{ reference: string; status: string; amount_minor: string; currency: string }>(sql`
        SELECT reference, status, amount_minor::text AS amount_minor, currency FROM withdrawals WHERE id::text = ${id} OR reference = ${id} LIMIT 1
      `);
      const row = rows[0];
      return row ? { type, id, label: row.reference, status: row.status, amountMinor: row.amount_minor, currency: row.currency } : null;
    }
    if (type === 'bill_payment') {
      const rows = await this.database.db.execute<{ reference: string; status: string; amount_minor: string; currency: string }>(sql`
        SELECT reference, status, amount_minor::text AS amount_minor, currency FROM bill_payments WHERE id::text = ${id} OR reference = ${id} LIMIT 1
      `);
      const row = rows[0];
      return row ? { type, id, label: row.reference, status: row.status, amountMinor: row.amount_minor, currency: row.currency } : null;
    }
    if (type === 'wallet_transaction') {
      const rows = await this.database.db.execute<{ reference: string | null; status: string; amount_minor: string; currency: string; type: string }>(sql`
        SELECT reference, status, amount_minor::text AS amount_minor, currency, type FROM wallet_transactions WHERE id::text = ${id} LIMIT 1
      `);
      const row = rows[0];
      return row ? { type, id, label: row.reference ?? id.slice(0, 8), status: row.status, amountMinor: row.amount_minor, currency: row.currency, meta: { transactionType: row.type } } : null;
    }
    return null;
  }

  async detail(id: string) {
    const loaded = await this.loadDispute(id);
    const dispute = loaded.dispute;
    const db = this.database.db;
    const messages = await db
      .select()
      .from(disputeMessages)
      .where(eq(disputeMessages.disputeId, id))
      .orderBy(asc(disputeMessages.createdAt));
    const transactions = await db.execute<{
      id: string;
      type: string;
      amount_minor: string;
      currency: string;
      status: string;
      reference: string | null;
      description: string | null;
      created_at: Date | string;
      wallet_code: string;
    }>(sql`
      SELECT wt.id, wt.type, wt.amount_minor::text AS amount_minor, wt.currency, wt.status, wt.reference, wt.description, wt.created_at, w.wallet_code
        FROM wallet_transactions wt
        INNER JOIN wallets w ON w.id = wt.wallet_id
       WHERE w.user_id = ${dispute.userId}
         AND (${dispute.linkedType === 'wallet_transaction' && dispute.linkedId ? sql`wt.id::text = ${dispute.linkedId}` : sql`true`})
       ORDER BY wt.created_at DESC LIMIT 12
    `);
    const evidence = messages.flatMap((message) =>
      (Array.isArray(message.attachments) ? message.attachments : []).map((item, index) => ({
        id: `${message.id}:${index}`,
        messageId: message.id,
        label: typeof item === 'string' ? item : JSON.stringify(item),
        createdAt: message.createdAt.toISOString(),
      })),
    );
    return {
      dispute: mapDispute(dispute, loaded.userName, loaded.userEmail, loaded.userHandle),
      messages: messages.map((message) => ({
        id: message.id,
        authorType: message.authorType,
        authorId: message.authorId,
        body: message.body,
        attachments: Array.isArray(message.attachments) ? message.attachments : [],
        createdAt: message.createdAt.toISOString(),
      })),
      linked: await this.linkedRecord(dispute),
      linkedTransactions: transactions.map((row) => ({
        id: row.id,
        type: row.type,
        amountMinor: row.amount_minor,
        currency: row.currency,
        status: row.status,
        reference: row.reference,
        description: row.description,
        walletCode: row.wallet_code,
        createdAt: isoText(row.created_at),
      })),
      evidence,
    };
  }

  async addMessage(actor: RequestActor, id: string, input: DisputeMessageInput) {
    const loaded = await this.loadDispute(id);
    if (loaded.dispute.status === 'resolved') {
      throw new KernelError('CONFLICT', 'This dispute is already resolved', 409);
    }
    const inserted = await this.database.db
      .insert(disputeMessages)
      .values({
        id: uuidv7(),
        disputeId: id,
        authorType: 'admin',
        authorId: actor.adminId,
        body: input.body,
        attachments: (input.attachments ?? []) as unknown as Record<string, unknown>,
      })
      .returning();
    const message = inserted[0];
    if (!message) throw new KernelError('UNKNOWN', 'Could not add dispute message', 500);
    await this.events.publishSupport('dispute.updated', { disputeId: id, status: loaded.dispute.status });
    return {
      message: {
        id: message.id,
        authorType: message.authorType,
        authorId: message.authorId,
        body: message.body,
        attachments: message.attachments ?? [],
        createdAt: message.createdAt.toISOString(),
      },
    };
  }

  async action(actor: RequestActor, id: string, input: DisputeAction) {
    const loaded = await this.loadDispute(id);
    const existing = loaded.dispute;
    const rule = STATUS_ACTIONS[input.action];
    if (existing.status === 'resolved') throw new KernelError('CONFLICT', 'This dispute is already resolved', 409);
    if (!rule.from.includes(existing.status)) {
      throw new KernelError('CONFLICT', `Cannot move a ${existing.status} dispute with this action`, 409);
    }
    await this.database.db.transaction(async (tx) => {
      await tx.update(disputes).set({ status: rule.to, updatedAt: new Date() }).where(eq(disputes.id, id));
      await tx.insert(disputeMessages).values({
        id: uuidv7(),
        disputeId: id,
        authorType: 'system',
        authorId: actor.adminId,
        body: `Status changed to ${rule.to.replace('_', ' ')}: ${input.reason}`,
      });
    });
    await this.events.publishSupport('dispute.updated', { disputeId: id, status: rule.to });
    const detail = await this.detail(id);
    return { before: { status: existing.status, note: input.reason }, dispute: detail.dispute, messages: detail.messages };
  }

  async decide(actor: RequestActor, id: string, input: DisputeDecision) {
    const loaded = await this.loadDispute(id);
    const existing = loaded.dispute;
    if (existing.status === 'resolved') throw new KernelError('CONFLICT', 'This dispute is already resolved', 409);
    const disputeAmount = existing.amountMinor ?? 0n;
    const amountMinor = input.decision === 'reject' ? 0n : input.amountMinor ? BigInt(input.amountMinor) : disputeAmount;
    if (input.decision !== 'reject') {
      if (amountMinor <= 0n) throw new KernelError('VALIDATION_ERROR', 'This dispute has no amount to refund', 400);
      if (disputeAmount > 0n && amountMinor > disputeAmount) {
        throw new KernelError('VALIDATION_ERROR', 'Refund amount cannot exceed the disputed amount', 400);
      }
      if (input.decision === 'partial_refund' && disputeAmount > 0n && amountMinor >= disputeAmount) {
        throw new KernelError('VALIDATION_ERROR', 'A partial refund must be less than the disputed amount', 400);
      }
    }
    const currency = existing.currency.toUpperCase();
    let refund: { transactionId: string; replayed: boolean; balanceMinor: string } | null = null;
    if (input.decision !== 'reject') {
      const ledgerInput = {
        userId: existing.userId,
        amountMinor,
        reference: `DISPUTE-REFUND-${id.slice(0, 8).toUpperCase()}`,
        idempotencyKey: `dispute-refund:${id}`,
        reason: `Dispute ${existing.reference} refund: ${input.reason}`,
        metadata: { disputeId: id, actorId: actor.adminId },
      };
      refund =
        currency === 'VCOIN'
          ? await this.ledger.refundCoins(ledgerInput)
          : await this.ledger.refundCash({ ...ledgerInput, currency });
    }
    const resolution =
      input.decision === 'reject'
        ? `Rejected: ${input.reason}`
        : `${input.decision === 'partial_refund' ? 'Partial refund' : 'Refund'} of ${amountMinor.toString()} ${currency}: ${input.reason}`;
    const now = new Date();
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(disputes)
        .set({ status: 'resolved', resolution, resolvedBy: actor.adminId, resolvedAt: now, updatedAt: now })
        .where(eq(disputes.id, id));
      await tx.insert(disputeMessages).values({
        id: uuidv7(),
        disputeId: id,
        authorType: 'system',
        authorId: actor.adminId,
        body: `Decision: ${resolution}`,
      });
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'operations.dispute.resolved',
        aggregateType: 'dispute',
        aggregateId: id,
        userId: existing.userId,
        title: `Dispute ${existing.reference} resolved`,
        body: resolution,
        deepLink: `/operations/disputes`,
        templateKey: 'dispute_resolved',
      });
    });
    await this.events.wake(outboxId);
    await this.events.publishSupport('dispute.updated', { disputeId: id, status: 'resolved' });
    const detail = await this.detail(id);
    return {
      before: { status: existing.status, resolution: existing.resolution, note: input.reason },
      dispute: detail.dispute,
      refund: refund
        ? { transactionId: refund.transactionId, replayed: refund.replayed, amountMinor: amountMinor.toString(), currency, balanceMinor: refund.balanceMinor }
        : null,
    };
  }
}
