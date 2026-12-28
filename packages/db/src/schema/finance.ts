import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, json, money, ref, timestamps, ts } from './helpers.js';

/** Finance module (section 9.1): wallets, double-entry ledger, bill payments, withdrawals, gateways, fee rules. */

export const ledgerAccounts = pgTable(
  'ledger_accounts',
  {
    id: id(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    type: text('type').notNull(),
    currency: text('currency').notNull(),
    ownerType: text('owner_type').notNull().default('platform'),
    ownerId: ref('owner_id'),
    isSystem: boolean('is_system').notNull().default(false),
    ...timestamps(),
  },
  (t) => [uniqueIndex('ledger_accounts_code_uq').on(t.code, t.currency), index('ledger_accounts_owner_idx').on(t.ownerType, t.ownerId)],
);

export const wallets = pgTable(
  'wallets',
  {
    id: id(),
    walletCode: text('wallet_code').notNull(),
    userId: ref('user_id').notNull(),
    kind: text('kind').notNull(),
    currency: text('currency').notNull(),
    balanceMinor: money('balance_minor').notNull().default(sql`0`),
    status: text('status').notNull().default('active'),
    frozenAt: ts('frozen_at'),
    freezeReason: text('freeze_reason'),
    lastActivityAt: ts('last_activity_at'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('wallets_code_uq').on(t.walletCode),
    uniqueIndex('wallets_user_kind_currency_uq').on(t.userId, t.kind, t.currency),
    index('wallets_user_idx').on(t.userId),
    index('wallets_status_idx').on(t.status),
    check('wallets_coin_non_negative', sql`${t.kind} <> 'coin' OR ${t.balanceMinor} >= 0`),
    check('wallets_kind_valid', sql`${t.kind} IN ('cash', 'coin')`),
  ],
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: id(),
    journalId: uuid('journal_id').notNull(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: 'restrict' }),
    walletId: uuid('wallet_id').references(() => wallets.id, { onDelete: 'restrict' }),
    amountMinor: money('amount_minor').notNull(),
    currency: text('currency').notNull(),
    reference: text('reference'),
    memo: text('memo'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('ledger_entries_journal_idx').on(t.journalId),
    index('ledger_entries_account_idx').on(t.accountId),
    index('ledger_entries_wallet_idx').on(t.walletId),
  ],
);

export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    id: id(),
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.id, { onDelete: 'restrict' }),
    journalId: uuid('journal_id'),
    type: text('type').notNull(),
    amountMinor: money('amount_minor').notNull(),
    currency: text('currency').notNull(),
    status: text('status').notNull().default('completed'),
    reference: text('reference'),
    idempotencyKey: text('idempotency_key'),
    counterpartyWalletId: ref('counterparty_wallet_id'),
    description: text('description'),
    balanceAfterMinor: money('balance_after_minor'),
    metadata: json('metadata'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('wallet_transactions_reference_uq').on(t.reference),
    uniqueIndex('wallet_transactions_idempotency_uq').on(t.idempotencyKey),
    index('wallet_transactions_wallet_idx').on(t.walletId, t.createdAt),
    index('wallet_transactions_type_idx').on(t.type, t.status),
    index('wallet_transactions_created_idx').on(t.createdAt),
  ],
);

export const holds = pgTable(
  'holds',
  {
    id: id(),
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.id, { onDelete: 'restrict' }),
    amountMinor: money('amount_minor').notNull(),
    currency: text('currency').notNull(),
    status: text('status').notNull().default('held'),
    referenceType: text('reference_type').notNull(),
    referenceId: uuid('reference_id').notNull(),
    idempotencyKey: text('idempotency_key'),
    expiresAt: ts('expires_at'),
    capturedAt: ts('captured_at'),
    releasedAt: ts('released_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('holds_reference_uq').on(t.walletId, t.referenceType, t.referenceId),
    uniqueIndex('holds_idempotency_uq').on(t.idempotencyKey),
    index('holds_status_idx').on(t.status, t.expiresAt),
  ],
);

export const billPayments = pgTable(
  'bill_payments',
  {
    id: id(),
    reference: text('reference').notNull(),
    userId: ref('user_id').notNull(),
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.id, { onDelete: 'restrict' }),
    service: text('service').notNull(),
    provider: text('provider').notNull(),
    product: text('product').notNull(),
    recipient: text('recipient').notNull(),
    amountMinor: money('amount_minor').notNull(),
    feeMinor: money('fee_minor').notNull().default(sql`0`),
    currency: text('currency').notNull().default('NGN'),
    status: text('status').notNull().default('pending'),
    providerReference: text('provider_reference'),
    providerResponse: json('provider_response'),
    receipt: json('receipt'),
    refundTransactionId: uuid('refund_transaction_id').references(() => walletTransactions.id, { onDelete: 'set null' }),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('bill_payments_reference_uq').on(t.reference),
    index('bill_payments_user_idx').on(t.userId),
    index('bill_payments_status_idx').on(t.status, t.createdAt),
    index('bill_payments_service_idx').on(t.service),
  ],
);

