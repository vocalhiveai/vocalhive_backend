import { Module } from '@nestjs/common';
import { FinanceModule } from '../finance/finance.module.js';
import { PlatformModule } from '../../platform/platform.module.js';
import { MixhiveController } from './api/mixhive.controller.js';
import { MixhiveAcademyService } from './application/mixhive-academy.service.js';
import { MixhiveBattlesService } from './application/mixhive-battles.service.js';
import { MixhiveBookingsService } from './application/mixhive-bookings.service.js';
import { MixhiveBusinessRescueService } from './application/mixhive-business-rescue.service.js';
import { MixhiveCatalogService } from './application/mixhive-catalog.service.js';
import { MixhiveDjsService } from './application/mixhive-djs.service.js';
import { MixhiveEventsService } from './application/mixhive-events.service.js';
import { MixhiveMarketplaceService } from './application/mixhive-marketplace.service.js';
import { MixhiveShowsService } from './application/mixhive-shows.service.js';

/** Mixhive module (build.md Phase 11): DJs, bookings, shows, battles, academy, marketplace, business, rescue. */
@Module({
  imports: [PlatformModule, FinanceModule],
  controllers: [MixhiveController],
  providers: [
    MixhiveEventsService,
    MixhiveCatalogService,
    MixhiveDjsService,
    MixhiveBookingsService,
    MixhiveShowsService,
    MixhiveBattlesService,
    MixhiveAcademyService,
    MixhiveMarketplaceService,
    MixhiveBusinessRescueService,
  ],
})
export class MixhiveModule {}
