import { Injectable } from '@nestjs/common';
import {
  and,
  eq,
  holds,
  inArray,
  ledgerAccounts,
  ledgerEntries,
  reconciliationRuns,
  sql,
  uuidv7,
  walletTransactions,
  wallets,
  type Database,
} from '@vocalhive/db';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { dateKey, startOfUtcDay, toNumber } from './finance-query.js';

export type DbTx = Parameters<Parameters<Database['transaction']>[0]>[0];

export interface AccountSeed {
  code: string;
  name: string;
  type: string;
  ownerType?: string;
  ownerId?: string | null;
  isSystem?: boolean;
}

export interface LedgerEntryInput {
  account?: AccountSeed;
  walletId?: string;
  amountMinor: bigint;
  memo?: string;
}

export interface WalletTransactionInput {
  walletId: string;
  type: string;
  amountMinor: bigint;
  status?: string;
  reference: string;
  idempotencyKey: string;
  description?: string;
  counterpartyWalletId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface PostJournalInput {
  currency: string;
  reference: string;
  memo?: string;
  entries: LedgerEntryInput[];
  walletTransaction?: WalletTransactionInput;
  allowFrozen?: boolean;
}

export interface PostJournalResult {
  journalId: string;
  transaction: typeof walletTransactions.$inferSelect | null;
  replayed: boolean;
}

export function walletAccount(wallet: { walletCode: string; userId: string }): AccountSeed {
  return {
    code: `wallet:${wallet.walletCode}`,
    name: `Wallet ${wallet.walletCode}`,
    type: 'liability',
    ownerType: 'user',
    ownerId: wallet.userId,
    isSystem: false,
  };
}

export function clearingAccount(currency: string): AccountSeed {
  return {
    code: `system:clearing:${currency}`,
    name: `Provider clearing (${currency})`,
    type: 'asset',
    ownerType: 'platform',
    isSystem: true,
  };
}

export function adjustmentsAccount(currency: string): AccountSeed {
  return {
    code: `system:adjustments:${currency}`,
    name: `Wallet adjustments (${currency})`,
    type: 'equity',
    ownerType: 'platform',
    isSystem: true,
  };
}

export function revenueAccount(currency: string): AccountSeed {
  return {
    code: `system:revenue:${currency}`,
    name: `Platform revenue (${currency})`,
    type: 'revenue',
    ownerType: 'platform',
    isSystem: true,
  };
}

/**
 * Double-entry ledger core (build.md section 9.4).
 * Every posting sums to zero, runs in one transaction, updates wallet projections,
 * and treats a repeated idempotency key as a replay with no new rows.
 */
@Injectable()
export class FinanceLedgerService {
  constructor(private readonly database: DatabaseService) {}

  async ensureAccount(tx: DbTx, seed: AccountSeed, currency: string): Promise<string> {
    const existing = await tx
      .select({ id: ledgerAccounts.id })
      .from(ledgerAccounts)
      .where(and(eq(ledgerAccounts.code, seed.code), eq(ledgerAccounts.currency, currency)))
      .limit(1);
    if (existing[0]) return existing[0].id;
    const inserted = await tx
      .insert(ledgerAccounts)
      .values({
        code: seed.code,
        name: seed.name,
        type: seed.type,
        currency,
        ownerType: seed.ownerType ?? 'platform',
        ownerId: seed.ownerId ?? null,
        isSystem: seed.isSystem ?? false,
      })
      .onConflictDoNothing()
      .returning({ id: ledgerAccounts.id });
    if (inserted[0]) return inserted[0].id;
    const raced = await tx
      .select({ id: ledgerAccounts.id })
      .from(ledgerAccounts)
      .where(and(eq(ledgerAccounts.code, seed.code), eq(ledgerAccounts.currency, currency)))
      .limit(1);
    if (!raced[0]) throw new Error(`Could not create ledger account ${seed.code}`);
    return raced[0].id;
  }

