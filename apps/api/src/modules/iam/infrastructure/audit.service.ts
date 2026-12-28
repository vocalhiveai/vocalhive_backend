import { Inject, Injectable } from '@nestjs/common';
import { and, auditLogs, count, desc, eq, gte, ilike, lte, or, type SQL } from '@vocalhive/db';
import type { Logger } from 'pino';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { APP_LOGGER } from '../../../platform/infrastructure/logger.js';

export interface AuditRecordInput {
  actorId?: string | null;
  actorType?: string;
  actorEmail?: string | null;
  action: string;
  module?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface AuditListFilter {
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

const SENSITIVE_KEY = /pass(word|code)?$|password|passcode|token|secret|recovery|hash|authorization|cookie|csrf|api[-_]?key|private[-_]?key|totp|otpauth|accepturl|inviteurl|credential/i;
const MAX_DEPTH = 8;

/** Recursively redact secrets and credentials before they reach audit_logs. */
export function redactJson(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (depth > MAX_DEPTH) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.map((item) => redactJson(item, depth + 1));
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : redactJson(item, depth + 1);
    }
    return output;
  }
  if (typeof value === 'string' && value.length > 2000) return `${value.slice(0, 2000)}…`;
  return value;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === undefined || value === null) return null;
  const redacted = redactJson(value);
  if (redacted !== null && typeof redacted === 'object' && !Array.isArray(redacted)) {
    return redacted as Record<string, unknown>;
  }
  return { value: redacted };
}

/** Append-only audit writer and filtered reader for the console audit trail. */
@Injectable()
export class AuditService {
  constructor(
    private readonly database: DatabaseService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  async record(input: AuditRecordInput): Promise<void> {
    try {
      await this.database.db.insert(auditLogs).values({
        actorId: input.actorId ?? null,
        actorType: input.actorType ?? 'admin',
        actorEmail: input.actorEmail ?? null,
        action: input.action,
        module: input.module ?? null,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        before: asRecord(input.before),
        after: asRecord(input.after),
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
        requestId: input.requestId ?? null,
      });
    } catch (error) {
      this.logger.error({ err: error instanceof Error ? error.message : String(error), action: input.action }, 'Audit log write failed');
      throw error;
    }
  }

  async list(filter: AuditListFilter): Promise<{
    items: Array<Record<string, unknown>>;
    meta: { page: number; pageSize: number; total: number; totalPages: number };
  }> {
    const conditions: SQL[] = [];
    if (filter.actorId) conditions.push(eq(auditLogs.actorId, filter.actorId));
    if (filter.actorEmail) conditions.push(ilike(auditLogs.actorEmail, `%${filter.actorEmail}%`));
    if (filter.search) {
      const pattern = `%${filter.search}%`;
      const match = or(
        ilike(auditLogs.action, pattern),
        ilike(auditLogs.actorEmail, pattern),
        ilike(auditLogs.targetType, pattern),
        ilike(auditLogs.ip, pattern),
        ilike(auditLogs.requestId, pattern),
      );
      if (match) conditions.push(match);
    }
    if (filter.action) conditions.push(ilike(auditLogs.action, `%${filter.action}%`));
    if (filter.module) conditions.push(eq(auditLogs.module, filter.module));
    if (filter.category === 'security') {
      const match = or(
        ilike(auditLogs.action, 'auth.%'),
        ilike(auditLogs.action, 'governance.security.%'),
        ilike(auditLogs.action, 'people.admins.%'),
      );
      if (match) conditions.push(match);
    } else if (filter.category === 'finance') {
      const match = or(eq(auditLogs.module, 'finance'), ilike(auditLogs.action, 'finance.%'), ilike(auditLogs.action, 'reports.%'));
      if (match) conditions.push(match);
    } else if (filter.category === 'content') {
      const match = or(
        eq(auditLogs.module, 'studio'),
        eq(auditLogs.module, 'library'),
        eq(auditLogs.module, 'mixhive'),
        eq(auditLogs.module, 'moderation'),
        eq(auditLogs.module, 'engagement'),
        ilike(auditLogs.action, 'content.%'),
        ilike(auditLogs.action, 'engagement.%'),
        ilike(auditLogs.action, 'mixhive.%'),
      );
      if (match) conditions.push(match);
    }
    if (filter.targetType) conditions.push(eq(auditLogs.targetType, filter.targetType));
    if (filter.targetId) conditions.push(eq(auditLogs.targetId, filter.targetId));
    if (filter.from) conditions.push(gte(auditLogs.createdAt, new Date(filter.from)));
    if (filter.to) conditions.push(lte(auditLogs.createdAt, new Date(filter.to)));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const totalRows = await this.database.db.select({ value: count() }).from(auditLogs).where(where);
    const total = Number(totalRows[0]?.value ?? 0);
    const rows = await this.database.db
      .select()
      .from(auditLogs)
      .where(where)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize);
    return {
      items: rows.map((row) => ({
        id: row.id,
        actorId: row.actorId,
        actorType: row.actorType,
        actorEmail: row.actorEmail,
        action: row.action,
        module: row.module,
        targetType: row.targetType,
        targetId: row.targetId,
        before: row.before,
        after: row.after,
        ip: row.ip,
        userAgent: row.userAgent,
        requestId: row.requestId,
        createdAt: row.createdAt,
      })),
      meta: {
        page: filter.page,
        pageSize: filter.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / filter.pageSize)),
      },
    };
  }
}
