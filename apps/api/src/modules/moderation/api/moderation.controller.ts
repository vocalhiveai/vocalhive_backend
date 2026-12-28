import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  moderationActionSchema,
  moderationBulkSchema,
  moderationCaseParamsSchema,
  moderationCasesQuerySchema,
  type ModerationAction,
  type ModerationBulk,
  type ModerationCasesQuery,
} from '@vocalhive/contracts';
import { AuditAction, RequirePermission, requestContext, type RequestActor } from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { ModerationService } from '../application/moderation.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('Content Moderation')
@Controller('api/v1/admin/moderation')
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @Get('stats')
  @RequirePermission('content.moderation.view')
  @ApiOperation({ summary: 'Moderation queue KPIs' })
  async stats() {
    return { data: await this.moderation.stats() };
  }

  @Get('cases')
  @RequirePermission('content.moderation.view')
  @ApiOperation({ summary: 'List moderation cases with filters and content preview' })
  async listCases(@Query(new ZodValidationPipe(moderationCasesQuerySchema)) query: ModerationCasesQuery) {
    const result = await this.moderation.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('cases/:id')
  @RequirePermission('content.moderation.view')
  @ApiOperation({ summary: 'Moderation case detail with reports and action history' })
  async getCase(@Param(new ZodValidationPipe(moderationCaseParamsSchema)) params: { id: string }) {
    return { data: await this.moderation.detail(params.id) };
  }

  @Post('cases/:id/action')
  @HttpCode(200)
  @RequirePermission('content.moderation.manage')
  @AuditAction({ action: 'content.moderation.case.action', module: 'content', targetType: 'moderation_case', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Apply a moderation decision and queue a notification' })
  async act(
    @Param(new ZodValidationPipe(moderationCaseParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(moderationActionSchema)) body: ModerationAction,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.moderation.act(actorOf(request), params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.case };
  }

  @Post('bulk')
  @HttpCode(200)
  @RequirePermission('content.moderation.manage')
  @AuditAction({ action: 'content.moderation.case.bulk', module: 'content', targetType: 'moderation_case' })
  @ApiOperation({ summary: 'Apply the same decision to up to 50 moderation cases' })
  async bulk(
    @Body(new ZodValidationPipe(moderationBulkSchema)) body: ModerationBulk,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.moderation.bulk(actorOf(request), body.caseIds, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.items };
  }
}
