import { Injectable } from '@nestjs/common';
import { FinanceLedgerService } from './finance-ledger.service.js';

@Injectable()
export class FinanceReconciliationService {
  constructor(private readonly ledger: FinanceLedgerService) {}

  runReconciliation() {
    return this.ledger.runCheck('reconciliation');
  }

  runLedgerCheck() {
    return this.ledger.runCheck('ledger_check');
  }
}
