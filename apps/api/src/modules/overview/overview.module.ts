import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { OverviewController } from './api/overview.controller.js';
import { ActivityService } from './application/activity.service.js';
import { OverviewHealthService } from './application/overview-health.service.js';
import { OverviewService } from './application/overview.service.js';
import { OverviewRepository } from './infrastructure/overview.repository.js';

/**
 * Overview module (build.md Phase 7): dashboard aggregates, platform analytics,
 * real-time activity feed and system health checks.
 */
@Module({
  imports: [PlatformModule],
  controllers: [OverviewController],
  providers: [OverviewRepository, ActivityService, OverviewService, OverviewHealthService],
  exports: [ActivityService],
})
export class OverviewModule {}
