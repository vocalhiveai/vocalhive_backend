import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  studioGenerationFlagSchema,
  studioGenerationParamsSchema,
  studioGenerationReasonSchema,
  studioGenerationsQuerySchema,
  studioModelParamsSchema,
  studioModelUpdateSchema,
  studioPricingParamsSchema,
  studioPricingUpdateSchema,
  studioProviderCreateSchema,
  studioProviderParamsSchema,
  studioProviderUpdateSchema,
  studioQuotaParamsSchema,
  studioQuotaUpdateSchema,
  studioVideoActionSchema,
  studioVideoParamsSchema,
  studioVideosQuerySchema,
  studioVoiceProfileParamsSchema,
  studioVoiceProfileRemoveSchema,
  type StudioGenerationsQuery,
  type StudioModelUpdate,
  type StudioPricingUpdate,
  type StudioProviderCreate,
  type StudioProviderUpdate,
  type StudioQuotaUpdate,
  type StudioVideosQuery,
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
import { StudioCatalogService } from '../application/studio-catalog.service.js';
import { StudioGenerationsService } from '../application/studio-generations.service.js';
import { StudioVideosService } from '../application/studio-videos.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('Vocal Studio')
@Controller('api/v1/admin/studio')
export class StudioController {
  constructor(
    private readonly catalog: StudioCatalogService,
    private readonly generations: StudioGenerationsService,
    private readonly videos: StudioVideosService,
  ) {}

  @Get('overview')
  @RequirePermission('content.vocal_studio.view')
  @ApiOperation({ summary: 'Vocal Studio overview KPIs, trend, model usage, queue health and flagged output' })
  async overview() {
    return { data: await this.generations.overview() };
  }

