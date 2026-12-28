import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { ModerationController } from './api/moderation.controller.js';
import { ModerationEventsService } from './application/moderation-events.service.js';
import { ModerationService } from './application/moderation.service.js';

/** Moderation module (build.md Phase 10): queue, reports, actions, appeals and bulk decisions. */
@Module({
  imports: [PlatformModule],
  controllers: [ModerationController],
  providers: [ModerationEventsService, ModerationService],
  exports: [ModerationService],
})
export class ModerationModule {}
