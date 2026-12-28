import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { FinanceModule } from '../finance/finance.module.js';
import { DistributionController } from './api/distribution.controller.js';
import { LibraryController } from './api/library.controller.js';
import { DistributionService } from './application/distribution.service.js';
import { LibraryService } from './application/library.service.js';

/** Library module (build.md Phase 10): music library and distribution. */
@Module({
  imports: [PlatformModule, FinanceModule],
  controllers: [LibraryController, DistributionController],
  providers: [LibraryService, DistributionService],
  exports: [LibraryService, DistributionService],
})
export class LibraryModule {}
