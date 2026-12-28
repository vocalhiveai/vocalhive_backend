import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { IamModule } from '../iam/iam.module.js';
import { GovernanceController } from './api/governance.controller.js';
import { GovernanceService } from './application/governance.service.js';

/** Governance module (build.md Phase 14): settings, security center, monitoring and error logs. */
@Module({
  imports: [PlatformModule, IamModule],
  controllers: [GovernanceController],
  providers: [GovernanceService],
})
export class GovernanceModule {}