  async postJournal(tx: DbTx, input: PostJournalInput): Promise<PostJournalResult> {
    if (input.entries.length < 2) {
      throw new KernelError('LEDGER_INVALID_POSTING', 'A journal needs at least two entries', 400);
    }
    const sum = input.entries.reduce((total, entry) => total + entry.amountMinor, 0n);
    if (sum !== 0n) {
      throw new KernelError('LEDGER_UNBALANCED', 'Journal entries must sum to zero', 400, {
        currency: input.currency,
        total: sum.toString(),
      });
    }
    if (input.entries.some((entry) => entry.amountMinor === 0n)) {
      throw new KernelError('LEDGER_INVALID_POSTING', 'Journal entries cannot be zero', 400);
    }

    const key = input.walletTransaction?.idempotencyKey;
    if (key) {
      const existing = await tx
        .select()
        .from(walletTransactions)
        .where(eq(walletTransactions.idempotencyKey, key))
        .limit(1);
      if (existing[0]) {
        return { journalId: existing[0].journalId ?? '', transaction: existing[0], replayed: true };
      }
    }

    // Lock and project wallet balances first, so a failed check leaves no partial journal.
    const walletBalances = new Map<string, bigint>();
    for (const entry of input.entries) {
      if (!entry.walletId) continue;
      const delta = walletBalances.get(entry.walletId) ?? 0n;
      walletBalances.set(entry.walletId, delta + entry.amountMinor);
    }
    const walletRows = new Map<string, typeof wallets.$inferSelect>();
    for (const [walletId, delta] of walletBalances) {
      const rows = await tx.select().from(wallets).where(eq(wallets.id, walletId)).for('update').limit(1);
      const wallet = rows[0];
      if (!wallet) throw new KernelError('WALLET_NOT_FOUND', 'Wallet not found', 404);
      if (wallet.currency !== input.currency) {
        throw new KernelError('CURRENCY_MISMATCH', 'Wallet currency does not match the journal currency', 409);
      }
      if (wallet.status === 'frozen' && !input.allowFrozen) {
        throw new KernelError('WALLET_FROZEN', 'This wallet is frozen. Unfreeze it before posting a movement.', 409);
      }
      const nextBalance = wallet.balanceMinor + delta;
      if (nextBalance < 0n) {
        throw new KernelError(
          'INSUFFICIENT_BALANCE',
          wallet.kind === 'coin' ? 'Coin balance cannot go below zero' : 'Wallet balance is too low for this debit',
          409,
          { walletId, balanceMinor: wallet.balanceMinor.toString(), requiredDeltaMinor: delta.toString() },
        );
      }
      walletRows.set(walletId, wallet);
    }

    const journalId = uuidv7();
    const resolvedEntries: Array<{
      accountId: string;
      walletId: string | null;
      amountMinor: bigint;
      memo: string | null;
    }> = [];
    for (const entry of input.entries) {
      let seed = entry.account;
      if (!seed && entry.walletId) {
        const wallet = walletRows.get(entry.walletId);
        if (!wallet) throw new KernelError('WALLET_NOT_FOUND', 'Wallet not found', 404);
        seed = walletAccount(wallet);
      }
      if (!seed) throw new KernelError('LEDGER_ACCOUNT_REQUIRED', 'Each journal entry needs an account or wallet', 400);
      const accountId = await this.ensureAccount(tx, seed, input.currency);
      resolvedEntries.push({
        accountId,
        walletId: entry.walletId ?? null,
        amountMinor: entry.amountMinor,
        memo: entry.memo ?? input.memo ?? null,
      });
    }

    await tx.insert(ledgerEntries).values(
      resolvedEntries.map((entry) => ({
        journalId,
        accountId: entry.accountId,
        walletId: entry.walletId,
        amountMinor: entry.amountMinor,
        currency: input.currency,
        reference: input.reference,
        memo: entry.memo,
      })),
    );

    for (const [walletId, delta] of walletBalances) {
      const wallet = walletRows.get(walletId);
      if (!wallet) continue;
      const nextBalance = wallet.balanceMinor + delta;
      await tx
        .update(wallets)
        .set({ balanceMinor: nextBalance, lastActivityAt: new Date(), updatedAt: new Date() })
        .where(eq(wallets.id, walletId));
    }

    let transaction: typeof walletTransactions.$inferSelect | null = null;
    if (input.walletTransaction) {
      const txInput = input.walletTransaction;
      const wallet = walletRows.get(txInput.walletId);
      const delta = walletBalances.get(txInput.walletId) ?? 0n;
      const balanceAfter = wallet ? wallet.balanceMinor + delta : null;
      const inserted = await tx
        .insert(walletTransactions)
        .values({
          walletId: txInput.walletId,
          journalId,
          type: txInput.type,
          amountMinor: txInput.amountMinor,
          currency: input.currency,
          status: txInput.status ?? 'completed',
          reference: txInput.reference,
          idempotencyKey: txInput.idempotencyKey,
          counterpartyWalletId: txInput.counterpartyWalletId ?? null,
          description: txInput.description ?? null,
          balanceAfterMinor: balanceAfter,
          metadata: txInput.metadata ?? null,
        })
        .returning();
      transaction = inserted[0] ?? null;
    }

    return { journalId, transaction, replayed: false };
  }

