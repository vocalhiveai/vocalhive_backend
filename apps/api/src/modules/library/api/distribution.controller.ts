import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  distributionDeliveriesQuerySchema,
  distributionDeliveryParamsSchema,
  distributionReleaseActionSchema,
  distributionReleaseParamsSchema,
  distributionReleasesQuerySchema,
  distributionRoyaltiesQuerySchema,
  distributionRoyaltyParamsSchema,
  distributionSplitParamsSchema,
  distributionSplitsQuerySchema,
  distributionStoreParamsSchema,
  distributionStoreUpdateSchema,
  distributionTakedownParamsSchema,
  distributionTakedownsQuerySchema,
  type DistributionDeliveriesQuery,
  type DistributionReleasesQuery,
  type DistributionRoyaltiesQuery,
  type DistributionSplitsQuery,
  type DistributionTakedownsQuery,
} from '@vocalhive/contracts';
import {
  AuditAction,
  RequirePermission,
  RequireStepUp,
  requestContext,
  type RequestActor,
} from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { DistributionService } from '../application/distribution.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('Distribution')
@Controller('api/v1/admin/distribution')
export class DistributionController {
  constructor(private readonly distribution: DistributionService) {}

  @Get('stats')
  @RequirePermission('content.distribution.view')
  @ApiOperation({ summary: 'Distribution KPI counters' })
  async stats() {
    return { data: await this.distribution.stats() };
  }

