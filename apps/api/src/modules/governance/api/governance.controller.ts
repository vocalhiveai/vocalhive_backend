import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  alertRuleCreateSchema,
  alertRuleParamsSchema,
  alertRuleUpdateSchema,
  alertRulesQuerySchema,
  brandingAssetSchema,
  errorEventsQuerySchema,
  errorIssueParamsSchema,
  errorIssueUpdateSchema,
  errorIssuesQuerySchema,
  featureFlagParamsSchema,
  featureFlagUpdateSchema,
  governanceSettingsUpdateSchema,
  incidentCreateSchema,
  incidentParamsSchema,
  incidentUpdateSchema,
  ipAllowlistCreateSchema,
  ipAllowlistParamsSchema,
  ipAllowlistUpdateSchema,
  loginAttemptsQuerySchema,
  monitoringQueueActionSchema,
  monitoringQueueParamsSchema,
  monitoringQueueQuerySchema,
  securitySessionParamsSchema,
  securitySessionRevokeSchema,
  securitySessionsQuerySchema,
  twoFactorPolicySchema,
  type AlertRuleCreate,
  type AlertRuleUpdate,
  type BrandingAssetInput,
  type ErrorIssuesQuery,
  type GovernanceSettingCategory,
  type IncidentCreate,
  type IpAllowlistCreate,
  type LoginAttemptsQuery,
  type MonitoringQueueAction,
  type SecuritySessionsQuery,
  type TwoFactorPolicyInput,
} from '@vocalhive/contracts';
import type { FastifyRequest } from 'fastify';
import {
  AuditAction,
  RequirePermission,
  RequireStepUp,
  requestContext,
  type RequestActor,
} from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { GovernanceService } from '../application/governance.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

function requiredReason(reason: string | undefined): string {
  const trimmed = (reason ?? '').trim();
  if (trimmed.length < 2) throw new KernelError('VALIDATION_ERROR', 'A reason with at least 2 characters is required', 400);
  return trimmed;
}

@ApiTags('Governance')
@Controller('api/v1/admin/governance')
export class GovernanceController {
  constructor(private readonly governance: GovernanceService) {}

  // ------------------------------------------------------------ Settings

  @Get('settings')
  @RequirePermission('platform.settings.read')
  @ApiOperation({ summary: 'System settings by category, feature flags and 2FA policy' })
  async getSettings() {
    return { data: await this.governance.getSettings() };
  }