  /** Check which idempotency keys already exist, without reading the finance table from another module. */
  async existingTransactionKeys(keys: string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const rows = await this.database.db
      .select({ idempotencyKey: walletTransactions.idempotencyKey })
      .from(walletTransactions)
      .where(inArray(walletTransactions.idempotencyKey, keys));
    return new Set(rows.map((row) => row.idempotencyKey).filter((key): key is string => Boolean(key)));
  }

  /** Capture or release a held amount for a Studio or distribution reference. */
  async settleHold(
    tx: DbTx,
    referenceType: string,
    referenceId: string,
    status: 'captured' | 'released',
  ): Promise<number> {
    const now = new Date();
    const updated = await tx
      .update(holds)
      .set({
        status,
        capturedAt: status === 'captured' ? now : null,
        releasedAt: status === 'released' ? now : null,
        updatedAt: now,
      })
      .where(and(eq(holds.referenceType, referenceType), eq(holds.referenceId, referenceId), eq(holds.status, 'held')))
      .returning({ id: holds.id });
    return updated.length;
  }

  /** Current hold state for a Studio or distribution reference (null when no hold exists). */
  async holdState(referenceType: string, referenceId: string): Promise<string | null> {
    const rows = await this.database.db
      .select({ status: holds.status })
      .from(holds)
      .where(and(eq(holds.referenceType, referenceType), eq(holds.referenceId, referenceId)))
      .limit(1);
    return rows[0]?.status ?? null;
  }

