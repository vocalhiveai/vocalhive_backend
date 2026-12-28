import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
  auditLogs,
  billPayments,
  holds,
  ledgerAccounts,
  ledgerEntries,
  users,
  uuidv7,
  walletTransactions,
  wallets,
  withdrawals,
} from '@vocalhive/db';
import type {
  FinanceWalletAdjust,
  FinanceWalletCreate,
  FinanceWalletDetail,
  FinanceWalletListItem,
  FinanceWalletQuery,
} from '@vocalhive/contracts';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { FinanceEventsService } from './finance-events.service.js';
import { FinanceLedgerService, adjustmentsAccount, walletAccount } from './finance-ledger.service.js';
import { daysAgoKey, escapeLike, isUuid, toNumber } from './finance-query.js';

type WalletRow = typeof wallets.$inferSelect;
type UserRow = typeof users.$inferSelect;

function mapWallet(wallet: WalletRow, user: UserRow): FinanceWalletListItem {
  return {
    id: wallet.id,
    walletCode: wallet.walletCode,
    userId: user.id,
    userName: user.fullName,
    userHandle: user.handle,
    userEmail: user.email,
    kind: wallet.kind as FinanceWalletListItem['kind'],
    currency: wallet.currency,
    balanceMinor: wallet.balanceMinor.toString(),
    status: wallet.status,
    freezeReason: wallet.freezeReason,
    lastActivityAt: wallet.lastActivityAt?.toISOString() ?? null,
    createdAt: wallet.createdAt.toISOString(),
    isSample: wallet.isSample,
  };
}

