import { z } from 'zod';

/** Finance and ledger contracts (build.md section 7.2 / Phase 9). */

export const FINANCE_WALLET_KINDS = ['cash', 'coin'] as const;
export const FINANCE_WALLET_FILTERS = ['active', 'frozen', 'zero-balance'] as const;
export const FINANCE_TRANSACTION_TYPES = [
  'credit',
  'debit',
  'transfer',
  'conversion',
  'bill',
  'withdrawal',
  'gift',
  'contest',
  'subscription',
  'refund',
  'adjustment',
] as const;
export const FINANCE_TRANSACTION_STATUSES = ['pending', 'completed', 'failed', 'reversed'] as const;
export const BILL_PAYMENT_SERVICES = [
  'airtime',
  'data',
  'electricity',
  'tv',
  'internet',
  'education',
  'betting',
  'gift_cards',
] as const;
export const BILL_PAYMENT_STATUSES = ['pending', 'processing', 'successful', 'failed', 'refunded'] as const;
export const WITHDRAWAL_STATUSES = [
  'pending_review',
  'approved',
  'processing',
  'paid',
  'rejected',
  'failed',
  'retrying',
] as const;
export const GATEWAY_STATUSES = ['active', 'disabled'] as const;
export const GATEWAY_MODES = ['live', 'test'] as const;

export type FinanceWalletKind = (typeof FINANCE_WALLET_KINDS)[number];
export type FinanceTransactionType = (typeof FINANCE_TRANSACTION_TYPES)[number];
export type BillPaymentService = (typeof BILL_PAYMENT_SERVICES)[number];
export type BillPaymentStatus = (typeof BILL_PAYMENT_STATUSES)[number];
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const searchSchema = z.string().trim().max(120).optional();
const uuidSchema = z.string().uuid();
const reasonSchema = z.object({ reason: z.string().trim().min(2).max(400) }).strict();

export const financeWalletQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    kind: z.enum(FINANCE_WALLET_KINDS).optional(),
    status: z.enum(FINANCE_WALLET_FILTERS).optional(),
  })
  .strict();

export const financeWalletParamsSchema = z
  .object({ id: z.string().trim().min(2).max(80) })
  .strict();

export const financeWalletCreateSchema = z
  .object({
    userId: uuidSchema,
    kind: z.enum(FINANCE_WALLET_KINDS),
    currency: z.string().trim().min(3).max(8).optional(),
  })
  .strict();

export const financeWalletReasonSchema = reasonSchema;

export const financeWalletAdjustSchema = z
  .object({
    direction: z.enum(['credit', 'debit']),
    amountMinor: z
      .union([z.string(), z.number()])
      .transform((value) => String(value).trim())
      .pipe(z.string().regex(/^[1-9]\d{0,17}$/, 'Enter a positive whole amount in minor units')),
    reason: z.string().trim().min(2).max(400),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .strict();

export const financeTransactionsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    type: z.enum(FINANCE_TRANSACTION_TYPES).optional(),
    status: z.enum(FINANCE_TRANSACTION_STATUSES).optional(),
    kind: z.enum(FINANCE_WALLET_KINDS).optional(),
  })
  .strict();

export const financeTransactionParamsSchema = z.object({ id: uuidSchema }).strict();

export const financeBillPaymentsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    service: z.enum(BILL_PAYMENT_SERVICES).optional(),
    status: z.enum(BILL_PAYMENT_STATUSES).optional(),
  })
  .strict();

export const financeBillPaymentParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const financeBillReasonSchema = reasonSchema;

export const financeWithdrawalsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(WITHDRAWAL_STATUSES).optional(),
  })
  .strict();

export const financeWithdrawalParamsSchema = z.object({ id: z.string().trim().min(2).max(80) }).strict();
export const financeWithdrawalReasonSchema = reasonSchema;

export const financeGatewayParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const financeGatewayEventParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const financeGatewayUpdateSchema = z
  .object({
    status: z.enum(GATEWAY_STATUSES).optional(),
    mode: z.enum(GATEWAY_MODES).optional(),
    priority: z.coerce.number().int().min(1).max(999).optional(),
    routingWeight: z.coerce.number().int().min(0).max(1000).optional(),
    reason: z.string().trim().min(2).max(400),
  })
  .strict();
export const financeGatewayReplaySchema = reasonSchema;
export const financeGatewayEventsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    gatewayId: z.string().uuid().optional(),
    eventType: z.string().trim().max(80).optional(),
    verified: z.enum(['true', 'false']).optional(),
  })
  .strict();

export const financeRevenueQuerySchema = z
  .object({
    range: z.coerce.number().int().min(7).max(90).default(30),
  })
  .strict();

export const financeReconciliationQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
  })
  .strict();

export type FinanceWalletQuery = z.infer<typeof financeWalletQuerySchema>;
export type FinanceWalletCreate = z.infer<typeof financeWalletCreateSchema>;
export type FinanceWalletAdjust = z.infer<typeof financeWalletAdjustSchema>;
export type FinanceTransactionsQuery = z.infer<typeof financeTransactionsQuerySchema>;
export type FinanceBillPaymentsQuery = z.infer<typeof financeBillPaymentsQuerySchema>;
export type FinanceWithdrawalsQuery = z.infer<typeof financeWithdrawalsQuerySchema>;
export type FinanceGatewayUpdate = z.infer<typeof financeGatewayUpdateSchema>;
export type FinanceGatewayEventsQuery = z.infer<typeof financeGatewayEventsQuerySchema>;
export type FinanceRevenueQuery = z.infer<typeof financeRevenueQuerySchema>;
export type FinanceReconciliationQuery = z.infer<typeof financeReconciliationQuerySchema>;