  /**
   * Refund coins to a user's VCOIN wallet against platform revenue.
   * Used by Studio generation refunds and distribution fee refunds. Idempotent by key.
   */
  async refundCoins(input: {
    userId: string;
    amountMinor: bigint;
    reference: string;
    idempotencyKey: string;
    reason: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ transactionId: string; replayed: boolean; balanceMinor: string }> {
    if (input.amountMinor <= 0n) {
      throw new KernelError('VALIDATION_ERROR', 'Refund amount must be greater than zero', 400);
    }
    const db = this.database.db;
    const walletRows = await db
      .select()
      .from(wallets)
      .where(and(eq(wallets.userId, input.userId), eq(wallets.kind, 'coin'), eq(wallets.currency, 'VCOIN')))
      .limit(1);
    const wallet = walletRows[0];
    if (!wallet) throw new KernelError('WALLET_NOT_FOUND', 'The user does not have a V-Coin wallet', 404);
    let transactionId = '';
    let replayed = false;
    let balanceMinor = '';
    await db.transaction(async (tx) => {
      const result = await this.postJournal(tx, {
        currency: 'VCOIN',
        reference: input.reference,
        memo: input.reason,
        entries: [
          { walletId: wallet.id, amountMinor: input.amountMinor, memo: input.reason },
          { account: revenueAccount('VCOIN'), amountMinor: -input.amountMinor, memo: input.reason },
        ],
        walletTransaction: {
          walletId: wallet.id,
          type: 'refund',
          amountMinor: input.amountMinor,
          reference: input.reference,
          idempotencyKey: input.idempotencyKey,
          description: input.reason,
          metadata: input.metadata ?? {},
        },
      });
      transactionId = result.transaction?.id ?? '';
      replayed = result.replayed;
      const current = await tx.select({ balanceMinor: wallets.balanceMinor }).from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
      balanceMinor = (current[0]?.balanceMinor ?? 0n).toString();
    });
    return { transactionId, replayed, balanceMinor };
  }

  /** Refund cash to a user's cash wallet (used by Mixhive booking and order refunds). */
  async refundCash(input: {
    userId: string;
    amountMinor: bigint;
    currency: string;
    reference: string;
    idempotencyKey: string;
    reason: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ transactionId: string; replayed: boolean; balanceMinor: string }> {
    if (input.amountMinor <= 0n) {
      throw new KernelError('VALIDATION_ERROR', 'Refund amount must be greater than zero', 400);
    }
    const currency = input.currency.toUpperCase();
    const db = this.database.db;
    const walletRows = await db
      .select()
      .from(wallets)
      .where(and(eq(wallets.userId, input.userId), eq(wallets.kind, 'cash'), eq(wallets.currency, currency)))
      .limit(1);
    const wallet = walletRows[0];
    if (!wallet) throw new KernelError('WALLET_NOT_FOUND', `The user does not have a ${currency} cash wallet`, 404);
    let transactionId = '';
    let replayed = false;
    let balanceMinor = '';
    await db.transaction(async (tx) => {
      const result = await this.postJournal(tx, {
        currency,
        reference: input.reference,
        memo: input.reason,
        entries: [
          { walletId: wallet.id, amountMinor: input.amountMinor, memo: input.reason },
          { account: revenueAccount(currency), amountMinor: -input.amountMinor, memo: input.reason },
        ],
        walletTransaction: {
          walletId: wallet.id,
          type: 'refund',
          amountMinor: input.amountMinor,
          reference: input.reference,
          idempotencyKey: input.idempotencyKey,
          description: input.reason,
          metadata: input.metadata ?? {},
        },
      });
      transactionId = result.transaction?.id ?? '';
      replayed = result.replayed;
      const current = await tx.select({ balanceMinor: wallets.balanceMinor }).from(wallets).where(eq(wallets.id, wallet.id)).limit(1);
      balanceMinor = (current[0]?.balanceMinor ?? 0n).toString();
    });
    return { transactionId, replayed, balanceMinor };
  }

  /** Ledger invariant check used by finance.ledger-check and finance.reconciliation. */
  async runCheck(kind: 'reconciliation' | 'ledger_check') {
    const startedAt = new Date();
    const db = this.database.db;
    const [unbalanced, drifted, negativeCoins, walletCount] = await Promise.all([
      db.execute<{ journal_id: string; total: string; entries: string }>(sql`
        SELECT journal_id, sum(amount_minor)::text AS total, count(*)::text AS entries
          FROM ledger_entries
         GROUP BY journal_id
        HAVING sum(amount_minor) <> 0
         ORDER BY journal_id
         LIMIT 50
      `),
      db.execute<{ id: string; wallet_code: string; kind: string; balance: string; ledger_balance: string }>(sql`
        SELECT w.id, w.wallet_code, w.kind, w.balance_minor::text AS balance,
               COALESCE(sum(e.amount_minor), 0)::text AS ledger_balance
          FROM wallets w
          LEFT JOIN ledger_entries e ON e.wallet_id = w.id
         GROUP BY w.id, w.wallet_code, w.kind, w.balance_minor
        HAVING COALESCE(sum(e.amount_minor), 0) <> w.balance_minor
         ORDER BY w.wallet_code
         LIMIT 50
      `),
      db.execute<{ id: string; wallet_code: string; balance: string }>(sql`
        SELECT id, wallet_code, balance_minor::text AS balance
          FROM wallets
         WHERE kind = 'coin' AND balance_minor < 0
         LIMIT 50
      `),
      db.execute<{ count: string }>(sql`SELECT count(*)::text AS count FROM wallets`),
    ]);

    const mismatches = unbalanced.length + drifted.length + negativeCoins.length;
    const periodEnd = startOfUtcDay(new Date());
    const periodStart = new Date(periodEnd.getTime() - 29 * 86_400_000);
    const details = {
      type: kind,
      unbalancedJournals: unbalanced.map((row) => ({
        journalId: row.journal_id,
        totalMinor: row.total,
        entries: toNumber(row.entries),
      })),
      driftedWallets: drifted.map((row) => ({
        walletId: row.id,
        walletCode: row.wallet_code,
        kind: row.kind,
        balanceMinor: row.balance,
        ledgerBalanceMinor: row.ledger_balance,
      })),
      negativeCoinWallets: negativeCoins.map((row) => ({
        walletId: row.id,
        walletCode: row.wallet_code,
        balanceMinor: row.balance,
      })),
    };
    const inserted = await db
      .insert(reconciliationRuns)
      .values({
        periodStart: dateKey(periodStart),
        periodEnd: dateKey(periodEnd),
        status: mismatches === 0 ? 'completed' : 'failed',
        walletsChecked: toNumber(walletCount[0]?.count),
        mismatches,
        details,
        startedAt,
        finishedAt: new Date(),
      })
      .returning();
    return {
      run: inserted[0],
      mismatches,
      walletsChecked: toNumber(walletCount[0]?.count),
      details,
    };
  }

}

