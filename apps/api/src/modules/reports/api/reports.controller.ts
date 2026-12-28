import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  reportExportCreateSchema,
  reportExportParamsSchema,
  reportExportsListSchema,
  reportKeyParamsSchema,
  reportQuerySchema,
  reportScheduleCreateSchema,
  reportScheduleParamsSchema,
  reportSchedulesListSchema,
  reportScheduleUpdateSchema,
  type ReportExportCreate,
  type ReportKey,
  type ReportScheduleCreate,
  type ReportScheduleUpdate,
} from '@vocalhive/contracts';
import { AuditAction, RequirePermission, requestContext, type RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { ReportsService } from '../application/reports.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('Reports')
@Controller('api/v1/admin/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('definitions')
  @RequirePermission('platform.reports.view')
  async definitions() {
    return { data: await this.reports.definitions() };
  }

  @Get('exports')
  @RequirePermission('platform.reports.view')
  async listExports(
    @Query(new ZodValidationPipe(reportExportsListSchema))
    query: { page: number; pageSize: number; reportKey?: ReportKey; status?: string },
  ) {
    const result = await this.reports.listExports(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('exports/:id/download')
  @RequirePermission('platform.reports.view')
  async downloadExport(
    @Param(new ZodValidationPipe(reportExportParamsSchema)) params: { id: string },
    @Res() reply: FastifyReply,
  ) {
    const file = await this.reports.exportFile(params.id);
    reply
      .header('content-type', file.contentType)
      .header('content-disposition', `attachment; filename="${file.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`)
      .send(file.content);
    return reply;
  }

  @Get('schedules')
  @RequirePermission('platform.reports.view')
  async listSchedules(
    @Query(new ZodValidationPipe(reportSchedulesListSchema))
    query: { page: number; pageSize: number; reportKey?: ReportKey; active?: boolean },
  ) {
    const result = await this.reports.listSchedules(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('schedules')
  @RequirePermission('platform.reports.view')
  @AuditAction({ action: 'reports.schedule.create', module: 'platform', targetType: 'scheduled_report' })
  async createSchedule(
    @Body(new ZodValidationPipe(reportScheduleCreateSchema)) body: ReportScheduleCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.reports.createSchedule(actorOf(request), body);
    requestContext(request).auditBefore = result.before;
    return { data: result.schedule };
  }

  @Patch('schedules/:id')
  @RequirePermission('platform.reports.view')
  @AuditAction({ action: 'reports.schedule.update', module: 'platform', targetType: 'scheduled_report', targetIdParam: 'id' })
  async updateSchedule(
    @Param(new ZodValidationPipe(reportScheduleParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(reportScheduleUpdateSchema)) body: ReportScheduleUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.reports.updateSchedule(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.schedule };
  }

  @Post(':key/export')
  @HttpCode(200)
  @RequirePermission('platform.reports.view')
  @AuditAction({ action: 'reports.export', module: 'platform', targetType: 'report' })
  async createExport(
    @Param(new ZodValidationPipe(reportKeyParamsSchema)) params: { key: ReportKey },
    @Body(new ZodValidationPipe(reportExportCreateSchema)) body: ReportExportCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.reports.createExport(actorOf(request), params.key, body);
    requestContext(request).auditBefore = { key: params.key, format: body.format, from: body.from, to: body.to };
    return { data: result };
  }

  @Get(':key')
  @RequirePermission('platform.reports.view')
  async report(
    @Param(new ZodValidationPipe(reportKeyParamsSchema)) params: { key: ReportKey },
    @Query(new ZodValidationPipe(reportQuerySchema)) query: { from?: string; to?: string },
  ) {
    return { data: await this.reports.report(params.key, query.from, query.to) };
  }
}
