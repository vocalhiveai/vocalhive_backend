import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { StudioController } from './api/studio.controller.js';
import { StudioCatalogService } from './application/studio-catalog.service.js';
import { StudioEventsService } from './application/studio-events.service.js';
import { StudioGenerationsService } from './application/studio-generations.service.js';
import { StudioVideosService } from './application/studio-videos.service.js';
import { MockStudioProviderAdapter, StudioProviderAdapter } from './infrastructure/studio-provider.adapter.js';

/** Studio module (build.md Phase 10): Vocal Studio providers, pricing, generations, voice profiles, quotas and music videos. */
@Module({
  imports: [PlatformModule, FinanceModule],
  controllers: [StudioController],
  providers: [
    StudioEventsService,
    StudioCatalogService,
    StudioGenerationsService,
    StudioVideosService,
    { provide: StudioProviderAdapter, useClass: MockStudioProviderAdapter },
  ],
  exports: [StudioGenerationsService, StudioVideosService],
})
export class StudioModule {}
