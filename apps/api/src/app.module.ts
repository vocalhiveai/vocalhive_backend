import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { PlatformModule } from './platform/platform.module.js';
import { AllExceptionsFilter } from './platform/api/http-exception.filter.js';
import { IamModule } from './modules/iam/iam.module.js';
import { OverviewModule } from './modules/overview/overview.module.js';
import { PeopleModule } from './modules/people/people.module.js';
import { FinanceModule } from './modules/finance/finance.module.js';
import { SetupModule } from './modules/setup/setup.module.js';
import { StudioModule } from './modules/studio/studio.module.js';
import { LibraryModule } from './modules/library/library.module.js';
import { ModerationModule } from './modules/moderation/moderation.module.js';
import { MixhiveModule } from './modules/mixhive/mixhive.module.js';
import { EngagementModule } from './modules/engagement/engagement.module.js';
import { OperationsModule } from './modules/operations/operations.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { GovernanceModule } from './modules/governance/governance.module.js';

/**
 * Root module. Feature modules (people, finance, ...) are added in later phases
 * and import PlatformModule for the shared kernel services.
 */
@Module({
  imports: [PlatformModule, OverviewModule, PeopleModule, FinanceModule, StudioModule, LibraryModule,     ModerationModule,
    MixhiveModule,
    EngagementModule,
    OperationsModule,
    ReportsModule,
    GovernanceModule,
    IamModule, SetupModule],
  providers: [
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}
