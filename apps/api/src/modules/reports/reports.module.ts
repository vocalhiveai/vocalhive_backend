import { Module } from '@nestjs/common';
import { PlatformModule } from '../../platform/platform.module.js';
import { ReportsController } from './api/reports.controller.js';
import { ReportsService } from './application/reports.service.js';

/** Reports module (build.md Phase 13): 11 reports, exports and scheduled email. */
@Module({
  imports: [PlatformModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
