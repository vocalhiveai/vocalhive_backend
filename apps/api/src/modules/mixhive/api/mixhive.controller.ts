import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  mixhiveAcademyQuerySchema,
  mixhiveApplicationsQuerySchema,
  mixhiveApplicationActionSchema,
  mixhiveApplicationParamsSchema,
  mixhiveAvailabilityQuerySchema,
  mixhiveAvailabilityRuleCreateSchema,
  mixhiveAvailabilityRuleParamsSchema,
  mixhiveAvailabilityRuleUpdateSchema,
  mixhiveBattleActionSchema,
  mixhiveBattleCreateSchema,
  mixhiveBattleParamsSchema,
  mixhiveBattlesQuerySchema,
  mixhiveBattleUpdateSchema,
  mixhiveBookingActionSchema,
  mixhiveBookingParamsSchema,
  mixhiveBookingResolveSchema,
  mixhiveBookingsQuerySchema,
  mixhiveBusinessProfileParamsSchema,
  mixhiveBusinessProfilesQuerySchema,
  mixhiveBusinessProfileUpdateSchema,
  mixhiveCertificateParamsSchema,
  mixhiveCertificateRetakeSchema,
  mixhiveCertificateVerifySchema,
  mixhiveCollaborationCreateSchema,
  mixhiveCollaborationParamsSchema,
  mixhiveCollaborationsQuerySchema,
  mixhiveCollaborationUpdateSchema,
  mixhiveCorporateEventCreateSchema,
  mixhiveCorporateEventParamsSchema,
  mixhiveCorporateEventsQuerySchema,
  mixhiveCorporateEventUpdateSchema,
  mixhiveCourseActionSchema,
  mixhiveCourseCreateSchema,
  mixhiveCourseParamsSchema,
  mixhiveCoursesQuerySchema,
  mixhiveCourseUpdateSchema,
  mixhiveDjParamsSchema,
  mixhiveDjsQuerySchema,
  mixhiveDjUpdateSchema,
  mixhiveInvoiceActionSchema,
  mixhiveInvoiceCreateSchema,
  mixhiveInvoiceParamsSchema,
  mixhiveInvoicesQuerySchema,
  mixhiveJobParamsSchema,
  mixhiveJobsQuerySchema,
  mixhiveLessonCreateSchema,
  mixhiveOrderParamsSchema,
  mixhiveOrderRefundSchema,
  mixhiveOrderResolveSchema,
  mixhiveOrdersQuerySchema,
  mixhiveOrderStatusUpdateSchema,
  mixhivePayoutActionSchema,
  mixhivePhysicalEventParamsSchema,
  mixhivePhysicalEventsQuerySchema,
  mixhivePhysicalEventUpdateSchema,
  mixhivePresetCreateSchema,
  mixhivePresetParamsSchema,
  mixhivePresetUpdateSchema,
  mixhivePricingParamsSchema,
  mixhivePricingUpdateSchema,
  mixhiveProductParamsSchema,
  mixhiveProductsQuerySchema,
  mixhiveProductUpdateSchema,
  mixhiveReceiverParamsSchema,
  mixhiveReceiversQuerySchema,
  mixhiveReceiverUpdateSchema,
  mixhiveRescueAssignSchema,
  mixhiveRescueParamsSchema,
  mixhiveRescueQuerySchema,
  mixhiveRescueUpdateSchema,
  mixhiveReviewModerateSchema,
  mixhiveReviewParamsSchema,
  mixhiveReviewsQuerySchema,
  mixhiveSellerParamsSchema,
  mixhiveSellersQuerySchema,
  mixhiveSellerUpdateSchema,
  mixhiveShowActionSchema,
  mixhiveShowParamsSchema,
  mixhiveShowsQuerySchema,
  mixhiveSongRequestParamsSchema,
  mixhiveSongRequestsQuerySchema,
  mixhiveSongRequestUpdateSchema,
  mixhiveVotesQuerySchema,
  mixhiveStageSessionActionSchema,
  mixhiveStageSessionParamsSchema,
  mixhiveStageSessionsQuerySchema,
  type MixhiveAcademyQuery,
  type MixhiveApplicationsQuery,
  type MixhiveAvailabilityRuleCreate,
  type MixhiveBattleCreate,
  type MixhiveBattleUpdate,
  type MixhiveBookingsQuery,
  type MixhiveBattlesQuery,
  type MixhiveBusinessProfileUpdate,
  type MixhiveBusinessProfilesQuery,
  type MixhiveCollaborationCreate,
  type MixhiveCollaborationUpdate,
  type MixhiveCollaborationsQuery,
  type MixhiveCorporateEventCreate,
  type MixhiveCorporateEventsQuery,
  type MixhiveCorporateEventUpdate,
  type MixhiveCourseCreate,
  type MixhiveCourseUpdate,
  type MixhiveCoursesQuery,
  type MixhiveDjsQuery,
  type MixhiveDjUpdate,
  type MixhiveInvoiceCreate,
  type MixhiveInvoicesQuery,
  type MixhiveJobsQuery,
  type MixhiveLessonCreate,
  type MixhiveOrdersQuery,
  type MixhivePhysicalEventsQuery,
  type MixhivePresetCreate,
  type MixhivePresetUpdate,
  type MixhivePricingUpdate,
  type MixhiveProductsQuery,
  type MixhiveReceiversQuery,
  type MixhiveRescueAssign,
  type MixhiveRescueQuery,
  type MixhiveReviewsQuery,
  type MixhiveSellersQuery,
  type MixhiveShowsQuery,
  type MixhiveSongRequestsQuery,
  type MixhiveStageSessionsQuery,
  type MixhiveVotesQuery,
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
import { MixhiveAcademyService } from '../application/mixhive-academy.service.js';
import { MixhiveBattlesService } from '../application/mixhive-battles.service.js';
import { MixhiveBookingsService } from '../application/mixhive-bookings.service.js';
import { MixhiveBusinessRescueService } from '../application/mixhive-business-rescue.service.js';
import { MixhiveCatalogService } from '../application/mixhive-catalog.service.js';
import { MixhiveDjsService } from '../application/mixhive-djs.service.js';
import { MixhiveMarketplaceService } from '../application/mixhive-marketplace.service.js';
import { MixhiveShowsService } from '../application/mixhive-shows.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('Mixhive')
@Controller('api/v1/admin/mixhive')
export class MixhiveController {
  constructor(
    private readonly catalog: MixhiveCatalogService,
    private readonly djs: MixhiveDjsService,
    private readonly bookings: MixhiveBookingsService,
    private readonly shows: MixhiveShowsService,
    private readonly battles: MixhiveBattlesService,
    private readonly academy: MixhiveAcademyService,
    private readonly marketplace: MixhiveMarketplaceService,
    private readonly business: MixhiveBusinessRescueService,
  ) {}

