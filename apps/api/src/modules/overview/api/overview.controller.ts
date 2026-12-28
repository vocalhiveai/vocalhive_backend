import { Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  activityQuerySchema,
  analyticsQuerySchema,
  type ActivityQuery,
  type AnalyticsQuery,
} from '@vocalhive/contracts';
import { AuditAction, RequirePermission } from '../../../platform/api/auth-metadata.js';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { ActivityService } from '../application/activity.service.js';
import { OverviewHealthService } from '../application/overview-health.service.js';
import { OverviewService } from '../application/overview.service.js';

@ApiTags('Overview')
@Controller('api/v1/admin/overview')
export class OverviewController {
  constructor(
    private readonly overview: OverviewService,
    private readonly activity: ActivityService,
    private readonly health: OverviewHealthService,
  ) {}

  @Get('dashboard')
  @RequirePermission('overview.dashboard.view')
  @ApiOperation({ summary: 'Dashboard KPIs, revenue and growth charts, live feed and pending actions' })
  async dashboard() {
    return { data: await this.overview.dashboard() };
  }

  @Get('analytics')
  @RequirePermission('overview.analytics.view')
  @ApiOperation({ summary: 'Platform analytics for a date range with optional previous-period compare' })
  async analytics(@Query(new ZodValidationPipe(analyticsQuerySchema)) query: AnalyticsQuery) {
    return { data: await this.overview.analytics(query) };
  }

  @Get('activity')
  @RequirePermission('overview.activity.view')
  @ApiOperation({ summary: 'Activity feed history with filters and live counters' })
  async activityFeed(@Query(new ZodValidationPipe(activityQuerySchema)) query: ActivityQuery) {
    const result = await this.activity.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('health')
  @RequirePermission('overview.health.view')
  @ApiOperation({ summary: 'Service health cards, 30-day uptime, response times and incidents' })
  async systemHealth() {
    return { data: await this.health.overview() };
  }

  @Post('health/run')
  @HttpCode(200)
  @RequirePermission('overview.health.view')
  @AuditAction({ action: 'overview.health.run', module: 'overview', targetType: 'system_check' })
  @ApiOperation({ summary: 'Run all health checks now, store the results and return the fresh snapshot' })
  async runHealthChecks() {
    return { data: await this.health.runChecks() };
  }
}
