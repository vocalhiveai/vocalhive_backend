import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { createRoleSchema, sessionParamsSchema, updateRoleSchema } from '@vocalhive/contracts';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import {
  AuditAction,
  RequirePermission,
  RequireStepUp,
  requestContext,
  type RequestActor,
} from '../../../platform/api/auth-metadata.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { RolesService, type CreateRoleInput, type UpdateRoleInput } from '../application/roles.service.js';

function actorOf(request: FastifyRequest): RequestActor {
  const actor = requestContext(request).actor;
  if (!actor) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
  return actor;
}

@ApiTags('IAM')
@Controller('api/v1/admin')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('roles')
  @RequirePermission('people.roles.view')
  @ApiOperation({ summary: 'List roles with their permission keys and user counts' })
  async listRoles() {
    const roles = await this.roles.listRoles();
    return { data: roles, meta: { total: roles.length } };
  }

  @Get('roles/access-review')
  @RequirePermission('people.roles.view')
  @ApiOperation({ summary: 'High-risk permissions, privileged admins and unused roles' })
  async accessReview() {
    return { data: await this.roles.accessReview() };
  }

  @Get('permissions')
  @RequirePermission('people.roles.view')
  @ApiOperation({ summary: 'List the permission catalog and role-permission matrix entries' })
  async listPermissions() {
    const permissions = await this.roles.listPermissions();
    return { data: permissions, meta: { total: permissions.length } };
  }

  @Post('roles')
  @RequirePermission('people.roles.manage')
  @RequireStepUp()
  @AuditAction({ action: 'people.roles.create', module: 'people', targetType: 'role' })
  @ApiOperation({ summary: 'Create a custom role with permissions (high-risk)' })
  async createRole(
    @Body(new ZodValidationPipe(createRoleSchema)) body: CreateRoleInput,
    @Req() request: FastifyRequest,
  ) {
    return { data: await this.roles.createRole(actorOf(request), body) };
  }

  @Patch('roles/:id')
  @RequirePermission('people.roles.manage')
  @RequireStepUp()
  @AuditAction({ action: 'people.roles.update', module: 'people', targetType: 'role', targetIdParam: 'id' })
  @ApiOperation({ summary: 'Rename or change permissions of a custom role (high-risk)' })
  async updateRole(
    @Param(new ZodValidationPipe(sessionParamsSchema)) params: { id: string },
    @Body(new ZodValidationPipe(updateRoleSchema)) body: UpdateRoleInput,
    @Req() request: FastifyRequest,
  ) {
    const result = await this.roles.updateRole(actorOf(request), params.id, body);
    requestContext(request).auditBefore = result.before;
    return { data: result.role };
  }
}
