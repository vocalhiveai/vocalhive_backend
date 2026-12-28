import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  peopleCreatorFeatureSchema,
  peopleCreatorParamsSchema,
  peopleCreatorReasonSchema,
  peopleCreatorsQuerySchema,
  peopleCreatorPayoutActionSchema,
  peopleCreatorPayoutParamsSchema,
  peopleKycReviewParamsSchema,
  peopleKycReviewSchema,
  peopleOptionalReasonSchema,
  peoplePayoutsQuerySchema,
  peopleSuspendUserSchema,
  peopleUserParamsSchema,
  peopleUsersQuerySchema,
  type PeopleCreatorsQuery,
  type PeopleKycReview,
  type PeoplePayoutsQuery,
  type PeopleUsersQuery,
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
import { PeopleCreatorsService } from '../application/people-creators.service.js';
import { PeoplePayoutsService } from '../application/people-payouts.service.js';
import { PeopleUsersService } from '../application/people-users.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('People')
@Controller('api/v1/admin/people')
export class PeopleController {
  constructor(
    private readonly users: PeopleUsersService,
    private readonly creators: PeopleCreatorsService,
    private readonly payouts: PeoplePayoutsService,
  ) {}

  @Get('users')
  @RequirePermission('people.users.view')
  @ApiOperation({ summary: 'List mobile users with status and KYC filters' })
  async listUsers(@Query(new ZodValidationPipe(peopleUsersQuerySchema)) query: PeopleUsersQuery) {
    const result = await this.users.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('users/:id')
  @RequirePermission('people.users.view')
  @ApiOperation({ summary: 'User profile, KYC with signed documents, wallets, sessions and history' })
  async getUser(@Param(new ZodValidationPipe(peopleUserParamsSchema)) params: { id: string }) {
    return { data: await this.users.detail(params.id) };
  }

  @Post('users/:id/suspend')
  @HttpCode(200)
  @RequirePermission('people.users.manage')
  @AuditAction({ action: 'people.users.suspend', module: 'people', targetType: 'user', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Suspend a user and queue a notification' })
  async suspendUser(
    @Param(new ZodValidationPipe(peopleUserParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleSuspendUserSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.users.suspend(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.user };
  }

  @Post('users/:id/reactivate')
  @HttpCode(200)
  @RequirePermission('people.users.manage')
  @AuditAction({ action: 'people.users.reactivate', module: 'people', targetType: 'user', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Reactivate a suspended user and queue a notification' })
  async reactivateUser(
    @Param(new ZodValidationPipe(peopleUserParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleOptionalReasonSchema)) body: { reason?: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.users.reactivate(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.user };
  }

  @Post('users/:id/force-logout')
  @HttpCode(200)
  @RequirePermission('people.users.manage')
  @AuditAction({ action: 'people.users.force_logout', module: 'people', targetType: 'user', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Revoke all active mobile sessions for a user' })
  async forceLogout(
    @Param(new ZodValidationPipe(peopleUserParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleOptionalReasonSchema)) body: { reason?: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.users.forceLogout(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: { revokedSessions: result.revokedSessions } };
  }

  @Post('users/:id/kyc/:kycId/review')
  @HttpCode(200)
  @RequirePermission('people.kyc.review')
  @AuditAction({ action: 'people.kyc.review', module: 'people', targetType: 'user', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Approve or reject a pending KYC submission' })
  async reviewKyc(
    @Param(new ZodValidationPipe(peopleKycReviewParamsSchema)) params: { id: string; kycId: string },
    @Body(new ZodValidationPipe(peopleKycReviewSchema)) body: PeopleKycReview,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.users.reviewKyc(actorOf(request), params.id, params.kycId, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.kyc };
  }

  @Get('creators')
  @RequirePermission('people.creators.view')
  @ApiOperation({ summary: 'List creators with verification filters and earnings sorting' })
  async listCreators(@Query(new ZodValidationPipe(peopleCreatorsQuerySchema)) query: PeopleCreatorsQuery) {
    const result = await this.creators.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('creators/:id')
  @RequirePermission('people.creators.view')
  @ApiOperation({ summary: 'Creator profile, earnings, gift stats, payouts, tracks, audience and KYC' })
  async getCreator(@Param(new ZodValidationPipe(peopleCreatorParamsSchema)) params: { id: string }) {
    return { data: await this.creators.detail(params.id) };
  }

  @Post('creators/:id/verify')
  @HttpCode(200)
  @RequirePermission('people.creators.manage')
  @AuditAction({ action: 'people.creators.verify', module: 'people', targetType: 'creator', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Verify a creator application' })
  async verifyCreator(
    @Param(new ZodValidationPipe(peopleCreatorParamsSchema)) params: { id: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.creators.verify(actorOf(request), params.id);
    requestContext(request).auditBefore = result.before;
    return { data: result.creator };
  }

  @Post('creators/:id/reject')
  @HttpCode(200)
  @RequirePermission('people.creators.manage')
  @AuditAction({ action: 'people.creators.reject', module: 'people', targetType: 'creator', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Reject a creator application with a reason' })
  async rejectCreator(
    @Param(new ZodValidationPipe(peopleCreatorParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleCreatorReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.creators.reject(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.creator };
  }

  @Post('creators/:id/suspend')
  @HttpCode(200)
  @RequirePermission('people.creators.manage')
  @AuditAction({ action: 'people.creators.suspend', module: 'people', targetType: 'creator', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Suspend a creator with a reason' })
  async suspendCreator(
    @Param(new ZodValidationPipe(peopleCreatorParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleCreatorReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.creators.suspend(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.creator };
  }

  @Post('creators/:id/feature')
  @HttpCode(200)
  @RequirePermission('people.creators.manage')
  @AuditAction({ action: 'people.creators.feature', module: 'people', targetType: 'creator', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Feature or unfeature a creator' })
  async featureCreator(
    @Param(new ZodValidationPipe(peopleCreatorParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleCreatorFeatureSchema)) body: { featured: boolean },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.creators.setFeatured(params.id, body.featured);
    requestContext(request).auditBefore = result.before;
    return { data: result.creator };
  }

  @Get('creator-payouts')
  @RequirePermission('people.creator_payouts.view')
  @ApiOperation({ summary: 'List creator payouts with status filters and pending totals' })
  async listPayouts(@Query(new ZodValidationPipe(peoplePayoutsQuerySchema)) query: PeoplePayoutsQuery) {
    const result = await this.payouts.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('creator-payouts/:id/approve')
  @HttpCode(200)
  @RequirePermission('people.creator_payouts.manage')
  @RequireStepUp()
  @AuditAction({ action: 'people.creator_payouts.approve', module: 'people', targetType: 'creator_payout', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Approve a creator payout (high-risk: needs step-up and reason)' })
  async approvePayout(
    @Param(new ZodValidationPipe(peopleCreatorPayoutParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleCreatorPayoutActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.payouts.approve(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.payout };
  }

  @Post('creator-payouts/:id/hold')
  @HttpCode(200)
  @RequirePermission('people.creator_payouts.manage')
  @RequireStepUp()
  @AuditAction({ action: 'people.creator_payouts.hold', module: 'people', targetType: 'creator_payout', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Hold a creator payout (high-risk: needs step-up and reason)' })
  async holdPayout(
    @Param(new ZodValidationPipe(peopleCreatorPayoutParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleCreatorPayoutActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.payouts.hold(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.payout };
  }

  @Post('creator-payouts/:id/mark-paid')
  @HttpCode(200)
  @RequirePermission('people.creator_payouts.manage')
  @RequireStepUp()
  @AuditAction({ action: 'people.creator_payouts.mark_paid', module: 'people', targetType: 'creator_payout', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Mark an approved creator payout as paid (high-risk: needs step-up and reason)' })
  async markPayoutPaid(
    @Param(new ZodValidationPipe(peopleCreatorPayoutParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleCreatorPayoutActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.payouts.markPaid(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.payout };
  }

  @Post('creator-payouts/:id/retry')
  @HttpCode(200)
  @RequirePermission('people.creator_payouts.manage')
  @RequireStepUp()
  @AuditAction({ action: 'people.creator_payouts.retry', module: 'people', targetType: 'creator_payout', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Retry a failed creator payout (high-risk: needs step-up and reason)' })
  async retryPayout(
    @Param(new ZodValidationPipe(peopleCreatorPayoutParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(peopleCreatorPayoutActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.payouts.retry(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.payout };
  }
}
