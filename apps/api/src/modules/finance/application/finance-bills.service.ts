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
  billPayments,
  users,
  wallets,
} from '@vocalhive/db';
import type {
  FinanceBillPaymentListItem,
  FinanceBillPaymentsQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceEventsService } from './finance-events.service.js';
import { FinanceLedgerService, clearingAccount } from './finance-ledger.service.js';
import { escapeLike, percentage, toNumber } from './finance-query.js';

type BillRow = typeof billPayments.$inferSelect;
type WalletRow = typeof wallets.$inferSelect;
type UserRow = typeof users.$inferSelect;

function mapBill(bill: BillRow, user: UserRow, wallet: WalletRow): FinanceBillPaymentListItem {
  return {
    id: bill.id,
    reference: bill.reference,
    userId: user.id,
    userName: user.fullName,
    userHandle: user.handle,
    walletCode: wallet.walletCode,
    service: bill.service,
    provider: bill.provider,
    product: bill.product,
    recipient: bill.recipient,
    amountMinor: bill.amountMinor.toString(),
    feeMinor: bill.feeMinor.toString(),
    currency: bill.currency,
    status: bill.status,
    providerReference: bill.providerReference,
    providerResponse: bill.providerResponse,
    receipt: bill.receipt,
    refundTransactionId: bill.refundTransactionId,
    createdAt: bill.createdAt.toISOString(),
    updatedAt: bill.updatedAt.toISOString(),
    isSample: bill.isSample,
  };
}