  // Overview, processing jobs, presets and reports

  @Get('overview')
  @RequirePermission('content.mixhive.view')
  async overview() {
    return { data: await this.catalog.overview() };
  }

  @Get('jobs')
  @RequirePermission('content.mixhive.view')
  async listJobs(@Query(new ZodValidationPipe(mixhiveJobsQuerySchema)) query: MixhiveJobsQuery) {
    const result = await this.catalog.listJobs(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('jobs/:id/retry')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.job.retry', module: 'content', targetType: 'mixhive_job', targetIdParam: 'id' })
  async retryJob(
    @Param(new ZodValidationPipe(mixhiveJobParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBookingActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.catalog.jobAction(params.id, 'retry', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.job };
  }

  @Post('jobs/:id/cancel')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.job.cancel', module: 'content', targetType: 'mixhive_job', targetIdParam: 'id' })
  async cancelJob(
    @Param(new ZodValidationPipe(mixhiveJobParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBookingActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.catalog.jobAction(params.id, 'cancel', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.job };
  }

  @Get('presets')
  @RequirePermission('content.mixhive.view')
  async listPresets() {
    return { data: await this.catalog.listPresets() };
  }

  @Post('presets')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.preset.create', module: 'content', targetType: 'mixhive_preset' })
  async createPreset(
    @Body(new ZodValidationPipe(mixhivePresetCreateSchema)) body: MixhivePresetCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.catalog.createPreset(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.preset };
  }

  @Patch('presets/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.preset.update', module: 'content', targetType: 'mixhive_preset', targetIdParam: 'id' })
  async updatePreset(
    @Param(new ZodValidationPipe(mixhivePresetParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhivePresetUpdateSchema)) body: MixhivePresetUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.catalog.updatePreset(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.preset };
  }

  @Get('reports')
  @RequirePermission('content.mixhive.view')
  async reports() {
    return { data: await this.catalog.reports() };
  }

  // DJs and applications

  @Get('djs/applications')
  @RequirePermission('content.mixhive.view')
  async listApplications(@Query(new ZodValidationPipe(mixhiveApplicationsQuerySchema)) query: MixhiveApplicationsQuery) {
    const result = await this.djs.listApplications(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('djs/applications/:id/approve')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.dj_application.approve', module: 'content', targetType: 'dj_application', targetIdParam: 'id' })
  async approveApplication(
    @Param(new ZodValidationPipe(mixhiveApplicationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveApplicationActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.djs.applicationAction(actorOf(request), params.id, 'approve', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.application };
  }

  @Post('djs/applications/:id/reject')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.dj_application.reject', module: 'content', targetType: 'dj_application', targetIdParam: 'id' })
  async rejectApplication(
    @Param(new ZodValidationPipe(mixhiveApplicationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveApplicationActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.djs.applicationAction(actorOf(request), params.id, 'reject', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.application };
  }

  @Post('djs/applications/:id/request-info')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.dj_application.request_info', module: 'content', targetType: 'dj_application', targetIdParam: 'id' })
  async requestApplicationInfo(
    @Param(new ZodValidationPipe(mixhiveApplicationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveApplicationActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.djs.applicationAction(actorOf(request), params.id, 'request-info', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.application };
  }

  @Post('djs/applications/:id/reopen')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.dj_application.reopen', module: 'content', targetType: 'dj_application', targetIdParam: 'id' })
  async reopenApplication(
    @Param(new ZodValidationPipe(mixhiveApplicationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveApplicationActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.djs.applicationAction(actorOf(request), params.id, 'reopen', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.application };
  }

  @Get('djs/profiles')
  @RequirePermission('content.mixhive.view')
  async listDjProfiles(@Query(new ZodValidationPipe(mixhiveDjsQuerySchema)) query: MixhiveDjsQuery) {
    const result = await this.djs.listProfiles(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('djs/profiles/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.dj_profile.update', module: 'content', targetType: 'dj_profile', targetIdParam: 'id' })
  async updateDjProfile(
    @Param(new ZodValidationPipe(mixhiveDjParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveDjUpdateSchema)) body: MixhiveDjUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.djs.updateProfile(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.dj };
  }

  @Get('djs/availability')
  @RequirePermission('content.mixhive.view')
  async listAvailability(@Query(new ZodValidationPipe(mixhiveAvailabilityQuerySchema)) query: { djId?: string }) {
    return { data: await this.djs.listAvailability(query.djId) };
  }

  @Post('djs/availability')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.availability.create', module: 'content', targetType: 'dj_availability_rule' })
  async createAvailabilityRule(
    @Body(new ZodValidationPipe(mixhiveAvailabilityRuleCreateSchema)) body: MixhiveAvailabilityRuleCreate,
    @Req() request: FastifyRequest,
  ) {
    const rule = await this.djs.createAvailabilityRule(body);
    requestContext(request).auditBefore = { note: body.reason };
    return { data: rule };
  }

  @Patch('djs/availability/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.availability.update', module: 'content', targetType: 'dj_availability_rule', targetIdParam: 'id' })
  async updateAvailabilityRule(
    @Param(new ZodValidationPipe(mixhiveAvailabilityRuleParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveAvailabilityRuleUpdateSchema)) body: { isActive: boolean; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.djs.updateAvailabilityRule(params.id, body.isActive);
    requestContext(request).auditBefore = result.before;
    return { data: result.rule };
  }

  @Get('djs/reviews')
  @RequirePermission('content.mixhive.view')
  async listDjReviews(@Query(new ZodValidationPipe(mixhiveReviewsQuerySchema)) query: MixhiveReviewsQuery) {
    const result = await this.djs.listReviews(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('djs/reviews/:id/moderate')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.dj_review.moderate', module: 'content', targetType: 'dj_review', targetIdParam: 'id' })
  async moderateDjReview(
    @Param(new ZodValidationPipe(mixhiveReviewParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveReviewModerateSchema)) body: { action: 'publish' | 'hide' | 'remove'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.djs.moderateReview(params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.review };
  }

  @Get('djs/analytics')
  @RequirePermission('content.mixhive.view')
  async djAnalytics() {
    return { data: await this.djs.analytics() };
  }

  // Bookings, quotes, pricing and settlement

  @Get('bookings')
  @RequirePermission('content.mixhive.view')
  async listBookings(@Query(new ZodValidationPipe(mixhiveBookingsQuerySchema)) query: MixhiveBookingsQuery) {
    const result = await this.bookings.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('bookings/pricing')
  @RequirePermission('content.mixhive.view')
  async bookingPricing() {
    return { data: await this.bookings.pricing() };
  }

  @Patch('bookings/pricing/:key')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.pricing.update', module: 'content', targetType: 'mixhive_fee_rule' })
  async updateBookingPricing(
    @Param(new ZodValidationPipe(mixhivePricingParamsSchema)) params: { key: string },
    @Body(new ZodValidationPipe(mixhivePricingUpdateSchema)) body: MixhivePricingUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.bookings.updatePricing(params.key, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.fee };
  }

  @Get('bookings/:id')
  @RequirePermission('content.mixhive.view')
  async bookingDetail(@Param(new ZodValidationPipe(mixhiveBookingParamsSchema)) params: { id: string }) {
    return { data: await this.bookings.detail(params.id) };
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.booking.cancel', module: 'content', targetType: 'booking', targetIdParam: 'id' })
  async cancelBooking(
    @Param(new ZodValidationPipe(mixhiveBookingParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBookingActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.bookings.cancel(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.booking };
  }

  @Post('bookings/:id/resolve-dispute')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.booking.resolve_dispute', module: 'content', targetType: 'booking', targetIdParam: 'id' })
  async resolveBookingDispute(
    @Param(new ZodValidationPipe(mixhiveBookingParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBookingResolveSchema)) body: { outcome: 'completed' | 'cancelled'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.bookings.resolveDispute(actorOf(request), params.id, body.outcome, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.booking };
  }

  @Post('bookings/:id/refund')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.mixhive.booking.refund', module: 'content', targetType: 'booking', targetIdParam: 'id' })
  async refundBooking(
    @Param(new ZodValidationPipe(mixhiveBookingParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBookingActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.bookings.refund(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: { booking: result.booking, refund: result.refund } };
  }

  @Post('bookings/:id/release-earnings')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.mixhive.booking.release_earnings', module: 'content', targetType: 'booking', targetIdParam: 'id' })
  async releaseBookingEarnings(
    @Param(new ZodValidationPipe(mixhiveBookingParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBookingActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.bookings.releaseEarnings(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.booking };
  }

  // Live shows, song requests and stage operations

  @Get('live-shows')
  @RequirePermission('content.mixhive.view')
  async listShows(@Query(new ZodValidationPipe(mixhiveShowsQuerySchema)) query: MixhiveShowsQuery) {
    const result = await this.shows.listShows(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('live-shows/reports')
  @RequirePermission('content.mixhive.view')
  async showReports() {
    return { data: await this.shows.showReports() };
  }

  @Get('live-shows/song-requests')
  @RequirePermission('content.mixhive.view')
  async listSongRequests(@Query(new ZodValidationPipe(mixhiveSongRequestsQuerySchema)) query: MixhiveSongRequestsQuery) {
    const result = await this.shows.listSongRequests(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('live-shows/song-requests/:id/status')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.song_request.update', module: 'content', targetType: 'song_request', targetIdParam: 'id' })
  async updateSongRequest(
    @Param(new ZodValidationPipe(mixhiveSongRequestParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveSongRequestUpdateSchema)) body: { status: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.shows.updateSongRequest(params.id, body.status, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.request };
  }

  @Post('live-shows/:id/end')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.show.end', module: 'content', targetType: 'dj_show', targetIdParam: 'id' })
  async endShow(
    @Param(new ZodValidationPipe(mixhiveShowParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveShowActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.shows.endShow(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.show };
  }

  @Get('live-shows/stage/sessions')
  @RequirePermission('content.mixhive.view')
  async listStageSessions(@Query(new ZodValidationPipe(mixhiveStageSessionsQuerySchema)) query: MixhiveStageSessionsQuery) {
    const result = await this.shows.listStageSessions(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('live-shows/stage/sessions/:id/action')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.stage_session.action', module: 'content', targetType: 'stage_session', targetIdParam: 'id' })
  async stageSessionAction(
    @Param(new ZodValidationPipe(mixhiveStageSessionParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveStageSessionActionSchema)) body: { action: 'start' | 'end' | 'cancel'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.shows.stageSessionAction(params.id, body.action);
    requestContext(request).auditBefore = result.before;
    return { data: result.session };
  }

  @Get('live-shows/stage/receivers')
  @RequirePermission('content.mixhive.view')
  async listReceivers(@Query(new ZodValidationPipe(mixhiveReceiversQuerySchema)) query: MixhiveReceiversQuery) {
    const result = await this.shows.listReceivers(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('live-shows/stage/receivers/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.receiver.update', module: 'content', targetType: 'venue_receiver', targetIdParam: 'id' })
  async updateReceiver(
    @Param(new ZodValidationPipe(mixhiveReceiverParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveReceiverUpdateSchema)) body: { status: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.shows.updateReceiver(params.id, body.status, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.receiver };
  }

  @Get('live-shows/stage/physical-events')
  @RequirePermission('content.mixhive.view')
  async listPhysicalEvents(@Query(new ZodValidationPipe(mixhivePhysicalEventsQuerySchema)) query: MixhivePhysicalEventsQuery) {
    const result = await this.shows.listPhysicalEvents(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('live-shows/stage/physical-events/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.physical_event.update', module: 'content', targetType: 'physical_event', targetIdParam: 'id' })
  async updatePhysicalEvent(
    @Param(new ZodValidationPipe(mixhivePhysicalEventParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhivePhysicalEventUpdateSchema)) body: { status: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.shows.updatePhysicalEvent(params.id, body.status, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.event };
  }

  // Battles, votes, leaderboard and collaborations

  @Get('battles')
  @RequirePermission('content.mixhive.view')
  async listBattles(@Query(new ZodValidationPipe(mixhiveBattlesQuerySchema)) query: MixhiveBattlesQuery) {
    const result = await this.battles.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('battles')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.battle.create', module: 'content', targetType: 'battle' })
  async createBattle(@Body(new ZodValidationPipe(mixhiveBattleCreateSchema)) body: MixhiveBattleCreate, @Req() request: FastifyRequest) {
    const result = await this.battles.create(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.battle };
  }

  @Get('battles/leaderboard')
  @RequirePermission('content.mixhive.view')
  async battleLeaderboard() {
    return { data: await this.battles.leaderboard() };
  }

  @Get('battles/votes')
  @RequirePermission('content.mixhive.view')
  async listBattleVotes(@Query(new ZodValidationPipe(mixhiveVotesQuerySchema)) query: MixhiveVotesQuery) {
    const result = await this.battles.listVotes(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('battles/collaborations')
  @RequirePermission('content.mixhive.view')
  async listCollaborations(@Query(new ZodValidationPipe(mixhiveCollaborationsQuerySchema)) query: MixhiveCollaborationsQuery) {
    const result = await this.battles.listCollaborations(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('battles/collaborations')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.collaboration.create', module: 'content', targetType: 'collaboration' })
  async createCollaboration(
    @Body(new ZodValidationPipe(mixhiveCollaborationCreateSchema)) body: MixhiveCollaborationCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.battles.createCollaboration(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.collaboration };
  }

  @Patch('battles/collaborations/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.collaboration.update', module: 'content', targetType: 'collaboration', targetIdParam: 'id' })
  async updateCollaboration(
    @Param(new ZodValidationPipe(mixhiveCollaborationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveCollaborationUpdateSchema)) body: MixhiveCollaborationUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.battles.updateCollaboration(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.collaboration };
  }

  @Patch('battles/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.battle.update', module: 'content', targetType: 'battle', targetIdParam: 'id' })
  async updateBattle(
    @Param(new ZodValidationPipe(mixhiveBattleParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBattleUpdateSchema)) body: MixhiveBattleUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.battles.update(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.battle };
  }

  @Post('battles/:id/start')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.battle.start', module: 'content', targetType: 'battle', targetIdParam: 'id' })
  async startBattle(
    @Param(new ZodValidationPipe(mixhiveBattleParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBattleActionSchema)) _body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.battles.action(params.id, 'start');
    requestContext(request).auditBefore = result.before;
    return { data: result.battle };
  }

  @Post('battles/:id/close-voting')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.battle.close_voting', module: 'content', targetType: 'battle', targetIdParam: 'id' })
  async closeBattleVoting(
    @Param(new ZodValidationPipe(mixhiveBattleParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBattleActionSchema)) _body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.battles.action(params.id, 'close-voting');
    requestContext(request).auditBefore = result.before;
    return { data: result.battle };
  }

  @Post('battles/:id/publish-results')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.battle.publish_results', module: 'content', targetType: 'battle', targetIdParam: 'id' })
  async publishBattleResults(
    @Param(new ZodValidationPipe(mixhiveBattleParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBattleActionSchema)) _body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.battles.action(params.id, 'publish-results');
    requestContext(request).auditBefore = result.before;
    return { data: result.battle };
  }

  @Post('battles/:id/cancel')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.battle.cancel', module: 'content', targetType: 'battle', targetIdParam: 'id' })
  async cancelBattle(
    @Param(new ZodValidationPipe(mixhiveBattleParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBattleActionSchema)) _body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.battles.action(params.id, 'cancel');
    requestContext(request).auditBefore = result.before;
    return { data: result.battle };
  }

  // Academy

  @Get('academy/courses')
  @RequirePermission('content.mixhive.view')
  async listCourses(@Query(new ZodValidationPipe(mixhiveCoursesQuerySchema)) query: MixhiveCoursesQuery) {
    const result = await this.academy.listCourses(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('academy/courses')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.course.create', module: 'content', targetType: 'course' })
  async createCourse(@Body(new ZodValidationPipe(mixhiveCourseCreateSchema)) body: MixhiveCourseCreate, @Req() request: FastifyRequest) {
    const result = await this.academy.createCourse(actorOf(request), body);
    requestContext(request).auditBefore = result.before;
    return { data: result.course };
  }

  @Patch('academy/courses/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.course.update', module: 'content', targetType: 'course', targetIdParam: 'id' })
  async updateCourse(
    @Param(new ZodValidationPipe(mixhiveCourseParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveCourseUpdateSchema)) body: MixhiveCourseUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.academy.updateCourse(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.course };
  }

  @Post('academy/courses/:id/publish')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.course.publish', module: 'content', targetType: 'course', targetIdParam: 'id' })
  async publishCourse(
    @Param(new ZodValidationPipe(mixhiveCourseParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveCourseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.academy.courseAction(params.id, 'publish', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.course };
  }

  @Post('academy/courses/:id/archive')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.course.archive', module: 'content', targetType: 'course', targetIdParam: 'id' })
  async archiveCourse(
    @Param(new ZodValidationPipe(mixhiveCourseParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveCourseActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.academy.courseAction(params.id, 'archive', body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.course };
  }

  @Post('academy/courses/:id/lessons')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.lesson.create', module: 'content', targetType: 'lesson', targetIdParam: 'id' })
  async createLesson(
    @Param(new ZodValidationPipe(mixhiveCourseParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveLessonCreateSchema)) body: MixhiveLessonCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.academy.createLesson(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.lesson };
  }

  @Get('academy/enrolments')
  @RequirePermission('content.mixhive.view')
  async listEnrolments(@Query(new ZodValidationPipe(mixhiveAcademyQuerySchema)) query: MixhiveAcademyQuery) {
    const result = await this.academy.listEnrolments(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('academy/quiz-attempts')
  @RequirePermission('content.mixhive.view')
  async listQuizAttempts(@Query(new ZodValidationPipe(mixhiveAcademyQuerySchema)) query: MixhiveAcademyQuery) {
    const result = await this.academy.listQuizAttempts(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('academy/certificates')
  @RequirePermission('content.mixhive.view')
  async listCertificates(@Query(new ZodValidationPipe(mixhiveAcademyQuerySchema)) query: MixhiveAcademyQuery) {
    const result = await this.academy.listCertificates(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('academy/certificates/verify')
  @HttpCode(200)
  @RequirePermission('content.mixhive.view')
  async verifyCertificate(@Body(new ZodValidationPipe(mixhiveCertificateVerifySchema)) body: { code: string }) {
    return { data: await this.academy.verifyCertificate(body.code) };
  }

  @Post('academy/certificates/:id/retake')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.certificate.retake', module: 'content', targetType: 'certificate', targetIdParam: 'id' })
  async retakeCertificate(
    @Param(new ZodValidationPipe(mixhiveCertificateParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveCertificateRetakeSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.academy.retakeCertificate(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.certificate };
  }

  // Marketplace

  @Get('marketplace/products')
  @RequirePermission('content.mixhive.view')
  async listProducts(@Query(new ZodValidationPipe(mixhiveProductsQuerySchema)) query: MixhiveProductsQuery) {
    const result = await this.marketplace.listProducts(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('marketplace/products/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.product.update', module: 'content', targetType: 'product', targetIdParam: 'id' })
  async updateProduct(
    @Param(new ZodValidationPipe(mixhiveProductParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveProductUpdateSchema)) body: { status: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.marketplace.updateProduct(params.id, body.status);
    requestContext(request).auditBefore = result.before;
    return { data: result.product };
  }

  @Get('marketplace/orders')
  @RequirePermission('content.mixhive.view')
  async listOrders(@Query(new ZodValidationPipe(mixhiveOrdersQuerySchema)) query: MixhiveOrdersQuery) {
    const result = await this.marketplace.listOrders(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('marketplace/orders/:id/status')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.order.status', module: 'content', targetType: 'order', targetIdParam: 'id' })
  async updateOrderStatus(
    @Param(new ZodValidationPipe(mixhiveOrderParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveOrderStatusUpdateSchema)) body: { status: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.marketplace.updateOrderStatus(params.id, body.status, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.order };
  }

  @Post('marketplace/orders/:id/refund')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.mixhive.order.refund', module: 'content', targetType: 'order', targetIdParam: 'id' })
  async refundOrder(
    @Param(new ZodValidationPipe(mixhiveOrderParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveOrderRefundSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.marketplace.refundOrder(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: { order: result.order, refund: result.refund } };
  }

  @Post('marketplace/orders/:id/resolve-dispute')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.mixhive.order.resolve_dispute', module: 'content', targetType: 'order', targetIdParam: 'id' })
  async resolveOrderDispute(
    @Param(new ZodValidationPipe(mixhiveOrderParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveOrderResolveSchema)) body: { outcome: 'completed' | 'refunded'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.marketplace.resolveOrderDispute(params.id, body.outcome, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: 'refund' in result ? { order: result.order, refund: result.refund } : result.order };
  }

  @Get('marketplace/sellers')
  @RequirePermission('content.mixhive.view')
  async listSellers(@Query(new ZodValidationPipe(mixhiveSellersQuerySchema)) query: MixhiveSellersQuery) {
    const result = await this.marketplace.listSellers(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('marketplace/sellers/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.seller.update', module: 'content', targetType: 'seller', targetIdParam: 'id' })
  async updateSeller(
    @Param(new ZodValidationPipe(mixhiveSellerParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveSellerUpdateSchema)) body: { status: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.marketplace.updateSeller(params.id, body.status);
    requestContext(request).auditBefore = result.before;
    return { data: result.seller };
  }

  @Get('marketplace/payouts')
  @RequirePermission('content.mixhive.view')
  async listPayouts() {
    return { data: await this.marketplace.listPayouts() };
  }

  @Post('marketplace/sellers/:id/payout')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.mixhive.seller.payout', module: 'content', targetType: 'seller', targetIdParam: 'id' })
  async releaseSellerPayout(
    @Param(new ZodValidationPipe(mixhiveSellerParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhivePayoutActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.marketplace.releaseSellerPayout(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.payout };
  }

  // Business and corporate accounts

  @Get('business/profiles')
  @RequirePermission('content.mixhive.view')
  async listBusinessProfiles(@Query(new ZodValidationPipe(mixhiveBusinessProfilesQuerySchema)) query: MixhiveBusinessProfilesQuery) {
    const result = await this.business.listBusinessProfiles(query);
    return { data: result.items, meta: result.meta };
  }

  @Patch('business/profiles/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.business.update', module: 'content', targetType: 'business_profile', targetIdParam: 'id' })
  async updateBusinessProfile(
    @Param(new ZodValidationPipe(mixhiveBusinessProfileParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveBusinessProfileUpdateSchema)) body: MixhiveBusinessProfileUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.business.updateBusinessProfile(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.profile };
  }

  @Get('business/events')
  @RequirePermission('content.mixhive.view')
  async listCorporateEvents(@Query(new ZodValidationPipe(mixhiveCorporateEventsQuerySchema)) query: MixhiveCorporateEventsQuery) {
    const result = await this.business.listCorporateEvents(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('business/events')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.corporate_event.create', module: 'content', targetType: 'corporate_event' })
  async createCorporateEvent(
    @Body(new ZodValidationPipe(mixhiveCorporateEventCreateSchema)) body: MixhiveCorporateEventCreate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.business.createCorporateEvent(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.event };
  }

  @Patch('business/events/:id')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.corporate_event.update', module: 'content', targetType: 'corporate_event', targetIdParam: 'id' })
  async updateCorporateEvent(
    @Param(new ZodValidationPipe(mixhiveCorporateEventParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveCorporateEventUpdateSchema)) body: MixhiveCorporateEventUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.business.updateCorporateEvent(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.event };
  }

  @Get('business/invoices')
  @RequirePermission('content.mixhive.view')
  async listInvoices(@Query(new ZodValidationPipe(mixhiveInvoicesQuerySchema)) query: MixhiveInvoicesQuery) {
    const result = await this.business.listInvoices(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('business/invoices')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.invoice.create', module: 'content', targetType: 'invoice' })
  async createInvoice(@Body(new ZodValidationPipe(mixhiveInvoiceCreateSchema)) body: MixhiveInvoiceCreate, @Req() request: FastifyRequest) {
    const result = await this.business.createInvoice(body);
    requestContext(request).auditBefore = result.before;
    return { data: result.invoice };
  }

  @Post('business/invoices/:id/issue')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.invoice.issue', module: 'content', targetType: 'invoice', targetIdParam: 'id' })
  async issueInvoice(
    @Param(new ZodValidationPipe(mixhiveInvoiceParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveInvoiceActionSchema)) _body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.business.invoiceAction(params.id, 'issue');
    requestContext(request).auditBefore = result.before;
    return { data: result.invoice };
  }

  @Post('business/invoices/:id/mark-paid')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.invoice.mark_paid', module: 'content', targetType: 'invoice', targetIdParam: 'id' })
  async markInvoicePaid(
    @Param(new ZodValidationPipe(mixhiveInvoiceParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveInvoiceActionSchema)) _body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.business.invoiceAction(params.id, 'mark-paid');
    requestContext(request).auditBefore = result.before;
    return { data: result.invoice };
  }

  @Post('business/invoices/:id/void')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.invoice.void', module: 'content', targetType: 'invoice', targetIdParam: 'id' })
  async voidInvoice(
    @Param(new ZodValidationPipe(mixhiveInvoiceParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveInvoiceActionSchema)) _body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.business.invoiceAction(params.id, 'void');
    requestContext(request).auditBefore = result.before;
    return { data: result.invoice };
  }

  // Rescue

  @Get('rescue')
  @RequirePermission('content.mixhive.view')
  async listRescue(@Query(new ZodValidationPipe(mixhiveRescueQuerySchema)) query: MixhiveRescueQuery) {
    const result = await this.business.listRescue(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('rescue/candidates')
  @RequirePermission('content.mixhive.view')
  async listRescueCandidates(@Query(new ZodValidationPipe(mixhiveAcademyQuerySchema)) query: MixhiveAcademyQuery) {
    const result = await this.business.listRescueCandidates(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('rescue/reviews')
  @RequirePermission('content.mixhive.view')
  async listRescueReviews(@Query(new ZodValidationPipe(mixhiveAcademyQuerySchema)) query: MixhiveAcademyQuery) {
    const result = await this.business.listRescueReviews(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('rescue/reviews/:id/moderate')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.rescue_review.moderate', module: 'content', targetType: 'dj_review', targetIdParam: 'id' })
  async moderateRescueReview(
    @Param(new ZodValidationPipe(mixhiveReviewParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveReviewModerateSchema)) body: { action: 'publish' | 'hide' | 'remove'; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.djs.moderateReview(params.id, body.action, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.review };
  }

  @Post('rescue/:id/assign')
  @HttpCode(200)
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.rescue.assign', module: 'content', targetType: 'rescue_request', targetIdParam: 'id' })
  async assignRescue(
    @Param(new ZodValidationPipe(mixhiveRescueParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveRescueAssignSchema)) body: MixhiveRescueAssign,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.business.assignRescue(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.request };
  }

  @Patch('rescue/:id/status')
  @RequirePermission('content.mixhive.manage')
  @AuditAction({ action: 'content.mixhive.rescue.status', module: 'content', targetType: 'rescue_request', targetIdParam: 'id' })
  async updateRescueStatus(
    @Param(new ZodValidationPipe(mixhiveRescueParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(mixhiveRescueUpdateSchema)) body: { status: string; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.business.updateRescueStatus(params.id, body.status, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.request };
  }
}
