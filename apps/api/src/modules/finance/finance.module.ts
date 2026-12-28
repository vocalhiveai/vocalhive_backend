import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { FinanceController } from './api/finance.controller.js';
import { FinanceBillsService } from './application/finance-bills.service.js';
import { FinanceEventsService } from './application/finance-events.service.js';
import { FinanceGatewaysService } from './application/finance-gateways.service.js';
import { FinanceLedgerService } from './application/finance-ledger.service.js';
import { FinanceReconciliationService } from './application/finance-reconciliation.service.js';
import { FinanceRevenueService } from './application/finance-revenue.service.js';
import { FinanceTransactionsService } from './application/finance-transactions.service.js';
import { FinanceWalletsService } from './application/finance-wallets.service.js';
import { FinanceWithdrawalsService } from './application/finance-withdrawals.service.js';

/** Finance module (build.md Phase 9): ledger, wallets, bills, withdrawals, gateways and revenue. */
@Module({
  imports: [PlatformModule],
  controllers: [FinanceController],
  providers: [
    FinanceEventsService,
    FinanceLedgerService,
    FinanceWalletsService,
    FinanceTransactionsService,
    FinanceBillsService,
    FinanceWithdrawalsService,
    FinanceGatewaysService,
    FinanceRevenueService,
    FinanceReconciliationService,
  ],
  exports: [FinanceLedgerService, FinanceWalletsService, FinanceRevenueService],
})
export class FinanceModule {}
