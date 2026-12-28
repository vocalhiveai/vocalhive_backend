import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  financeBillPaymentParamsSchema,
  financeBillPaymentsQuerySchema,
  financeBillReasonSchema,
  financeGatewayEventParamsSchema,
  financeGatewayEventsQuerySchema,
  financeGatewayParamsSchema,
  financeGatewayReplaySchema,
  financeGatewayUpdateSchema,
  financeReconciliationQuerySchema,
  financeRevenueQuerySchema,
  financeTransactionParamsSchema,
  financeTransactionsQuerySchema,
  financeWalletAdjustSchema,
  financeWalletCreateSchema,
  financeWalletParamsSchema,
  financeWalletQuerySchema,
  financeWalletReasonSchema,
  financeWithdrawalParamsSchema,
  financeWithdrawalReasonSchema,
  financeWithdrawalsQuerySchema,
  type FinanceBillPaymentsQuery,
  type FinanceGatewayEventsQuery,
  type FinanceGatewayUpdate,
  type FinanceReconciliationQuery,
  type FinanceRevenueQuery,
  type FinanceTransactionsQuery,
  type FinanceWalletAdjust,
  type FinanceWalletCreate,
  type FinanceWalletQuery,
  type FinanceWithdrawalsQuery,
} from '@vocalhive/contracts';
import {
  AuditAction,
  RequirePermission,
  RequireStepUp,
  requestContext,
  type RequestActor,
} from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { FinanceBillsService } from '../application/finance-bills.service.js';
import { FinanceGatewaysService } from '../application/finance-gateways.service.js';
import { FinanceReconciliationService } from '../application/finance-reconciliation.service.js';
import { FinanceRevenueService } from '../application/finance-revenue.service.js';
import { FinanceTransactionsService } from '../application/finance-transactions.service.js';
import { FinanceWalletsService } from '../application/finance-wallets.service.js';
import { FinanceWithdrawalsService } from '../application/finance-withdrawals.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('Finance')
@Controller('api/v1/admin/finance')
export class FinanceController {
  constructor(
    private readonly wallets: FinanceWalletsService,
    private readonly transactions: FinanceTransactionsService,
    private readonly bills: FinanceBillsService,
    private readonly withdrawals: FinanceWithdrawalsService,
    private readonly gateways: FinanceGatewaysService,
    private readonly revenue: FinanceRevenueService,
    private readonly reconciliation: FinanceReconciliationService,
  ) {}

  @Get('wallets/overview')
  @RequirePermission('finance.wallets.view')
  @ApiOperation({ summary: 'Wallet overview KPIs and per-product totals, flows and fees' })
  async walletOverview() {
    return { data: await this.wallets.overview() };
  }

  @Get('wallets/users')
  @RequirePermission('finance.wallets.manage')
  @ApiOperation({ summary: 'User options for creating a wallet' })
  async walletUsers() {
    return { data: await this.wallets.listUsers() };
  }

