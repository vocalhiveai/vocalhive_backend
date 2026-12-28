import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { PeopleController } from './api/people.controller.js';
import { PeopleCreatorsService } from './application/people-creators.service.js';
import { PeopleEventsService } from './application/people-events.service.js';
import { PeoplePayoutsService } from './application/people-payouts.service.js';
import { PeopleUsersService } from './application/people-users.service.js';

/** People & Access module (build.md Phase 8): mobile users, KYC, creators and creator payouts. */
@Module({
  imports: [PlatformModule],
  controllers: [PeopleController],
  providers: [PeopleEventsService, PeopleUsersService, PeopleCreatorsService, PeoplePayoutsService],
  exports: [PeopleUsersService],
})
export class PeopleModule {}