  @Get('generations')
  @RequirePermission('content.vocal_studio.view')
  @ApiOperation({ summary: 'List Vocal Studio generations with filters and counters' })
  async listGenerations(@Query(new ZodValidationPipe(studioGenerationsQuerySchema)) query: StudioGenerationsQuery) {
    const result = await this.generations.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('generations/:id')
  @RequirePermission('content.vocal_studio.view')
  @ApiOperation({ summary: 'Generation detail with prompt, events, preview URL and refund state' })
  async getGeneration(@Param(new ZodValidationPipe(studioGenerationParamsSchema)) params: { id: string }) {
    return { data: await this.generations.detail(params.id) };
  }

  @Post('generations/:id/retry')
  @HttpCode(200)
  @RequirePermission('content.vocal_studio.manage')
  @AuditAction({ action: 'content.studio.generation.retry', module: 'content', targetType: 'studio_generation', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Retry a failed generation through the provider adapter and refund captured coins on failure' })
  async retryGeneration(
    @Param(new ZodValidationPipe(studioGenerationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioGenerationReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.generations.retry(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.generation };
  }

  @Post('generations/:id/flag')
  @HttpCode(200)
  @RequirePermission('content.vocal_studio.manage')
  @AuditAction({ action: 'content.studio.generation.flag', module: 'content', targetType: 'studio_generation', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Flag or unflag a generation output' })
  async flagGeneration(
    @Param(new ZodValidationPipe(studioGenerationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioGenerationFlagSchema)) body: { flagged: boolean; reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.generations.setFlagged(actorOf(request), params.id, body.flagged, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.generation };
  }

  @Post('generations/:id/remove')
  @HttpCode(200)
  @RequirePermission('content.vocal_studio.manage')
  @AuditAction({ action: 'content.studio.generation.remove', module: 'content', targetType: 'studio_generation', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Remove a generation output and mark it cancelled' })
  async removeGeneration(
    @Param(new ZodValidationPipe(studioGenerationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioGenerationReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.generations.remove(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.generation };
  }

  @Post('generations/:id/refund')
  @HttpCode(200)
  @RequirePermission('content.vocal_studio.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.studio.generation.refund', module: 'content', targetType: 'studio_generation', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Refund a generation coin cost through the finance ledger (needs step-up)' })
  async refundGeneration(
    @Param(new ZodValidationPipe(studioGenerationParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioGenerationReasonSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.generations.refund(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.generation };
  }

  @Get('providers')
  @RequirePermission('content.ai_providers.view')
  @ApiOperation({ summary: 'List AI providers with masked keys, metrics and model catalogue' })
  async listProviders() {
    return { data: await this.catalog.listProviders() };
  }

  @Post('providers')
  @RequirePermission('content.ai_providers.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.studio.provider.create', module: 'content', targetType: 'ai_provider' })
  @ApiOperation({ summary: 'Add an AI provider (needs step-up; starts disabled)' })
  async createProvider(
    @Body(new ZodValidationPipe(studioProviderCreateSchema)) body: StudioProviderCreate,
    @Req() request: FastifyRequest,
  ) {
    const provider = await this.catalog.createProvider(body);
    requestContext(request).auditBefore = { key: body.key, name: body.name, routingWeight: body.routingWeight };
    return { data: provider };
  }

  @Patch('providers/:id')
  @RequirePermission('content.ai_providers.manage')
  @RequireStepUp()
  @AuditAction({ action: 'content.studio.provider.update', module: 'content', targetType: 'ai_provider', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Update provider status, routing weight, key or base URL (needs step-up)' })
  async updateProvider(
    @Param(new ZodValidationPipe(studioProviderParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioProviderUpdateSchema)) body: StudioProviderUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.catalog.updateProvider(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.provider };
  }

  @Post('providers/:id/test')
  @HttpCode(200)
  @RequirePermission('content.ai_providers.manage')
  @AuditAction({ action: 'content.studio.provider.test', module: 'content', targetType: 'ai_provider', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Test an AI provider connection through the provider adapter' })
  async testProvider(@Param(new ZodValidationPipe(studioProviderParamsSchema)) params: { id: string }) {
    return { data: await this.catalog.testProvider(params.id) };
  }

  @Get('pricing')
  @RequirePermission('content.vocal_studio.view')
  @ApiOperation({ summary: 'Model catalogue, V-Coin prices and coin-to-currency reference rate' })
  async pricing() {
    return { data: await this.catalog.pricing() };
  }

  @Patch('pricing/:key')
  @RequirePermission('content.vocal_studio.manage')
  @AuditAction({ action: 'content.studio.pricing.update', module: 'content', targetType: 'fee_rule' })
  @ApiOperation({ summary: 'Change a Studio V-Coin price' })
  async updatePricing(
    @Param(new ZodValidationPipe(studioPricingParamsSchema)) params: { key: string },
    @Body(new ZodValidationPipe(studioPricingUpdateSchema)) body: StudioPricingUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.catalog.updatePricing(params.key, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.fee };
  }

  @Patch('models/:id')
  @RequirePermission('content.vocal_studio.manage')
  @AuditAction({ action: 'content.studio.model.update', module: 'content', targetType: 'ai_model', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Enable or disable a Studio model' })
  async updateModel(
    @Param(new ZodValidationPipe(studioModelParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioModelUpdateSchema)) body: StudioModelUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.catalog.updateModel(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.model };
  }

  @Get('voice-profiles')
  @RequirePermission('content.vocal_studio.view')
  @ApiOperation({ summary: 'List voice profiles with owner, consent state and status' })
  async listVoiceProfiles() {
    return { data: await this.catalog.listVoiceProfiles() };
  }

  @Post('voice-profiles/:id/remove')
  @HttpCode(200)
  @RequirePermission('content.vocal_studio.manage')
  @AuditAction({ action: 'content.studio.voice_profile.remove', module: 'content', targetType: 'voice_profile', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Soft-delete a voice profile with a reason' })
  async removeVoiceProfile(
    @Param(new ZodValidationPipe(studioVoiceProfileParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioVoiceProfileRemoveSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.catalog.removeVoiceProfile(params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.profile };
  }

  @Get('quotas')
  @RequirePermission('content.vocal_studio.view')
  @ApiOperation({ summary: 'Usage quotas with spending and provider alerts' })
  async quotas() {
    return { data: await this.catalog.quotas() };
  }

  @Patch('quotas/:id')
  @RequirePermission('content.vocal_studio.manage')
  @AuditAction({ action: 'content.studio.quota.update', module: 'content', targetType: 'usage_quota', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Update per-user or global Studio limits' })
  async updateQuota(
    @Param(new ZodValidationPipe(studioQuotaParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioQuotaUpdateSchema)) body: StudioQuotaUpdate,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.catalog.updateQuota(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.quota };
  }

  @Get('music-videos')
  @RequirePermission('content.music_videos.view')
  @ApiOperation({ summary: 'List music videos with processing, published and reported views' })
  async listVideos(@Query(new ZodValidationPipe(studioVideosQuerySchema)) query: StudioVideosQuery) {
    const result = await this.videos.list(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('music-videos/:id')
  @RequirePermission('content.music_videos.view')
  @ApiOperation({ summary: 'Music video detail with signed preview URL' })
  async getVideo(@Param(new ZodValidationPipe(studioVideoParamsSchema)) params: { id: string }) {
    return { data: await this.videos.detail(params.id) };
  }

  @Post('music-videos/:id/publish')
  @HttpCode(200)
  @RequirePermission('content.music_videos.manage')
  @AuditAction({ action: 'content.music_videos.publish', module: 'content', targetType: 'music_video', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Publish a completed music video' })
  async publishVideo(
    @Param(new ZodValidationPipe(studioVideoParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioVideoActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.videos.publish(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.video };
  }

  @Post('music-videos/:id/reject')
  @HttpCode(200)
  @RequirePermission('content.music_videos.manage')
  @AuditAction({ action: 'content.music_videos.reject', module: 'content', targetType: 'music_video', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Reject a music video with a reason' })
  async rejectVideo(
    @Param(new ZodValidationPipe(studioVideoParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioVideoActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.videos.reject(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.video };
  }

  @Post('music-videos/:id/retry')
  @HttpCode(200)
  @RequirePermission('content.music_videos.manage')
  @AuditAction({ action: 'content.music_videos.retry', module: 'content', targetType: 'music_video', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Retry music video processing through the provider adapter' })
  async retryVideo(
    @Param(new ZodValidationPipe(studioVideoParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioVideoActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.videos.retry(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.video };
  }

  @Post('music-videos/:id/remove')
  @HttpCode(200)
  @RequirePermission('content.music_videos.manage')
  @AuditAction({ action: 'content.music_videos.remove', module: 'content', targetType: 'music_video', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Soft-delete a music video with a reason' })
  async removeVideo(
    @Param(new ZodValidationPipe(studioVideoParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(studioVideoActionSchema)) body: { reason: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.videos.remove(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.video };
  }
}