  @Get('releases')
  @RequirePermission('content.distribution.view')
  @ApiOperation({ summary: 'List distribution releases with delivery progress' })
  async listReleases(@Query(new ZodValidationPipe(distributionReleasesQuerySchema)) query: DistributionReleasesQuery) {
    const result = await this.distribution.listReleases(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('releases/:id')
  @RequirePermission('content.distribution.view')
  @ApiOperation({ summary: 'Release detail with profile, tracks, stores, deliveries, fees, royalties and history' })
  async getRelease(@Param(new ZodValidationPipe(distributionReleaseParamsSchema)) params: { id: string }) {
    return { data: await this.distribution.releaseDetail(params.id) };
  }

  @Post('releases/:id/approve')
  @HttpCode(200)
  @RequirePermission('content.distribution.manage')
  @AuditAction({ action: 'content.distribution.release.approve', module: 'content', targetType: 'release', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Approve a submitted release' })
  async approveRelease(
    @Param(new ZodValidationPipe(distributionReleaseParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionReleaseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.approveRelease(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.release };
  }

  @Post('releases/:id/reject')
  @HttpCode(200)
  @RequirePermission('content.distribution.manage')
  @AuditAction({ action: 'content.distribution.release.reject', module: 'content', targetType: 'release', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Reject a release with a reason' })
  async rejectRelease(
    @Param(new ZodValidationPipe(distributionReleaseParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionReleaseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.rejectRelease(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.release };
  }

  @Post('releases/:id/resubmit')
  @HttpCode(200)
  @RequirePermission('content.distribution.manage')
  @AuditAction({ action: 'content.distribution.release.resubmit', module: 'content', targetType: 'release', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Resubmit a rejected release' })
  async resubmitRelease(
    @Param(new ZodValidationPipe(distributionReleaseParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionReleaseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.resubmitRelease(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.release };
  }

  @Post('releases/:id/refund-fee')
  @HttpCode(200)
  @RequirePermission('content.distribution.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.distribution.release.refund_fee', module: 'content', targetType: 'release', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Refund a release distribution fee through the finance ledger (needs step-up)' })
  async refundReleaseFee(
    @Param(new ZodValidationPipe(distributionReleaseParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionReleaseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.refundReleaseFee(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.release };
  }

  @Get('deliveries')
  @RequirePermission('content.distribution.view')
  @ApiOperation({ summary: 'List per-store deliveries with filters' })
  async listDeliveries(@Query(new ZodValidationPipe(distributionDeliveriesQuerySchema)) query: DistributionDeliveriesQuery) {
    const result = await this.distribution.listDeliveries(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('deliveries/:id/retry')
  @HttpCode(200)
  @RequirePermission('content.distribution.manage')
  @AuditAction({ action: 'content.distribution.delivery.retry', module: 'content', targetType: 'distribution_delivery', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Retry a store delivery and advance release status when all stores are delivered' })
  async retryDelivery(
    @Param(new ZodValidationPipe(distributionDeliveryParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionReleaseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.retryDelivery(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.delivery };
  }

  @Get('stores')
  @RequirePermission('content.distribution.view')
  @ApiOperation({ summary: 'List stores with enabled flag, lead time and delivery counts' })
  async listStores() {
    return { data: await this.distribution.listStores() };
  }

  @Patch('stores/:id')
  @RequirePermission('content.distribution.manage')
  @AuditAction({ action: 'content.distribution.store.update', module: 'content', targetType: 'distribution_store', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Enable or disable a store or change its lead time' })
  async updateStore(
    @Param(new ZodValidationPipe(distributionStoreParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionStoreUpdateSchema)) body: { enabled?: boolean; leadTimeDays?: number; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.updateStore(params.id, body);
    requestContext(request).auditBefore = { ...result.before, actorId: actorOf(request).adminId };
    return { data: result.store };
  }

  @Get('royalties')
  @RequirePermission('content.distribution.view')
  @ApiOperation({ summary: 'List royalty statements with filters' })
  async listRoyalties(@Query(new ZodValidationPipe(distributionRoyaltiesQuerySchema)) query: DistributionRoyaltiesQuery) {
    const result = await this.distribution.listRoyalties(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('royalties/:id/pay')
  @HttpCode(200)
  @RequirePermission('content.distribution.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.distribution.royalty.pay', module: 'content', targetType: 'royalty_statement', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Mark a royalty statement paid (needs step-up)' })
  async payRoyalty(
    @Param(new ZodValidationPipe(distributionRoyaltyParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionReleaseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.payRoyalty(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.royalty };
  }

  @Get('splits')
  @RequirePermission('content.distribution.view')
  @ApiOperation({ summary: 'List royalty splits' })
  async listSplits(@Query(new ZodValidationPipe(distributionSplitsQuerySchema)) query: DistributionSplitsQuery) {
    const result = await this.distribution.listSplits(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('splits/:id/approve')
  @HttpCode(200)
  @RequirePermission('content.distribution.manage')
  @AuditAction({ action: 'content.distribution.split.approve', module: 'content', targetType: 'royalty_split', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Approve a pending royalty split' })
  async approveSplit(
    @Param(new ZodValidationPipe(distributionSplitParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionReleaseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.approveSplit(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.split };
  }

  @Get('takedowns')
  @RequirePermission('content.distribution.view')
  @ApiOperation({ summary: 'List takedown requests' })
  async listTakedowns(@Query(new ZodValidationPipe(distributionTakedownsQuerySchema)) query: DistributionTakedownsQuery) {
    const result = await this.distribution.listTakedowns(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('takedowns/:id/approve')
  @HttpCode(200)
  @RequirePermission('content.distribution.manage')
  @AuditAction({ action: 'content.distribution.takedown.approve', module: 'content', targetType: 'takedown_request', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Approve a takedown request and take down the release or track' })
  async approveTakedown(
    @Param(new ZodValidationPipe(distributionTakedownParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionReleaseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.decideTakedown(actorOf(request), params.id, 'approve', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.takedown };
  }

  @Post('takedowns/:id/reject')
  @HttpCode(200)
  @RequirePermission('content.distribution.manage')
  @AuditAction({ action: 'content.distribution.takedown.reject', module: 'content', targetType: 'takedown_request', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Reject a takedown request' })
  async rejectTakedown(
    @Param(new ZodValidationPipe(distributionTakedownParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(distributionReleaseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.distribution.decideTakedown(actorOf(request), params.id, 'reject', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.takedown };
  }

  @Get('history')
  @RequirePermission('content.distribution.view')
  @ApiOperation({ summary: 'Distribution status event history and fee history' })
  async history() {
    return { data: await this.distribution.history() };
  }
}