@Injectable()
export class FinanceBillsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: FinanceLedgerService,
    private readonly events: FinanceEventsService,
  ) {}

  async list(query: FinanceBillPaymentsQuery) {
    const conditions: SQL[] = [];
    if (query.service) conditions.push(eq(billPayments.service, query.service));
    if (query.status) conditions.push(eq(billPayments.status, query.status));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(billPayments.reference, pattern),
        ilike(billPayments.provider, pattern),
        ilike(billPayments.product, pattern),
        ilike(billPayments.recipient, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, statsRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(billPayments)
        .innerJoin(users, eq(billPayments.userId, users.id))
        .where(where),
      this.database.db.execute<{
        value_30d: string;
        count_30d: number;
        successful_30d: number;
        total_30d: number;
        pending_count: number;
        failed_count: number;
        total_count: number;
      }>(sql`
        SELECT
          COALESCE(SUM(amount_minor) FILTER (WHERE created_at >= now() - interval '30 days'), 0)::text AS value_30d,
          count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS count_30d,
          count(*) FILTER (WHERE status = 'successful' AND created_at >= now() - interval '30 days')::int AS successful_30d,
          count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS total_30d,
          count(*) FILTER (WHERE status IN ('pending', 'processing'))::int AS pending_count,
          count(*) FILTER (WHERE status = 'failed')::int AS failed_count,
          count(*)::int AS total_count
        FROM bill_payments
      `),
      this.database.db
        .select({ bill: billPayments, user: users, wallet: wallets })
        .from(billPayments)
        .innerJoin(users, eq(billPayments.userId, users.id))
        .innerJoin(wallets, eq(billPayments.walletId, wallets.id))
        .where(where)
        .orderBy(desc(billPayments.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    const stats = statsRows[0];
    const total30 = toNumber(stats?.total_30d);
    const successRate = percentage(toNumber(stats?.successful_30d), total30);
    return {
      items: rows.map((row) => mapBill(row.bill, row.user, row.wallet)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        stats: {
          value30dMinor: stats?.value_30d ?? '0',
          count30d: toNumber(stats?.count_30d),
          successRate,
          pendingCount: toNumber(stats?.pending_count),
          failedCount: toNumber(stats?.failed_count),
          totalCount: toNumber(stats?.total_count),
        },
      },
    };
  }

  async catalogue() {
    const [providerRows, productRows] = await Promise.all([
      this.database.db.execute<{ provider: string; bill_count: number; success_count: number }>(sql`
        SELECT provider, count(*)::int AS bill_count,
               count(*) FILTER (WHERE status = 'successful')::int AS success_count
          FROM bill_payments GROUP BY provider ORDER BY bill_count DESC
      `),
      this.database.db.execute<{
        service: string;
        provider: string;
        product: string;
        bill_count: number;
        sample_amount: string;
        currency: string;
      }>(sql`
        SELECT service, provider, product, count(*)::int AS bill_count,
               COALESCE(AVG(amount_minor), 0)::text AS sample_amount, min(currency) AS currency
          FROM bill_payments GROUP BY service, provider, product ORDER BY service, product
      `),
    ]);
    return {
      providers: providerRows.map((row) => ({
        provider: row.provider,
        billCount: toNumber(row.bill_count),
        successRate: percentage(toNumber(row.success_count), toNumber(row.bill_count)),
      })),
      products: productRows.map((row) => ({
        service: row.service,
        provider: row.provider,
        product: row.product,
        billCount: toNumber(row.bill_count),
        sampleAmountMinor: row.sample_amount,
        currency: row.currency,
      })),
    };
  }

  async detail(id: string): Promise<FinanceBillPaymentListItem> {
    const rows = await this.database.db
      .select({ bill: billPayments, user: users, wallet: wallets })
      .from(billPayments)
      .innerJoin(users, eq(billPayments.userId, users.id))
      .innerJoin(wallets, eq(billPayments.walletId, wallets.id))
      .where(eq(billPayments.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('BILL_PAYMENT_NOT_FOUND', 'Bill payment not found', 404);
    return mapBill(row.bill, row.user, row.wallet);
  }

  async retry(actor: RequestActor, id: string, reason: string) {
    const bill = await this.loadBill(id);
    if (!['pending', 'processing', 'failed'].includes(bill.status)) {
      throw new KernelError(
        'BILL_INVALID_TRANSITION',
        `Cannot retry the provider query for a bill with status ${bill.status}`,
        409,
        { from: bill.status, action: 'retry' },
      );
    }
    const now = new Date();
    const previous = bill.providerResponse ?? {};
    const retryCount = toNumber(previous.retryCount) + 1;
    const nextStatus = bill.status === 'pending' ? 'processing' : bill.status;
    await this.database.db
      .update(billPayments)
      .set({
        status: nextStatus,
        providerResponse: {
          ...previous,
          retryCount,
          lastQueriedAt: now.toISOString(),
          lastQueryReason: reason,
          queriedBy: actor.adminId,
        },
        updatedAt: now,
      })
      .where(eq(billPayments.id, id));
    return {
      before: { status: bill.status },
      bill: await this.detail(id),
    };
  }

  async resolve(actor: RequestActor, id: string, reason: string) {
    const bill = await this.loadBill(id);
    if (!['pending', 'processing'].includes(bill.status)) {
      throw new KernelError(
        'BILL_INVALID_TRANSITION',
        bill.status === 'failed'
          ? 'A failed bill must be refunded. It cannot be marked resolved.'
          : `Cannot resolve a bill with status ${bill.status}`,
        409,
        { from: bill.status, action: 'resolve' },
      );
    }
    const now = new Date();
    const receipt = bill.receipt ?? {
      token: `RES-${bill.reference}`,
      receiptNumber: `RCPT-${bill.reference}`,
      issuedAt: now.toISOString(),
      resolvedByAdmin: actor.adminId,
    };
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(billPayments)
        .set({
          status: 'successful',
          receipt,
          providerResponse: {
            ...(bill.providerResponse ?? {}),
            resolvedReason: reason,
            resolvedByAdmin: actor.adminId,
            resolvedAt: now.toISOString(),
          },
          updatedAt: now,
        })
        .where(eq(billPayments.id, id));
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'finance.bill_payment.resolved',
        aggregateType: 'bill_payment',
        aggregateId: id,
        userId: bill.userId,
        templateKey: 'bill_resolved',
        title: 'Your bill payment was completed',
        body: `Bill payment ${bill.reference} was marked as resolved.`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: bill.status },
      bill: await this.detail(id),
    };
  }

  async refund(actor: RequestActor, id: string, reason: string) {
    const bill = await this.loadBill(id);
    if (bill.status !== 'failed') {
      throw new KernelError(
        'BILL_INVALID_TRANSITION',
        `Only a failed bill can be refunded. Current status: ${bill.status}`,
        409,
        { from: bill.status, action: 'refund' },
      );
    }
    const walletRows = await this.database.db.select().from(wallets).where(eq(wallets.id, bill.walletId)).limit(1);
    const wallet = walletRows[0];
    if (!wallet) throw new KernelError('WALLET_NOT_FOUND', 'Wallet not found', 404);
    const total = bill.amountMinor + bill.feeMinor;
    const now = new Date();
    let transactionId = '';
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      const result = await this.ledger.postJournal(tx, {
        currency: bill.currency,
        reference: `BREF-${bill.reference}`,
        memo: `Refund for ${bill.reference}: ${reason}`,
        allowFrozen: true,
        entries: [
          { walletId: wallet.id, amountMinor: total, memo: `Refund for ${bill.reference}` },
          { account: clearingAccount(bill.currency), amountMinor: -total, memo: `Refund for ${bill.reference}` },
        ],
        walletTransaction: {
          walletId: wallet.id,
          type: 'refund',
          amountMinor: total,
          reference: `BREF-${bill.reference}`,
          idempotencyKey: `bill-refund:${bill.id}`,
          description: `Wallet reversal for failed bill ${bill.reference}: ${reason}`,
          metadata: { billPaymentId: bill.id, reason, actorId: actor.adminId },
        },
      });
      transactionId = result.transaction?.id ?? '';
      await tx
        .update(billPayments)
        .set({
          status: 'refunded',
          refundTransactionId: transactionId || null,
          providerResponse: {
            ...(bill.providerResponse ?? {}),
            refundReason: reason,
            refundedBy: actor.adminId,
            refundedAt: now.toISOString(),
          },
          updatedAt: now,
        })
        .where(eq(billPayments.id, id));
      outboxId = await this.events.queueNotification(tx, {
        eventType: 'finance.bill_payment.refunded',
        aggregateType: 'bill_payment',
        aggregateId: id,
        userId: bill.userId,
        templateKey: 'bill_refunded',
        title: 'Your bill payment was refunded',
        body: `Bill payment ${bill.reference} failed and the amount was returned to your wallet. Reason: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    return {
      before: { status: bill.status, walletBalanceMinor: wallet.balanceMinor.toString() },
      bill: await this.detail(id),
      refundTransactionId: transactionId,
    };
  }

  private async loadBill(id: string): Promise<BillRow> {
    const rows = await this.database.db.select().from(billPayments).where(eq(billPayments.id, id)).limit(1);
    const bill = rows[0];
    if (!bill) throw new KernelError('BILL_PAYMENT_NOT_FOUND', 'Bill payment not found', 404);
    return bill;
  }
}