export const paymentGateways = pgTable(
  'payment_gateways',
  {
    id: id(),
    provider: text('provider').notNull(),
    displayName: text('display_name').notNull(),
    status: text('status').notNull().default('active'),
    mode: text('mode').notNull().default('test'),
    priority: integer('priority').notNull().default(100),
    routingWeight: integer('routing_weight').notNull().default(100),
    channels: json('channels'),
    feeConfig: json('fee_config'),
    secretRef: text('secret_ref'),
    lastCheckedAt: ts('last_checked_at'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('payment_gateways_provider_uq').on(t.provider)],
);

export const gatewayEvents = pgTable(
  'gateway_events',
  {
    id: id(),
    gatewayId: uuid('gateway_id')
      .notNull()
      .references(() => paymentGateways.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    providerEventId: text('provider_event_id'),
    payload: json('payload').notNull(),
    verified: boolean('verified').notNull().default(false),
    processedAt: ts('processed_at'),
    error: text('error'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('gateway_events_gateway_idx').on(t.gatewayId, t.createdAt), index('gateway_events_type_idx').on(t.eventType)],
);

export const withdrawals = pgTable(
  'withdrawals',
  {
    id: id(),
    reference: text('reference').notNull(),
    userId: ref('user_id').notNull(),
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.id, { onDelete: 'restrict' }),
    amountMinor: money('amount_minor').notNull(),
    feeMinor: money('fee_minor').notNull().default(sql`0`),
    currency: text('currency').notNull().default('NGN'),
    destination: json('destination').notNull(),
    kycTier: integer('kyc_tier'),
    pinVerified: boolean('pin_verified').notNull().default(false),
    status: text('status').notNull().default('pending_review'),
    reason: text('reason'),
    failureReason: text('failure_reason'),
    approvedBy: ref('approved_by'),
    processedBy: ref('processed_by'),
    requestedAt: ts('requested_at').notNull().defaultNow(),
    processedAt: ts('processed_at'),
    paidAt: ts('paid_at'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('withdrawals_reference_uq').on(t.reference),
    index('withdrawals_user_idx').on(t.userId),
    index('withdrawals_status_idx').on(t.status, t.createdAt),
    check('withdrawals_amount_positive', sql`${t.amountMinor} > 0`),
  ],
);

export const withdrawalEvents = pgTable(
  'withdrawal_events',
  {
    id: id(),
    withdrawalId: uuid('withdrawal_id')
      .notNull()
      .references(() => withdrawals.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    note: text('note'),
    actorId: ref('actor_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('withdrawal_events_withdrawal_idx').on(t.withdrawalId, t.createdAt)],
);

export const revenueDaily = pgTable(
  'revenue_daily',
  {
    id: id(),
    date: date('date').notNull(),
    source: text('source').notNull(),
    currency: text('currency').notNull().default('NGN'),
    grossMinor: money('gross_minor').notNull().default(sql`0`),
    feesMinor: money('fees_minor').notNull().default(sql`0`),
    netMinor: money('net_minor').notNull().default(sql`0`),
    volumeCount: integer('volume_count').notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex('revenue_daily_unique').on(t.date, t.source, t.currency), index('revenue_daily_date_idx').on(t.date)],
);

export const reconciliationRuns = pgTable(
  'reconciliation_runs',
  {
    id: id(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    status: text('status').notNull().default('running'),
    walletsChecked: integer('wallets_checked').notNull().default(0),
    mismatches: integer('mismatches').notNull().default(0),
    details: json('details'),
    startedAt: ts('started_at').notNull().defaultNow(),
    finishedAt: ts('finished_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('reconciliation_runs_status_idx').on(t.status, t.startedAt)],
);

export const feeRules = pgTable(
  'fee_rules',
  {
    id: id(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    coinAmount: money('coin_amount'),
    amountMinor: money('amount_minor'),
    ratePercent: numeric('rate_percent', { precision: 6, scale: 3 }),
    currency: text('currency').notNull().default('NGN'),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex('fee_rules_key_uq').on(t.key), index('fee_rules_category_idx').on(t.category)],
);
