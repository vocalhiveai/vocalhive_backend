import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { PlatformModule } from '../../platform/platform.module.js';
import { EngagementController } from './api/engagement.controller.js';
import { EngagementContestsService } from './application/engagement-contests.service.js';
import { EngagementEventsService } from './application/engagement-events.service.js';
import { EngagementGiftsService } from './application/engagement-gifts.service.js';
import { EngagementJudgesService } from './application/engagement-judges.service.js';
import { EngagementLivestreamsService } from './application/engagement-livestreams.service.js';
import { EngagementMessagingService } from './application/engagement-messaging.service.js';

/** Engagement module (build.md Phase 12): gifts, livestreams, messaging, VR contests and judges. */
@Module({
  imports: [PlatformModule, FinanceModule],
  controllers: [EngagementController],
  providers: [
    EngagementEventsService,
    EngagementGiftsService,
    EngagementLivestreamsService,
    EngagementMessagingService,
    EngagementContestsService,
    EngagementJudgesService,
  ],
})
export class EngagementModule {}
