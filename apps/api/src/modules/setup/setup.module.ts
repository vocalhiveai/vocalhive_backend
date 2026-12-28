import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { IamModule } from '../iam/iam.module.js';
import { SetupController } from './api/setup.controller.js';
import { SetupService } from './application/setup.service.js';

@Module({
  imports: [PlatformModule, IamModule],
  controllers: [SetupController],
  providers: [SetupService],
})
export class SetupModule {}