  @Patch('settings')
  @RequirePermission('platform.settings.write')
  @RequireStepUp()
  @AuditAction({ action: 'governance.settings.update', module: 'platform', targetType: 'system_settings' })
  @ApiOperation({ summary: 'Update one settings category (step-up required, cached in Redis)' })
  async updateSettings(
    @Req() request: FastifyRequest,
    @Body(new ZodValidationPipe(governanceSettingsUpdateSchema))
    body: { category: GovernanceSettingCategory; values: Record<string, unknown>; reason: string },
  ) {
    const result = await this.governance.updateSettings(actorOf(request), body);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  @Patch('feature-flags/:key')
  @RequirePermission('platform.settings.write')
  @RequireStepUp()
  @AuditAction({ action: 'governance.feature_flag.update', module: 'platform', targetType: 'feature_flag' })
  @ApiOperation({ summary: 'Enable or disable a feature flag (step-up required)' })
  async updateFeatureFlag(
    @Req() request: FastifyRequest,
    @Param(new ZodValidationPipe(featureFlagParamsSchema)) params: { key: string },
    @Body(new ZodValidationPipe(featureFlagUpdateSchema)) body: { enabled?: boolean; description?: string | null; reason: string },
  ) {
    const result = await this.governance.updateFeatureFlag(actorOf(request), params.key, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  @Post('settings/branding-asset')
  @HttpCode(200)
  @RequirePermission('platform.settings.write')
  @RequireStepUp()
  @AuditAction({ action: 'governance.branding.upload', module: 'platform', targetType: 'branding_asset' })
  @ApiOperation({ summary: 'Upload a logo or favicon to local S3 storage and update branding' })
  async uploadBrandingAsset(
    @Req() request: FastifyRequest,
    @Body(new ZodValidationPipe(brandingAssetSchema)) body: BrandingAssetInput,
  ) {
    const result = await this.governance.uploadBrandingAsset(actorOf(request), body);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  // ------------------------------------------------------------ Security center

  @Get('security/overview')
  @RequirePermission('platform.security.view')
  @ApiOperation({ summary: 'Security overview, recent security events, 2FA coverage and role options' })
  async securityOverview() {
    return { data: await this.governance.securityOverview() };
  }

  @Get('security/sessions')
  @RequirePermission('platform.security.view')
  @ApiOperation({ summary: 'List admin sessions with active/revoked filter and search' })
  async listSessions(@Query(new ZodValidationPipe(securitySessionsQuerySchema)) query: SecuritySessionsQuery) {
    const result = await this.governance.listSessions(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('security/sessions/:id/revoke')
  @HttpCode(200)
  @RequirePermission('platform.security.manage')
  @RequireStepUp()
  @AuditAction({ action: 'governance.security.session.revoke', module: 'platform', targetType: 'admin_session', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Revoke an admin session (step-up required)' })
  async revokeSession(
    @Req() request: FastifyRequest,
    @Param(new ZodValidationPipe(securitySessionParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(securitySessionRevokeSchema)) body: { reason: string },
  ) {
    const result = await this.governance.revokeSession(actorOf(request), params.id, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  @Get('security/login-attempts')
  @RequirePermission('platform.security.view')
  @ApiOperation({ summary: 'List admin login attempts with success/failed filter and search' })
  async listLoginAttempts(@Query(new ZodValidationPipe(loginAttemptsQuerySchema)) query: LoginAttemptsQuery) {
    const result = await this.governance.listLoginAttempts(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('security/ip-allowlist')
  @RequirePermission('platform.security.view')
  @ApiOperation({ summary: 'List IP allowlist rules' })
  async listIpAllowlist() {
    return { data: await this.governance.listIpAllowlist() };
  }

  @Post('security/ip-allowlist')
  @RequirePermission('platform.security.manage')
  @RequireStepUp()
  @AuditAction({ action: 'governance.security.allowlist.create', module: 'platform', targetType: 'ip_allowlist' })
  @ApiOperation({ summary: 'Add an IP allowlist rule (step-up required)' })
  async createIpAllowlist(
    @Req() request: FastifyRequest,
    @Body(new ZodValidationPipe(ipAllowlistCreateSchema)) body: IpAllowlistCreate,
  ) {
    const result = await this.governance.createIpAllowlist(actorOf(request), body);
    return { data: result.data };
  }

  @Patch('security/ip-allowlist/:id')
  @RequirePermission('platform.security.manage')
  @RequireStepUp()
  @AuditAction({ action: 'governance.security.allowlist.update', module: 'platform', targetType: 'ip_allowlist', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Update an IP allowlist rule (step-up required)' })
  async updateIpAllowlist(
    @Req() request: FastifyRequest,
    @Param(new ZodValidationPipe(ipAllowlistParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(ipAllowlistUpdateSchema))
    body: { cidr?: string; label?: string | null; isActive?: boolean; reason: string },
  ) {
    const result = await this.governance.updateIpAllowlist(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  @Delete('security/ip-allowlist/:id')
  @RequirePermission('platform.security.manage')
  @RequireStepUp()
  @AuditAction({ action: 'governance.security.allowlist.delete', module: 'platform', targetType: 'ip_allowlist', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Delete an IP allowlist rule (step-up required)' })
  async deleteIpAllowlist(
    @Req() request: FastifyRequest,
    @Param(new ZodValidationPipe(ipAllowlistParamsSchema)) params: { id: string },
    @Query('reason') reason: string | undefined,
  ) {
    const result = await this.governance.deleteIpAllowlist(actorOf(request), params.id, requiredReason(reason));
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  @Patch('security/2fa-policy')
  @RequirePermission('platform.security.manage')
  @RequireStepUp()
  @AuditAction({ action: 'governance.security.2fa_policy.update', module: 'platform', targetType: 'two_factor_policy' })
  @ApiOperation({ summary: 'Update the 2FA enforcement policy (step-up required)' })
  async updateTwoFactorPolicy(
    @Req() request: FastifyRequest,
    @Body(new ZodValidationPipe(twoFactorPolicySchema)) body: TwoFactorPolicyInput,
  ) {
    const result = await this.governance.updateTwoFactorPolicy(actorOf(request), body);
    requestContext(request).auditBefore = result.before as unknown as Record<string, unknown>;
    return { data: result.data };
  }

  // ------------------------------------------------------------ Monitoring

  @Get('monitoring')
  @RequirePermission('platform.monitoring.view')
  @ApiOperation({ summary: 'Live services, BullMQ queues, database, Redis and incident snapshot' })
  async monitoringOverview() {
    return { data: await this.governance.monitoringOverview() };
  }

  @Get('monitoring/queues/:queue/jobs')
  @RequirePermission('platform.monitoring.view')
  @ApiOperation({ summary: 'List jobs in one queue state (failed, completed, delayed, active, waiting)' })
  async queueJobs(
    @Param(new ZodValidationPipe(monitoringQueueParamsSchema)) params: { queue: string },
    @Query(new ZodValidationPipe(monitoringQueueQuerySchema))
    query: { state: 'failed' | 'completed' | 'delayed' | 'active' | 'waiting'; limit: number },
  ) {
    return { data: await this.governance.listQueueJobs(params.queue, query) };
  }

  @Post('monitoring/queues/:queue/action')
  @HttpCode(200)
  @RequirePermission('platform.monitoring.view')
  @AuditAction({ action: 'governance.monitoring.queue.action', module: 'platform', targetType: 'queue' })
  @ApiOperation({ summary: 'Retry one failed job or drain failed jobs from a queue' })
  async queueAction(
    @Req() request: FastifyRequest,
    @Param(new ZodValidationPipe(monitoringQueueParamsSchema)) params: { queue: string },
    @Body(new ZodValidationPipe(monitoringQueueActionSchema)) body: MonitoringQueueAction,
  ) {
    const result = await this.governance.queueAction(actorOf(request), params.queue, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  @Post('monitoring/incidents')
  @RequirePermission('platform.monitoring.view')
  @AuditAction({ action: 'governance.monitoring.incident.create', module: 'platform', targetType: 'incident' })
  @ApiOperation({ summary: 'Open a new incident' })
  async createIncident(@Req() request: FastifyRequest, @Body(new ZodValidationPipe(incidentCreateSchema)) body: IncidentCreate) {
    const result = await this.governance.createIncident(actorOf(request), body);
    return { data: result.data };
  }

  @Patch('monitoring/incidents/:id')
  @RequirePermission('platform.monitoring.view')
  @AuditAction({ action: 'governance.monitoring.incident.update', module: 'platform', targetType: 'incident', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Update an incident status (open, monitoring, resolved)' })
  async updateIncident(
    @Req() request: FastifyRequest,
    @Param(new ZodValidationPipe(incidentParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(incidentUpdateSchema)) body: { status: 'open' | 'monitoring' | 'resolved'; reason: string },
  ) {
    const result = await this.governance.updateIncident(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  // ------------------------------------------------------------ Error logs

  @Get('errors/issues')
  @RequirePermission('platform.error_logs.view')
  @ApiOperation({ summary: 'List grouped error issues from Sentry or the local error_issues store' })
  async listErrorIssues(@Query(new ZodValidationPipe(errorIssuesQuerySchema)) query: ErrorIssuesQuery) {
    const result = await this.governance.listErrorIssues(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('errors/issues/:id')
  @RequirePermission('platform.error_logs.view')
  @ApiOperation({ summary: 'Error issue detail with recent events and stack traces' })
  async getErrorIssue(@Param(new ZodValidationPipe(errorIssueParamsSchema)) params: { id: string }) {
    return { data: await this.governance.getErrorIssue(params.id) };
  }

  @Patch('errors/issues/:id')
  @RequirePermission('platform.error_logs.manage')
  @AuditAction({ action: 'governance.errors.issue.update', module: 'platform', targetType: 'error_issue', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Update error issue status or assignee' })
  async updateErrorIssue(
    @Req() request: FastifyRequest,
    @Param(new ZodValidationPipe(errorIssueParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(errorIssueUpdateSchema))
    body: { status?: string; assigneeId?: string | null; reason: string },
  ) {
    const result = await this.governance.updateErrorIssue(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  @Get('errors/events')
  @RequirePermission('platform.error_logs.view')
  @ApiOperation({ summary: 'List error events with stack traces and request IDs' })
  async listErrorEvents(
    @Query(new ZodValidationPipe(errorEventsQuerySchema)) query: { page: number; pageSize: number; issueId?: string; search?: string },
  ) {
    const result = await this.governance.listErrorEvents(query);
    return { data: result.items, meta: result.meta };
  }

  @Get('errors/alert-rules')
  @RequirePermission('platform.error_logs.view')
  @ApiOperation({ summary: 'List error alert rules' })
  async listAlertRules(
    @Query(new ZodValidationPipe(alertRulesQuerySchema)) query: { page: number; pageSize: number; search?: string; active?: 'true' | 'false' },
  ) {
    const result = await this.governance.listAlertRules(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('errors/alert-rules')
  @RequirePermission('platform.error_logs.manage')
  @AuditAction({ action: 'governance.errors.alert_rule.create', module: 'platform', targetType: 'alert_rule' })
  @ApiOperation({ summary: 'Create an error alert rule' })
  async createAlertRule(@Req() request: FastifyRequest, @Body(new ZodValidationPipe(alertRuleCreateSchema)) body: AlertRuleCreate) {
    const result = await this.governance.createAlertRule(actorOf(request), body);
    return { data: result.data };
  }

  @Patch('errors/alert-rules/:id')
  @RequirePermission('platform.error_logs.manage')
  @AuditAction({ action: 'governance.errors.alert_rule.update', module: 'platform', targetType: 'alert_rule', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Update an error alert rule' })
  async updateAlertRule(
    @Req() request: FastifyRequest,
    @Param(new ZodValidationPipe(alertRuleParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(alertRuleUpdateSchema)) body: AlertRuleUpdate,
  ) {
    const result = await this.governance.updateAlertRule(params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }

  @Delete('errors/alert-rules/:id')
  @RequirePermission('platform.error_logs.manage')
  @AuditAction({ action: 'governance.errors.alert_rule.delete', module: 'platform', targetType: 'alert_rule', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Delete an error alert rule' })
  async deleteAlertRule(
    @Req() request: FastifyRequest,
    @Param(new ZodValidationPipe(alertRuleParamsSchema)) params: { id: string },
    @Query('reason') reason: string | undefined,
  ) {
    requiredReason(reason);
    const result = await this.governance.deleteAlertRule(params.id);
    requestContext(request).auditBefore = result.before;
    return { data: result.data };
  }
}
