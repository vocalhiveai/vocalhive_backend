import { Injectable } from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  ilike,
  or,
  type SQL,
  ledgerAccounts,
  ledgerEntries,
  users,
  walletTransactions,
  wallets,
} from '@vocalhive/db';
import type {
  FinanceTransactionDetail,
  FinanceTransactionListItem,
  FinanceTransactionsQuery,
} from '@vocalhive/contracts';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { escapeLike, toNumber } from './finance-query.js';

type TxRow = typeof walletTransactions.$inferSelect;
type WalletRow = typeof wallets.$inferSelect;
type UserRow = typeof users.$inferSelect;

function mapTransaction(txn: TxRow, wallet: WalletRow, user: UserRow): FinanceTransactionListItem {
  return {
    id: txn.id,
    walletId: wallet.id,
    walletCode: wallet.walletCode,
    userId: user.id,
    userName: user.fullName,
    userHandle: user.handle,
    walletKind: wallet.kind as FinanceTransactionListItem['walletKind'],
    type: txn.type,
    amountMinor: txn.amountMinor.toString(),
    currency: txn.currency,
    status: txn.status,
    reference: txn.reference,
    idempotencyKey: txn.idempotencyKey,
    description: txn.description,
    balanceAfterMinor: txn.balanceAfterMinor?.toString() ?? null,
    metadata: txn.metadata,
    createdAt: txn.createdAt.toISOString(),
  };
}

@Injectable()
export class FinanceTransactionsService {
  constructor(private readonly database: DatabaseService) {}

  async list(query: FinanceTransactionsQuery) {
    const conditions: SQL[] = [];
    if (query.type) conditions.push(eq(walletTransactions.type, query.type));
    if (query.status) conditions.push(eq(walletTransactions.status, query.status));
    if (query.kind) conditions.push(eq(wallets.kind, query.kind));
    if (query.search) {
      const pattern = `%${escapeLike(query.search)}%`;
      const match = or(
        ilike(walletTransactions.reference, pattern),
        ilike(walletTransactions.description, pattern),
        ilike(walletTransactions.idempotencyKey, pattern),
        ilike(wallets.walletCode, pattern),
        ilike(users.fullName, pattern),
        ilike(users.handle, pattern),
      );
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      this.database.db
        .select({ value: count() })
        .from(walletTransactions)
        .innerJoin(wallets, eq(walletTransactions.walletId, wallets.id))
        .innerJoin(users, eq(wallets.userId, users.id))
        .where(where),
      this.database.db
        .select({ txn: walletTransactions, wallet: wallets, user: users })
        .from(walletTransactions)
        .innerJoin(wallets, eq(walletTransactions.walletId, wallets.id))
        .innerJoin(users, eq(wallets.userId, users.id))
        .where(where)
        .orderBy(desc(walletTransactions.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    const total = toNumber(totalRows[0]?.value);
    return {
      items: rows.map((row) => mapTransaction(row.txn, row.wallet, row.user)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      },
    };
  }

  async detail(id: string): Promise<FinanceTransactionDetail> {
    const rows = await this.database.db
      .select({ txn: walletTransactions, wallet: wallets, user: users })
      .from(walletTransactions)
      .innerJoin(wallets, eq(walletTransactions.walletId, wallets.id))
      .innerJoin(users, eq(wallets.userId, users.id))
      .where(eq(walletTransactions.id, id))
      .limit(1);
    const row = rows[0];
    if (!row) throw new KernelError('TRANSACTION_NOT_FOUND', 'Transaction not found', 404);
    const entries = row.txn.journalId
      ? await this.database.db
          .select({ entry: ledgerEntries, account: ledgerAccounts })
          .from(ledgerEntries)
          .innerJoin(ledgerAccounts, eq(ledgerEntries.accountId, ledgerAccounts.id))
          .where(eq(ledgerEntries.journalId, row.txn.journalId))
          .orderBy(ledgerEntries.createdAt)
      : [];
    return {
      ...mapTransaction(row.txn, row.wallet, row.user),
      ledgerEntries: entries.map((entry) => ({
        id: entry.entry.id,
        journalId: entry.entry.journalId,
        accountCode: entry.account.code,
        accountName: entry.account.name,
        amountMinor: entry.entry.amountMinor.toString(),
        currency: entry.entry.currency,
        memo: entry.entry.memo,
      })),
    };
  }
}
