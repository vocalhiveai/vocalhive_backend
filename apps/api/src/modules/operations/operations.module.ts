import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { OperationsController } from './api/operations.controller.js';
import { OperationsDisputesService } from './application/operations-disputes.service.js';
import { OperationsEventsService } from './application/operations-events.service.js';
import { OperationsNotificationsService } from './application/operations-notifications.service.js';
import { OperationsSubscriptionsService } from './application/operations-subscriptions.service.js';
import { OperationsSupportService } from './application/operations-support.service.js';

/** Operations module (build.md Phase 13): subscriptions, notifications, support and disputes. */
@Module({
  imports: [PlatformModule, FinanceModule],
  controllers: [OperationsController],
  providers: [
    OperationsEventsService,
    OperationsSubscriptionsService,
    OperationsNotificationsService,
    OperationsSupportService,
    OperationsDisputesService,
  ],
})
export class OperationsModule {}