  @Get('wallets')
  @RequirePermission('finance.wallets.view')
  @ApiOperation({ summary: 'List cash or coin wallets with status filters and counters' })
  async listWallets(@Query(new ZodValidationPipe(financeWalletQuerySchema)) query: FinanceWalletQuery) {
    const result = await this.wallets.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('wallets')
  @RequirePermission('finance.wallets.manage')
  @AuditAction({ action: 'finance.wallets.create', module: 'finance', targetType: 'wallet' })
  @ApiOperation({ summary: 'Create a cash or coin wallet for a user' })
  async createWallet(@Body(new ZodValidationPipe(financeWalletCreateSchema)) body: FinanceWalletCreate) {
    return { data: await this.wallets.create(body), meta: undefined };
  }

  @Get('wallets/:id')
  @RequirePermission('finance.wallets.view')
  @ApiOperation({ summary: 'Wallet detail with ledger pairs, holds, transactions, bills, withdrawals and audit trail' })
  async getWallet(@Param(new ZodValidationPipe(financeWalletParamsSchema)) params: { id: string }) {
    return { data: await this.wallets.detail(params.id) };
  }

  @Post('wallets/:id/freeze')
  @HttpCode(200)
  @RequirePermission('finance.wallets.manage')
  @AuditAction({ action: 'finance.wallets.freeze', module: 'finance', targetType: 'wallet', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Freeze a wallet with a reason' })
  async freezeWallet(
    @Param(new ZodValidationPipe(financeWalletParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeWalletReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.wallets.freeze(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    (request.params as Record<string, string>).id = result.wallet.id;
    return { data: result.wallet };
  }

  @Post('wallets/:id/unfreeze')
  @HttpCode(200)
  @RequirePermission('finance.wallets.manage')
  @AuditAction({ action: 'finance.wallets.unfreeze', module: 'finance', targetType: 'wallet', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Unfreeze a wallet with a reason' })
  async unfreezeWallet(
    @Param(new ZodValidationPipe(financeWalletParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeWalletReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.wallets.unfreeze(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    (request.params as Record<string, string>).id = result.wallet.id;
    return { data: result.wallet };
  }

  @Post('wallets/:id/adjust')
  @HttpCode(200)
  @RequirePermission('finance.wallets.adjust')
  @RequireStepUp()
  @AuditAction({ action: 'finance.wallets.adjust', module: 'finance', targetType: 'wallet', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Credit or debit a wallet with reason, step-up auth and a balanced journal' })
  async adjustWallet(
    @Param(new ZodValidationPipe(financeWalletParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeWalletAdjustSchema)) body: FinanceWalletAdjust,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.wallets.adjust(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    (request.params as Record<string, string>).id = result.id;
    return { data: result };
  }

  @Get('transactions')
  @RequirePermission('finance.wallets.view')
  @ApiOperation({ summary: 'Unified wallet transaction explorer with filters and search' })
  async listTransactions(
    @Query(new ZodValidationPipe(financeTransactionsQuerySchema)) query: FinanceTransactionsQuery,
  ) {
    const result = await this.transactions.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('transactions/:id')
  @RequirePermission('finance.wallets.view')
  @ApiOperation({ summary: 'Transaction detail with ledger rows and idempotency key' })
  async getTransaction(
    @Param(new ZodValidationPipe(financeTransactionParamsSchema)) params: { id: string },
  ) {
    return { data: await this.transactions.detail(params.id) };
  }

  @Get('bill-payments')
  @RequirePermission('finance.bill_payments.view')
  @ApiOperation({ summary: 'List bill payments with service and status filters and counters' })
  async listBills(@Query(new ZodValidationPipe(financeBillPaymentsQuerySchema)) query: FinanceBillPaymentsQuery) {
    const result = await this.bills.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('bill-payments/catalogue')
  @RequirePermission('finance.bill_payments.view')
  @ApiOperation({ summary: 'Bill payment provider and product catalogue' })
  async billCatalogue() {
    return { data: await this.bills.catalogue() };
  }

  @Get('bill-payments/:id')
  @RequirePermission('finance.bill_payments.view')
  @ApiOperation({ summary: 'Bill payment detail with recipient, token or receipt and provider response' })
  async getBill(@Param(new ZodValidationPipe(financeBillPaymentParamsSchema)) params: { id: string }) {
    return { data: await this.bills.detail(params.id) };
  }

  @Post('bill-payments/:id/retry')
  @HttpCode(200)
  @RequirePermission('finance.bill_payments.manage')
  @AuditAction({ action: 'finance.bill_payments.retry', module: 'finance', targetType: 'bill_payment', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Retry the provider query for a pending or failed bill' })
  async retryBill(
    @Param(new ZodValidationPipe(financeBillPaymentParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeBillReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.bills.retry(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.bill };
  }

  @Post('bill-payments/:id/resolve')
  @HttpCode(200)
  @RequirePermission('finance.bill_payments.manage')
  @AuditAction({ action: 'finance.bill_payments.resolve', module: 'finance', targetType: 'bill_payment', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Mark a pending or processing bill as successful' })
  async resolveBill(
    @Param(new ZodValidationPipe(financeBillPaymentParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeBillReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.bills.resolve(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.bill };
  }

  @Post('bill-payments/:id/refund')
  @HttpCode(200)
  @RequirePermission('finance.bill_payments.manage')
  @RequireStepUp()
  @AuditAction({ action: 'finance.bill_payments.refund', module: 'finance', targetType: 'bill_payment', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Refund a failed bill through a wallet reversal journal (needs step-up)' })
  async refundBill(
    @Param(new ZodValidationPipe(financeBillPaymentParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeBillReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.bills.refund(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.bill };
  }

  @Get('withdrawals')
  @RequirePermission('finance.withdrawals.view')
  @ApiOperation({ summary: 'List withdrawals with status filters and counters' })
  async listWithdrawals(
    @Query(new ZodValidationPipe(financeWithdrawalsQuerySchema)) query: FinanceWithdrawalsQuery,
  ) {
    const result = await this.withdrawals.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('withdrawals/:id')
  @RequirePermission('finance.withdrawals.view')
  @ApiOperation({ summary: 'Withdrawal detail with status timeline' })
  async getWithdrawal(@Param(new ZodValidationPipe(financeWithdrawalParamsSchema)) params: { id: string }) {
    return { data: await this.withdrawals.detail(params.id) };
  }

  @Post('withdrawals/:id/approve')
  @HttpCode(200)
  @RequirePermission('finance.withdrawals.approve')
  @RequireStepUp()
  @AuditAction({ action: 'finance.withdrawals.approve', module: 'finance', targetType: 'withdrawal', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Approve a pending withdrawal (needs step-up and reason)' })
  async approveWithdrawal(
    @Param(new ZodValidationPipe(financeWithdrawalParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeWithdrawalReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.withdrawals.approve(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    (request.params as Record<string, string>).id = result.withdrawal.id;
    return { data: result.withdrawal };
  }

  @Post('withdrawals/:id/reject')
  @HttpCode(200)
  @RequirePermission('finance.withdrawals.approve')
  @RequireStepUp()
  @AuditAction({ action: 'finance.withdrawals.reject', module: 'finance', targetType: 'withdrawal', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Reject a pending or approved withdrawal (needs step-up and reason)' })
  async rejectWithdrawal(
    @Param(new ZodValidationPipe(financeWithdrawalParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeWithdrawalReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.withdrawals.reject(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    (request.params as Record<string, string>).id = result.withdrawal.id;
    return { data: result.withdrawal };
  }

  @Post('withdrawals/:id/process')
  @HttpCode(200)
  @RequirePermission('finance.withdrawals.approve')
  @RequireStepUp()
  @AuditAction({ action: 'finance.withdrawals.process', module: 'finance', targetType: 'withdrawal', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Process an approved withdrawal and debit the wallet (needs step-up and reason)' })
  async processWithdrawal(
    @Param(new ZodValidationPipe(financeWithdrawalParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeWithdrawalReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.withdrawals.process(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    (request.params as Record<string, string>).id = result.withdrawal.id;
    return { data: result.withdrawal };
  }

  @Post('withdrawals/:id/pay')
  @HttpCode(200)
  @RequirePermission('finance.withdrawals.approve')
  @RequireStepUp()
  @AuditAction({ action: 'finance.withdrawals.pay', module: 'finance', targetType: 'withdrawal', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Mark a processing or retrying withdrawal as paid (needs step-up and reason)' })
  async payWithdrawal(
    @Param(new ZodValidationPipe(financeWithdrawalParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeWithdrawalReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.withdrawals.pay(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    (request.params as Record<string, string>).id = result.withdrawal.id;
    return { data: result.withdrawal };
  }

  @Post('withdrawals/:id/fail')
  @HttpCode(200)
  @RequirePermission('finance.withdrawals.approve')
  @RequireStepUp()
  @AuditAction({ action: 'finance.withdrawals.fail', module: 'finance', targetType: 'withdrawal', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Mark a processing withdrawal as failed (needs step-up and reason)' })
  async failWithdrawal(
    @Param(new ZodValidationPipe(financeWithdrawalParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeWithdrawalReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.withdrawals.fail(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    (request.params as Record<string, string>).id = result.withdrawal.id;
    return { data: result.withdrawal };
  }

  @Post('withdrawals/:id/retry')
  @HttpCode(200)
  @RequirePermission('finance.withdrawals.approve')
  @RequireStepUp()
  @AuditAction({ action: 'finance.withdrawals.retry', module: 'finance', targetType: 'withdrawal', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Retry a failed withdrawal (needs step-up and reason)' })
  async retryWithdrawal(
    @Param(new ZodValidationPipe(financeWithdrawalParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeWithdrawalReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.withdrawals.retry(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    (request.params as Record<string, string>).id = result.withdrawal.id;
    return { data: result.withdrawal };
  }

  @Get('gateways')
  @RequirePermission('finance.gateways.view')
  @ApiOperation({ summary: 'Payment gateway providers with masked keys, fees, channels and routing weights' })
  async listGateways() {
    return { data: await this.gateways.list() };
  }

  @Patch('gateways/:id')
  @RequirePermission('finance.gateways.manage')
  @RequireStepUp()
  @AuditAction({ action: 'finance.gateways.update', module: 'finance', targetType: 'payment_gateway', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Enable, disable or change routing for a gateway (needs step-up)' })
  async updateGateway(
    @Param(new ZodValidationPipe(financeGatewayParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeGatewayUpdateSchema)) body: FinanceGatewayUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.gateways.update(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.gateway };
  }

  @Post('gateways/:id/test')
  @HttpCode(200)
  @RequirePermission('finance.gateways.manage')
  @AuditAction({ action: 'finance.gateways.test', module: 'finance', targetType: 'payment_gateway', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Test a payment gateway connection' })
  async testGateway(
    @Param(new ZodValidationPipe(financeGatewayParamsSchema)) params: { id: string },
    @Req() request: FastifyRequest,
  ) {
    return { data: await this.gateways.testConnection(actorOf(request), params.id) };
  }

  @Get('gateway-events')
  @RequirePermission('finance.gateways.view')
  @ApiOperation({ summary: 'Webhook event log with verification state and payloads' })
  async listGatewayEvents(
    @Query(new ZodValidationPipe(financeGatewayEventsQuerySchema)) query: FinanceGatewayEventsQuery,
  ) {
    const result = await this.gateways.events(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('gateway-events/:id/verify')
  @HttpCode(200)
  @RequirePermission('finance.gateways.manage')
  @AuditAction({ action: 'finance.gateway_events.verify', module: 'finance', targetType: 'gateway_event', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Mark a webhook event as verified' })
  async verifyGatewayEvent(
    @Param(new ZodValidationPipe(financeGatewayEventParamsSchema)) params: { id: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.gateways.verify(actorOf(request), params.id);
    requestContext(request).auditBefore = result.before;
    return { data: result.event };
  }

  @Post('gateway-events/:id/replay')
  @HttpCode(200)
  @RequirePermission('finance.gateways.manage')
  @RequireStepUp()
  @AuditAction({ action: 'finance.gateway_events.replay', module: 'finance', targetType: 'gateway_event', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Replay a webhook event (needs step-up and reason)' })
  async replayGatewayEvent(
    @Param(new ZodValidationPipe(financeGatewayEventParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(financeGatewayReplaySchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.gateways.replay(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.event };
  }

  @Get('revenue/wallets')
  @RequirePermission('finance.revenue.view')
  @ApiOperation({ summary: 'Wallet revenue KPIs, sources and daily trend' })
  async walletRevenue(@Query(new ZodValidationPipe(financeRevenueQuerySchema)) query: FinanceRevenueQuery) {
    return { data: await this.revenue.walletRevenue(query.range) };
  }

  @Get('revenue/bill-payments')
  @RequirePermission('finance.revenue.view')
  @ApiOperation({ summary: 'Bill payment revenue KPIs, daily revenue, provider margins and top services' })
  async billRevenue(@Query(new ZodValidationPipe(financeRevenueQuerySchema)) query: FinanceRevenueQuery) {
    return { data: await this.revenue.billRevenue(query.range) };
  }

  @Get('fee-rules')
  @RequirePermission('finance.revenue.view')
  @ApiOperation({ summary: 'Finance fee rules and margins' })
  async feeRules() {
    return { data: await this.revenue.listFeeRules() };
  }

  @Get('reconciliation')
  @RequirePermission('finance.revenue.view')
  @ApiOperation({ summary: 'Reconciliation and ledger-check run history' })
  async reconciliationRuns(
    @Query(new ZodValidationPipe(financeReconciliationQuerySchema)) query: FinanceReconciliationQuery,
  ) {
    const result = await this.revenue.listReconciliation(query.page, query.pageSize);
    return { data: result.items, meta: result.meta };
  }

  @Post('reconciliation/run')
  @HttpCode(200)
  @RequirePermission('finance.revenue.view')
  @AuditAction({ action: 'finance.reconciliation.run', module: 'finance', targetType: 'reconciliation_run' })
  @ApiOperation({ summary: 'Run wallet and ledger reconciliation now' })
  async runReconciliation() {
    const result = await this.reconciliation.runReconciliation();
    return { data: result };
  }

  @Post('ledger-check/run')
  @HttpCode(200)
  @RequirePermission('finance.revenue.view')
  @AuditAction({ action: 'finance.ledger_check.run', module: 'finance', targetType: 'reconciliation_run' })
  @ApiOperation({ summary: 'Run ledger invariant checks now' })
  async runLedgerCheck() {
    const result = await this.reconciliation.runLedgerCheck();
    return { data: result };
  }
}
