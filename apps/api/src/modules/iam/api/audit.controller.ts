import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { auditLogQuerySchema } from '@vocalhive/contracts';
import { ZodValidationPipe } from '../../../platform/api/zod-validation.pipe.js';
import { RequirePermission } from '../../../platform/api/auth-metadata.js';
import { AuditService } from '../infrastructure/audit.service.js';

interface AuditQuery {
  page: number;
  pageSize: number;
  actorId?: string;
  actorEmail?: string;
  search?: string;
  category?: 'all' | 'security' | 'finance' | 'content';
  action?: string;
  module?: string;
  targetType?: string;
  targetId?: string;
  from?: string;
  to?: string;
}

@ApiTags('IAM')
@Controller('api/v1/admin/audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermission('platform.audit_logs.view')
  @ApiOperation({ summary: 'Query audit logs with filters (actor, action, module, target, date range)' })
  async list(@Query(new ZodValidationPipe(auditLogQuerySchema)) query: AuditQuery) {
    const result = await this.audit.list(query);
    return { data: result.items, meta: result.meta };
  }
}
