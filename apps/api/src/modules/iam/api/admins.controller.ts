import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import {
  acceptInvitationSchema,
  adminActivityQuerySchema,
  adminListQuerySchema,
  invitationListQuerySchema,
  inviteAdminSchema,
  sessionParamsSchema,
  updateAdminRoleSchema,
  updateAdminStatusSchema,
} from '@vocalhive/contracts';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import {
  AuditAction,
  Public,
  RequirePermission,
  RequireStepUp,
  SkipAudit,
  requestContext,
  type RequestActor,
} from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { AdminUsersService, type AdminListQuery, type InvitationListQuery } from '../application/admin-users.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

function meta(request: FastifyRequest) {
  const ua = request.headers['user-agent'];
  return {
    ip: request.ip ?? null,
    userAgent: Array.isArray(ua) ? (ua[0] ?? null) : (ua ?? null),
    requestId: String(request.id ?? ''),
  };
}

@ApiTags('IAM')
@Controller('api/v1/admin/admins')
export class AdminsController {
  constructor(private readonly admins: AdminUsersService) {}

  @Get('invitations')
  @RequirePermission('people.admins.view')
  @ApiOperation({ summary: 'List admin invitations' })
  async listInvitations(@Query(new ZodValidationPipe(invitationListQuerySchema)) query: InvitationListQuery) {
    const result = await this.admins.listInvitations(query);
    return { data: result.items, meta: result.meta };
  }

  @Post('invitations')
  @RequirePermission('people.admins.manage')
  @RequireStepUp()
  @AuditAction({ action: 'people.admins.invite', module: 'people', targetType: 'admin_invitation' })
  @ApiOperation({ summary: 'Invite an admin user with a role (high-risk: needs step-up)' })
  async invite(
    @Body(new ZodValidationPipe(inviteAdminSchema)) body: { email: string; roleId: string; fullName?: string },
    @Req() request: FastifyRequest,
  ) {
    return { data: await this.admins.invite(actorOf(request), body) };
  }

  @Post('invitations/accept')
  @Public()
  @SkipAudit()
  @HttpCode(200)
  @ApiOperation({ summary: 'Accept an invitation and create the admin account' })
  async acceptInvitation(
    @Body(new ZodValidationPipe(acceptInvitationSchema)) body: { token: string; fullName: string; password: string },
    @Req() request: FastifyRequest,
  ) {
    return { data: await this.admins.acceptInvitation(body, meta(request)) };
  }

  @Post('invitations/:id/resend')
  @RequirePermission('people.admins.manage')
  @RequireStepUp()
  @HttpCode(200)
  @AuditAction({ action: 'people.admins.invitation_resend', module: 'people', targetType: 'admin_invitation', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Rotate the token and extend a pending invitation' })
  async resendInvitation(@Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string }) {
    return { data: await this.admins.resendInvitation(params.id) };
  }

  @Post('invitations/:id/revoke')
  @RequirePermission('people.admins.manage')
  @RequireStepUp()
  @HttpCode(200)
  @AuditAction({ action: 'people.admins.invitation_revoke', module: 'people', targetType: 'admin_invitation', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Revoke a pending invitation' })
  async revokeInvitation(@Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string }) {
    return { data: await this.admins.revokeInvitation(params.id) };
  }

  @Get()
  @RequirePermission('people.admins.view')
  @ApiOperation({ summary: 'List admin users' })
  async list(@Query(new ZodValidationPipe(adminListQuerySchema)) query: AdminListQuery) {
    const result = await this.admins.listAdmins(query);
    return { data: result.items, meta: result.meta };
  }

  @Get(':id')
  @RequirePermission('people.admins.view')
  @ApiOperation({ summary: 'Admin user detail with roles and recent login attempts' })
  async get(@Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string }) {
    return { data: await this.admins.getAdmin(params.id) };
  }

  @Get(':id/activity')
  @RequirePermission('people.admins.view')
  @ApiOperation({ summary: 'Audit activity for an admin user' })
  async activity(
    @Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string },
    @Query(new ZodValidationPipe(adminActivityQuerySchema)) query: { page: number; pageSize: number },
  ) {
    const result = await this.admins.listAdminActivity(params.id, query);
    return { data: result.items, meta: result.meta };
  }

  @Patch(':id/role')
  @RequirePermission('people.admins.manage')
  @RequireStepUp()
  @AuditAction({ action: 'people.admins.role_update', module: 'people', targetType: 'admin_user', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Change an admin user role (high-risk)' })
  async updateRole(
    @Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(updateAdminRoleSchema)) body: { roleId: string; reason?: string },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.admins.updateAdminRole(actorOf(request), params.id, body.roleId, body.reason);
    requestContext(request).auditBefore = result.before;
    return { data: result.admin };
  }

  @Get(':id/sessions')
  @RequirePermission('people.admins.view')
  @ApiOperation({ summary: 'List sessions for an admin user' })
  async sessions(@Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string }) {
    return { data: await this.admins.listAdminSessions(params.id) };
  }

  @Post(':id/revoke-sessions')
  @RequirePermission('people.admins.manage')
  @RequireStepUp()
  @HttpCode(200)
  @AuditAction({ action: 'people.admins.revoke_sessions', module: 'people', targetType: 'admin_user', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Force logout an admin user by revoking all their sessions (high-risk)' })
  async revokeSessions(@Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string }) {
    return { data: await this.admins.revokeAdminSessions(params.id) };
  }

  @Patch(':id/status')
  @RequirePermission('people.admins.manage')
  @RequireStepUp()
  @AuditAction({ action: 'people.admins.status_update', module: 'people', targetType: 'admin_user', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Suspend or reactivate an admin user (high-risk)' })
  async updateStatus(
    @Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(updateAdminStatusSchema)) body: { status: 'active' | 'suspended' },
    @Req() request: FastifyRequest,
  ) {
    const result = await this.admins.updateStatus(actorOf(request), params.id, body.status);
    requestContext(request).auditBefore = result.before;
    return { data: result.admin };
  }

  @Post(':id/unlock')
  @RequirePermission('people.admins.manage')
  @RequireStepUp()
  @HttpCode(200)
  @AuditAction({ action: 'people.admins.unlock', module: 'people', targetType: 'admin_user', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Clear login lockout for an admin user' })
  async unlock(@Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string }, @Req() request: FastifyRequest) {
    const result = await this.admins.unlockAdmin(params.id);
    requestContext(request).auditBefore = result.before;
    return { data: result.admin };
  }
}