export interface FinanceWalletListItem {
  id: string;
  walletCode: string;
  userId: string;
  userName: string;
  userHandle: string;
  userEmail: string | null;
  kind: FinanceWalletKind;
  currency: string;
  balanceMinor: string;
  status: string;
  freezeReason: string | null;
  lastActivityAt: string | null;
  createdAt: string;
  isSample: boolean;
}

export interface FinanceWalletDetail {
  wallet: FinanceWalletListItem;
  user: {
    id: string;
    fullName: string;
    handle: string;
    email: string | null;
    phone: string | null;
    status: string;
    kycTier: number;
  };
  balances: Array<{
    id: string;
    walletCode: string;
    kind: FinanceWalletKind;
    currency: string;
    balanceMinor: string;
    status: string;
  }>;
  journals: Array<{
    journalId: string;
    reference: string | null;
    memo: string | null;
    createdAt: string;
    entries: Array<{
      id: string;
      accountCode: string;
      accountName: string;
      accountType: string;
      walletId: string | null;
      amountMinor: string;
      currency: string;
    }>;
  }>;
  holds: Array<{
    id: string;
    amountMinor: string;
    currency: string;
    status: string;
    referenceType: string;
    referenceId: string;
    expiresAt: string | null;
    createdAt: string;
  }>;
  transactions: FinanceTransactionListItem[];
  billPayments: FinanceBillPaymentListItem[];
  withdrawals: FinanceWithdrawalListItem[];
  auditTrail: Array<{ id: string; action: string; actorEmail: string | null; createdAt: string }>;
}

export interface FinanceTransactionListItem {
  id: string;
  walletId: string;
  walletCode: string;
  userId: string;
  userName: string;
  userHandle: string;
  walletKind: FinanceWalletKind;
  type: string;
  amountMinor: string;
  currency: string;
  status: string;
  reference: string | null;
  idempotencyKey: string | null;
  description: string | null;
  balanceAfterMinor: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface FinanceTransactionDetail extends FinanceTransactionListItem {
  ledgerEntries: Array<{
    id: string;
    journalId: string;
    accountCode: string;
    accountName: string;
    amountMinor: string;
    currency: string;
    memo: string | null;
  }>;
}

export interface FinanceBillPaymentListItem {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userHandle: string;
  walletCode: string;
  service: string;
  provider: string;
  product: string;
  recipient: string;
  amountMinor: string;
  feeMinor: string;
  currency: string;
  status: string;
  providerReference: string | null;
  providerResponse: Record<string, unknown> | null;
  receipt: Record<string, unknown> | null;
  refundTransactionId: string | null;
  createdAt: string;
  updatedAt: string;
  isSample: boolean;
}

export interface FinanceWithdrawalListItem {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userHandle: string;
  walletId: string;
  walletCode: string;
  amountMinor: string;
  feeMinor: string;
  currency: string;
  destination: Record<string, unknown> | null;
  kycTier: number | null;
  pinVerified: boolean;
  status: string;
  reason: string | null;
  failureReason: string | null;
  requestedAt: string;
  processedAt: string | null;
  paidAt: string | null;
  isSample: boolean;
  events?: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    actorId: string | null;
    createdAt: string;
  }>;
}

export interface FinanceGatewayItem {
  id: string;
  provider: string;
  displayName: string;
  status: string;
  mode: string;
  priority: number;
  routingWeight: number;
  channels: string[];
  feeConfig: Record<string, unknown> | null;
  maskedKey: string | null;
  secretConfigured: boolean;
  lastCheckedAt: string | null;
  successRate: number;
  feesPercent: number;
  feeFixedMinor: string;
}

export interface FinanceGatewayEventItem {
  id: string;
  gatewayId: string;
  gatewayName: string;
  provider: string;
  eventType: string;
  providerEventId: string | null;
  payload: Record<string, unknown>;
  verified: boolean;
  processedAt: string | null;
  error: string | null;
  createdAt: string;
}

export interface FinanceWalletRevenue {
  kpis: {
    walletFeesMinor: string;
    conversionFeesMinor: string;
    withdrawalFeesMinor: string;
    billMarginsMinor: string;
    studioCoinRevenueMinor: string;
    totalRevenueMinor: string;
  };
  revenueBySource: Array<{ source: string; label: string; amountMinor: string; volumeCount: number }>;
  daily: Array<{ date: string; amountMinor: string; volumeCount: number }>;
  reconciliation?: {
    lastRunAt: string | null;
    status: string | null;
    mismatches: number;
    walletsChecked: number;
  };
}

export interface FinanceBillRevenue {
  kpis: {
    billRevenueMinor: string;
    providerMarginMinor: string;
    volumeCount: number;
    grossValueMinor: string;
    successRate: number;
  };
  daily: Array<{ date: string; revenueMinor: string; marginMinor: string; volumeCount: number; grossMinor: string }>;
  providerMargins: Array<{
    provider: string;
    billCount: number;
    grossMinor: string;
    revenueMinor: string;
    marginMinor: string;
    successRate: number;
  }>;
  topServices: Array<{ service: string; billCount: number; amountMinor: string; revenueMinor: string }>;
}