@Injectable()
export class FinanceWalletsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: FinanceLedgerService,
    private readonly events: FinanceEventsService,
  ) {}

  async overview() {
    const db = this.database.db;
    const sinceDays = daysAgoKey(29);
    const [byKind, flowRows, billRows, feeRows] = await Promise.all([
      db.execute<{
        kind: string;
        total_balance: string;
        active_wallets: number;
        total_wallets: number;
      }>(sql`
        SELECT kind, COALESCE(SUM(balance_minor), 0)::text AS total_balance,
               count(*) FILTER (WHERE status = 'active')::int AS active_wallets,
               count(*)::int AS total_wallets
          FROM wallets GROUP BY kind
      `),
      db.execute<{ kind: string; inflow: string; outflow: string }>(sql`
        SELECT w.kind,
               COALESCE(SUM(CASE WHEN wt.type = 'credit' THEN wt.amount_minor ELSE 0 END), 0)::text AS inflow,
               COALESCE(SUM(CASE WHEN wt.type <> 'credit' THEN wt.amount_minor ELSE 0 END), 0)::text AS outflow
          FROM wallet_transactions wt
          JOIN wallets w ON w.id = wt.wallet_id
         WHERE wt.status = 'completed' AND wt.created_at >= now() - interval '30 days'
         GROUP BY w.kind
      `),
      db.execute<{ total: string; count: number }>(sql`
        SELECT COALESCE(SUM(amount_minor), 0)::text AS total, count(*)::int AS count
          FROM bill_payments WHERE created_at >= now() - interval '30 days'
      `),
      db.execute<{ source: string; amount: string }>(sql`
        SELECT source, COALESCE(SUM(net_minor), 0)::text AS amount
          FROM revenue_daily
         WHERE date >= ${sinceDays}
           AND source IN ('wallet_fees', 'conversion_fees', 'withdrawal_fees', 'bill_margins', 'studio_coin_revenue')
         GROUP BY source
      `),
    ]);

    const kindMap = new Map(byKind.map((row) => [row.kind, row]));
    const flowMap = new Map(flowRows.map((row) => [row.kind, row]));
    const feeMap = new Map(feeRows.map((row) => [row.source, BigInt(row.amount)]));
    const cashFees = (feeMap.get('wallet_fees') ?? 0n) + (feeMap.get('withdrawal_fees') ?? 0n);
    const coinFees = feeMap.get('conversion_fees') ?? 0n;
    const walletRevenue = [...feeMap.values()].reduce((total, value) => total + value, 0n);

    const product = (kind: 'cash' | 'coin') => {
      const balance = kindMap.get(kind);
      const flow = flowMap.get(kind);
      return {
        product: kind,
        label: kind === 'cash' ? 'Cash wallets' : 'Coin wallets',
        currency: kind === 'cash' ? 'NGN' : 'VCOIN',
        totalBalanceMinor: balance?.total_balance ?? '0',
        activeWallets: toNumber(balance?.active_wallets),
        totalWallets: toNumber(balance?.total_wallets),
        inflowMinor: flow?.inflow ?? '0',
        outflowMinor: flow?.outflow ?? '0',
        feesMinor: (kind === 'cash' ? cashFees : coinFees).toString(),
      };
    };

    return {
      kpis: {
        cashBalanceMinor: kindMap.get('cash')?.total_balance ?? '0',
        coinBalance: kindMap.get('coin')?.total_balance ?? '0',
        billPayments30dMinor: billRows[0]?.total ?? '0',
        billPayments30dCount: toNumber(billRows[0]?.count),
        walletRevenue30dMinor: walletRevenue.toString(),
      },
      products: [product('cash'), product('coin')],
    };
  }

  async list(query: FinanceWalletQuery) {
    const conditions: SQL[] = [];
    if (query.kind) conditions.push(eq(wallets.kind, query.kind));
    if (query.status === 'active') conditions.push(eq(wallets.status, 'active'));
    if (query.status === 'frozen') conditions.push(eq(wallets.status, 'frozen'));
    if (query.status === 'zero-balance') conditions.push(eq(wallets.balanceMinor, 0n));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(wallets.walletCode, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
        ilike(users.email, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const kindFilter = query.kind ? sql`AND kind = ${query.kind}` : sql``;
    const [totalRows, statsRows, heldRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(wallets)
        .innerJoin(users, eq(wallets.userId, users.id))
        .where(where),
      this.database.db.execute<{
        total_balance: string;
        active_wallets: number;
        frozen_wallets: number;
        new_wallets: number;
      }>(sql`
        SELECT COALESCE(SUM(balance_minor), 0)::text AS total_balance,
               count(*) FILTER (WHERE status = 'active')::int AS active_wallets,
               count(*) FILTER (WHERE status = 'frozen')::int AS frozen_wallets,
               count(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS new_wallets
          FROM wallets WHERE 1 = 1 ${kindFilter}
      `),
      this.database.db.execute<{ held: string }>(sql`
        SELECT COALESCE(SUM(h.amount_minor), 0)::text AS held
          FROM holds h JOIN wallets w ON w.id = h.wallet_id
         WHERE h.status = 'held' AND w.kind = 'coin'
      `),
      this.database.db
        .select({ wallet: wallets, user: users })
        .from(wallets)
        .innerJoin(users, eq(wallets.userId, users.id))
        .where(where)
        .orderBy(desc(wallets.balanceMinor), desc(wallets.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);

    const total = toNumber(totalRows[0]?.value);
    const stats = statsRows[0];
    return {
      items: rows.map((row) => mapWallet(row.wallet, row.user)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        stats: {
          totalBalanceMinor: stats?.total_balance ?? '0',
          activeWallets: toNumber(stats?.active_wallets),
          frozenWallets: toNumber(stats?.frozen_wallets),
          newIn30d: toNumber(stats?.new_wallets),
          heldCoins: heldRows[0]?.held ?? '0',
        },
      },
    };
  }

  async listUsers() {
    const rows = await this.database.db
      .select({
        id: users.id,
        fullName: users.fullName,
        handle: users.handle,
        email: users.email,
        status: users.status,
      })
      .from(users)
      .where(isNull(users.deletedAt))
      .orderBy(users.fullName)
      .limit(100);
    return rows;
  }

  async detail(ref: string): Promise<FinanceWalletDetail> {
    const loaded = await this.loadWallet(ref);
    const wallet = loaded.wallet;
    const user = loaded.user;
    const db = this.database.db;

    const [walletRows, walletLedgerRows, txRows, holdRows, billRows, withdrawalRows, auditRows] = await Promise.all([
      db.select().from(wallets).where(eq(wallets.userId, user.id)).orderBy(desc(wallets.balanceMinor)),
      db
        .select()
        .from(ledgerEntries)
        .where(eq(ledgerEntries.walletId, wallet.id))
        .orderBy(desc(ledgerEntries.createdAt))
        .limit(120),
      db
        .select({ txn: walletTransactions, wallet: wallets, owner: users })
        .from(walletTransactions)
        .innerJoin(wallets, eq(walletTransactions.walletId, wallets.id))
        .innerJoin(users, eq(wallets.userId, users.id))
        .where(eq(walletTransactions.walletId, wallet.id))
        .orderBy(desc(walletTransactions.createdAt))
        .limit(25),
      db.select().from(holds).where(eq(holds.walletId, wallet.id)).orderBy(desc(holds.createdAt)).limit(20),
      db
        .select({ bill: billPayments, owner: users, w: wallets })
        .from(billPayments)
        .innerJoin(users, eq(billPayments.userId, users.id))
        .innerJoin(wallets, eq(billPayments.walletId, wallets.id))
        .where(eq(billPayments.walletId, wallet.id))
        .orderBy(desc(billPayments.createdAt))
        .limit(20),
      db
        .select({ withdrawal: withdrawals, owner: users, w: wallets })
        .from(withdrawals)
        .innerJoin(users, eq(withdrawals.userId, users.id))
        .innerJoin(wallets, eq(withdrawals.walletId, wallets.id))
        .where(eq(withdrawals.walletId, wallet.id))
        .orderBy(desc(withdrawals.createdAt))
        .limit(20),
      db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.module, 'finance'), eq(auditLogs.targetId, wallet.id)))
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
    ]);

    const journalIds = [...new Set(walletLedgerRows.map((row) => row.journalId))].slice(0, 25);
    const journalRows = journalIds.length
      ? await db
          .select({ entry: ledgerEntries, account: ledgerAccounts })
          .from(ledgerEntries)
          .innerJoin(ledgerAccounts, eq(ledgerEntries.accountId, ledgerAccounts.id))
          .where(inArray(ledgerEntries.journalId, journalIds))
          .orderBy(ledgerEntries.createdAt)
      : [];

    const journals = journalIds
      .map((journalId) => {
        const entries = journalRows.filter((row) => row.entry.journalId === journalId);
        const first = entries[0]?.entry;
        return {
          journalId,
          reference: first?.reference ?? null,
          memo: first?.memo ?? null,
          createdAt: (first?.createdAt ?? new Date()).toISOString(),
          entries: entries.map((row) => ({
            id: row.entry.id,
            accountCode: row.account.code,
            accountName: row.account.name,
            accountType: row.account.type,
            walletId: row.entry.walletId,
            amountMinor: row.entry.amountMinor.toString(),
            currency: row.entry.currency,
          })),
        };
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

    return {
      wallet: mapWallet(wallet, user),
      user: {
        id: user.id,
        fullName: user.fullName,
        handle: user.handle,
        email: user.email,
        phone: user.phone,
        status: user.status,
        kycTier: user.kycTier,
      },
      balances: walletRows.map((row) => ({
        id: row.id,
        walletCode: row.walletCode,
        kind: row.kind as FinanceWalletListItem['kind'],
        currency: row.currency,
        balanceMinor: row.balanceMinor.toString(),
        status: row.status,
      })),
      journals,
      holds: holdRows.map((row) => ({
        id: row.id,
        amountMinor: row.amountMinor.toString(),
        currency: row.currency,
        status: row.status,
        referenceType: row.referenceType,
        referenceId: row.referenceId,
        expiresAt: row.expiresAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      transactions: txRows.map((row) => ({
        id: row.txn.id,
        walletId: row.txn.walletId,
        walletCode: row.wallet.walletCode,
        userId: row.owner.id,
        userName: row.owner.fullName,
        userHandle: row.owner.handle,
        walletKind: row.wallet.kind as FinanceWalletListItem['kind'],
        type: row.txn.type,
        amountMinor: row.txn.amountMinor.toString(),
        currency: row.txn.currency,
        status: row.txn.status,
        reference: row.txn.reference,
        idempotencyKey: row.txn.idempotencyKey,
        description: row.txn.description,
        balanceAfterMinor: row.txn.balanceAfterMinor?.toString() ?? null,
        metadata: row.txn.metadata,
        createdAt: row.txn.createdAt.toISOString(),
      })),
      billPayments: billRows.map((row) => ({
        id: row.bill.id,
        reference: row.bill.reference,
        userId: row.owner.id,
        userName: row.owner.fullName,
        userHandle: row.owner.handle,
        walletCode: row.w.walletCode,
        service: row.bill.service,
        provider: row.bill.provider,
        product: row.bill.product,
        recipient: row.bill.recipient,
        amountMinor: row.bill.amountMinor.toString(),
        feeMinor: row.bill.feeMinor.toString(),
        currency: row.bill.currency,
        status: row.bill.status,
        providerReference: row.bill.providerReference,
        providerResponse: row.bill.providerResponse,
        receipt: row.bill.receipt,
        refundTransactionId: row.bill.refundTransactionId,
        createdAt: row.bill.createdAt.toISOString(),
        updatedAt: row.bill.updatedAt.toISOString(),
        isSample: row.bill.isSample,
      })),
      withdrawals: withdrawalRows.map((row) => ({
        id: row.withdrawal.id,
        reference: row.withdrawal.reference,
        userId: row.owner.id,
        userName: row.owner.fullName,
        userHandle: row.owner.handle,
        walletId: row.withdrawal.walletId,
        walletCode: row.w.walletCode,
        amountMinor: row.withdrawal.amountMinor.toString(),
        feeMinor: row.withdrawal.feeMinor.toString(),
        currency: row.withdrawal.currency,
        destination: row.withdrawal.destination,
        kycTier: row.withdrawal.kycTier,
        pinVerified: row.withdrawal.pinVerified,
        status: row.withdrawal.status,
        reason: row.withdrawal.reason,
        failureReason: row.withdrawal.failureReason,
        requestedAt: row.withdrawal.requestedAt.toISOString(),
        processedAt: row.withdrawal.processedAt?.toISOString() ?? null,
        paidAt: row.withdrawal.paidAt?.toISOString() ?? null,
        isSample: row.withdrawal.isSample,
      })),
      auditTrail: auditRows.map((row) => ({
        id: row.id,
        action: row.action,
        actorEmail: row.actorEmail,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async create(input: FinanceWalletCreate): Promise<FinanceWalletListItem> {
    const userRows = await this.database.db
      .select()
      .from(users)
      .where(and(eq(users.id, input.userId), isNull(users.deletedAt)))
      .limit(1);
    const user = userRows[0];
    if (!user) throw new KernelError('USER_NOT_FOUND', 'User not found', 404);
    const currency = (input.currency ?? (input.kind === 'coin' ? 'VCOIN' : 'NGN')).toUpperCase();
    if (input.kind === 'coin' && currency !== 'VCOIN') {
      throw new KernelError('VALIDATION_ERROR', 'Coin wallets must use VCOIN', 400);
    }
    if (input.kind === 'cash' && currency === 'VCOIN') {
      throw new KernelError('VALIDATION_ERROR', 'Cash wallets cannot use VCOIN', 400);
    }
    const existing = await this.database.db
      .select({ id: wallets.id })
      .from(wallets)
      .where(and(eq(wallets.userId, user.id), eq(wallets.kind, input.kind), eq(wallets.currency, currency)))
      .limit(1);
    if (existing[0]) {
      throw new KernelError('WALLET_EXISTS', 'This user already has a wallet for this currency', 409);
    }
    const prefix = input.kind === 'coin' ? 'VW-' : 'CW-';
    const sequence = await this.database.db.execute<{ next: number }>(sql`
      SELECT COALESCE(MAX(substring(wallet_code from 4)::int), 10000) + 1 AS next
        FROM wallets WHERE wallet_code LIKE ${`${prefix}%`}
    `);
    const next = toNumber(sequence[0]?.next) || 10001;
    const walletCode = `${prefix}${String(next).padStart(5, '0')}`;
    const created = await this.database.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(wallets)
        .values({ walletCode, userId: user.id, kind: input.kind, currency, balanceMinor: 0n, status: 'active' })
        .returning();
      await this.ledger.ensureAccount(tx, walletAccount({ walletCode, userId: user.id }), currency);
      return inserted[0];
    });
    if (!created) throw new KernelError('WALLET_CREATE_FAILED', 'Could not create the wallet', 500);
    return mapWallet(created, user);
  }

  async freeze(ref: string, reason: string) {
    const loaded = await this.loadWallet(ref);
    if (loaded.wallet.status === 'frozen') throw new KernelError('WALLET_ALREADY_FROZEN', 'Wallet is already frozen', 409);
    return this.setFrozen(loaded, 'frozen', reason);
  }

  async unfreeze(ref: string, reason: string) {
    const loaded = await this.loadWallet(ref);
    if (loaded.wallet.status !== 'frozen') throw new KernelError('WALLET_NOT_FROZEN', 'Wallet is not frozen', 409);
    return this.setFrozen(loaded, 'active', reason);
  }

  async adjust(actor: RequestActor, ref: string, input: FinanceWalletAdjust) {
    const { wallet, user } = await this.loadWallet(ref);
    const amount = BigInt(input.amountMinor);
    if (amount <= 0n) throw new KernelError('VALIDATION_ERROR', 'Amount must be greater than zero', 400);
    if (input.idempotencyKey) {
      const existing = await this.database.db
        .select()
        .from(walletTransactions)
        .where(eq(walletTransactions.idempotencyKey, input.idempotencyKey))
        .limit(1);
      if (existing[0]) {
        if (existing[0].walletId !== wallet.id) {
          throw new KernelError('IDEMPOTENCY_CONFLICT', 'This idempotency key was used for another wallet', 409);
        }
        const balance = wallet.balanceMinor.toString();
        return {
          ...mapWallet(wallet, user),
          transactionId: existing[0].id,
          replayed: true,
          before: { balanceMinor: balance },
          after: { balanceMinor: balance },
        };
      }
    }
    const signed = input.direction === 'credit' ? amount : -amount;
    const idempotencyKey = input.idempotencyKey ?? `wallet-adjust:${uuidv7()}`;
    const reference = `ADJ-${uuidv7().slice(0, 8).toUpperCase()}`;
    let transactionId = '';
    await this.database.db.transaction(async (tx) => {
      const result = await this.ledger.postJournal(tx, {
        currency: wallet.currency,
        reference,
        memo: `Wallet ${input.direction}: ${input.reason}`,
        entries: [
          { walletId: wallet.id, amountMinor: signed, memo: input.reason },
          { account: adjustmentsAccount(wallet.currency), amountMinor: -signed, memo: input.reason },
        ],
        walletTransaction: {
          walletId: wallet.id,
          type: input.direction === 'credit' ? 'credit' : 'debit',
          amountMinor: amount,
          reference,
          idempotencyKey,
          description: `Admin wallet ${input.direction}: ${input.reason}`,
          metadata: { kind: 'adjustment', direction: input.direction, reason: input.reason, actorId: actor.adminId },
        },
      });
      transactionId = result.transaction?.id ?? '';
    });
    const current = await this.loadWallet(wallet.id);
    const item = mapWallet(current.wallet, current.user);
    return {
      ...item,
      transactionId,
      replayed: false,
      before: { balanceMinor: wallet.balanceMinor.toString() },
      after: { balanceMinor: current.wallet.balanceMinor.toString() },
    };
  }

  private async setFrozen(loaded: { wallet: WalletRow; user: UserRow }, status: 'active' | 'frozen', reason: string) {
    const { wallet, user } = loaded;
    const now = new Date();
    const frozen = status === 'frozen';
    let outboxId = '';
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(wallets)
        .set({
          status,
          frozenAt: frozen ? now : null,
          freezeReason: frozen ? reason : null,
          updatedAt: now,
        })
        .where(eq(wallets.id, wallet.id));
      outboxId = await this.events.queueNotification(tx, {
        eventType: frozen ? 'finance.wallet.frozen' : 'finance.wallet.unfrozen',
        aggregateType: 'wallet',
        aggregateId: wallet.id,
        userId: user.id,
        templateKey: frozen ? 'wallet_frozen' : 'wallet_unfrozen',
        title: frozen ? 'Your wallet was frozen' : 'Your wallet was unfrozen',
        body: frozen
          ? `Wallet ${wallet.walletCode} is frozen. Reason: ${reason}`
          : `Wallet ${wallet.walletCode} is active again. Reason: ${reason}`,
      });
    });
    await this.events.wake(outboxId);
    const current = await this.loadWallet(wallet.id);
    return {
      before: { status: wallet.status, freezeReason: wallet.freezeReason },
      wallet: mapWallet(current.wallet, current.user),
    };
  }

  private async loadWallet(ref: string): Promise<{ wallet: WalletRow; user: UserRow }> {
    const condition = isUuid(ref) ? eq(wallets.id, ref) : eq(wallets.walletCode, ref);
    const rows = await this.database.db
      .select({ wallet: wallets, user: users })
      .from(wallets)
      .innerJoin(users, eq(wallets.userId, users.id))
      .where(condition)
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('WALLET_NOT_FOUND', 'Wallet not found', 404);
    return row;
  }
}
