import { Injectable } from '@nestjs/common';
import {
  adminSessions,
  adminUsers,
  and,
  count,
  desc,
  eq,
  gt,
  ilike,
  isNull,
  loginAttempts,
  or,
  refreshTokens,
  roles,
  sql,
  type SQL,
} from '@vocalhive/db';
import { KernelError } from '../../../platform/domain/errors.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import type { LoginAttemptsQuery, SecuritySessionsQuery } from '@vocalhive/contracts';

function pageMeta(total: number, page: number, pageSize: number) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

function mapSession(row: {
  id: string;
  adminUserId: string;
  adminEmail: string | null;
  adminName: string | null;
  ip: string | null;
  userAgent: string | null;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}) {
  const active = row.revokedAt === null && row.expiresAt.getTime() > Date.now();
  return {
    id: row.id,
    adminUserId: row.adminUserId,
    adminEmail: row.adminEmail ?? 'Unknown admin',
    adminName: row.adminName ?? 'Unknown admin',
    ip: row.ip,
    userAgent: row.userAgent,
    lastSeenAt: row.lastSeenAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    status: active ? 'active' : row.revokedAt ? 'revoked' : 'expired',
  };
}

/**
 * IAM public security queries for the Platform Security Center.
 * Governance calls this service instead of reading IAM tables directly.
 */
@Injectable()
export class AdminSecurityService {
  constructor(private readonly database: DatabaseService) {}

  async overview() {
    const db = this.database.db;
    const [sessionRows, adminRows, attemptRows, lockedRows] = await Promise.all([
      db
        .select({
          active: sql<number>`count(*) FILTER (WHERE ${adminSessions.revokedAt} IS NULL AND ${adminSessions.expiresAt} > now())::int`,
          total: sql<number>`count(*)::int`,
        })
        .from(adminSessions),
      db
        .select({
          total: sql<number>`count(*) FILTER (WHERE ${adminUsers.deletedAt} IS NULL)::int`,
          active: sql<number>`count(*) FILTER (WHERE ${adminUsers.deletedAt} IS NULL AND ${adminUsers.status} = 'active')::int`,
          twoFactor: sql<number>`count(*) FILTER (WHERE ${adminUsers.deletedAt} IS NULL AND ${adminUsers.totpEnabled} = true)::int`,
          suspended: sql<number>`count(*) FILTER (WHERE ${adminUsers.deletedAt} IS NULL AND ${adminUsers.status} = 'suspended')::int`,
        })
        .from(adminUsers),
      db
        .select({
          total: sql<number>`count(*)::int`,
          success: sql<number>`count(*) FILTER (WHERE ${loginAttempts.success} = true)::int`,
          failed: sql<number>`count(*) FILTER (WHERE ${loginAttempts.success} = false)::int`,
        })
        .from(loginAttempts),
      db
        .select({ value: count() })
        .from(adminUsers)
        .where(and(sql`${adminUsers.deletedAt} IS NULL`, sql`${adminUsers.lockedUntil} > now()`)),
    ]);
    const admins = adminRows[0];
    const totalAdmins = Number(admins?.total ?? 0);
    const twoFactor = Number(admins?.twoFactor ?? 0);
    const sessions = sessionRows[0];
    const attempts = attemptRows[0];
    return {
      activeSessions: Number(sessions?.active ?? 0),
      totalSessions: Number(sessions?.total ?? 0),
      adminUsers: totalAdmins,
      activeAdmins: Number(admins?.active ?? 0),
      suspendedAdmins: Number(admins?.suspended ?? 0),
      twoFactorEnabled: twoFactor,
      twoFactorCoveragePercent: totalAdmins > 0 ? Math.round((twoFactor / totalAdmins) * 100) : 0,
      lockedAdmins: Number(lockedRows[0]?.value ?? 0),
      loginAttempts: Number(attempts?.total ?? 0),
      successfulLogins: Number(attempts?.success ?? 0),
      failedLogins: Number(attempts?.failed ?? 0),
    };
  }

  async listSessions(query: SecuritySessionsQuery) {
    const db = this.database.db;
    const conditions: SQL[] = [];
    if (query.status === 'active') {
      conditions.push(isNull(adminSessions.revokedAt), gt(adminSessions.expiresAt, new Date()));
    } else if (query.status === 'revoked') {
      conditions.push(sql`(${adminSessions.revokedAt} IS NOT NULL OR ${adminSessions.expiresAt} <= now())`);
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      const match = or(ilike(adminUsers.email, pattern), ilike(adminUsers.fullName, pattern), ilike(adminSessions.ip, pattern));
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      db
        .select({ value: count() })
        .from(adminSessions)
        .leftJoin(adminUsers, eq(adminUsers.id, adminSessions.adminUserId))
        .where(where),
      db
        .select({
          id: adminSessions.id,
          adminUserId: adminSessions.adminUserId,
          adminEmail: adminUsers.email,
          adminName: adminUsers.fullName,
          ip: adminSessions.ip,
          userAgent: adminSessions.userAgent,
          lastSeenAt: adminSessions.lastSeenAt,
          expiresAt: adminSessions.expiresAt,
          revokedAt: adminSessions.revokedAt,
          createdAt: adminSessions.createdAt,
        })
        .from(adminSessions)
        .leftJoin(adminUsers, eq(adminUsers.id, adminSessions.adminUserId))
        .where(where)
        .orderBy(desc(adminSessions.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return { items: rows.map(mapSession), meta: pageMeta(Number(totalRows[0]?.value ?? 0), query.page, query.pageSize) };
  }

  async revokeSession(id: string) {
    const db = this.database.db;
    const rows = await db.select().from(adminSessions).where(eq(adminSessions.id, id)).limit(1);
    const session = rows[0];
    if (!session) throw new KernelError('NOT_FOUND', 'Session not found', 404);
    const now = new Date();
    if (!session.revokedAt) {
      await db.update(adminSessions).set({ revokedAt: now }).where(eq(adminSessions.id, id));
    }
    if (session.refreshTokenId) {
      await db
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.id, session.refreshTokenId), isNull(refreshTokens.revokedAt)));
    }
    return { id, status: 'revoked', revokedAt: session.revokedAt ?? now };
  }

  async listLoginAttempts(query: LoginAttemptsQuery) {
    const db = this.database.db;
    const conditions: SQL[] = [];
    if (query.result === 'success') conditions.push(eq(loginAttempts.success, true));
    if (query.result === 'failed') conditions.push(eq(loginAttempts.success, false));
    if (query.search) {
      const pattern = `%${query.search}%`;
      const match = or(ilike(loginAttempts.email, pattern), ilike(loginAttempts.ip, pattern), ilike(loginAttempts.reason, pattern));
      if (match) conditions.push(match);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(loginAttempts).where(where),
      db
        .select()
        .from(loginAttempts)
        .where(where)
        .orderBy(desc(loginAttempts.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        email: row.email,
        adminUserId: row.adminUserId,
        ip: row.ip,
        userAgent: row.userAgent,
        success: row.success,
        reason: row.reason,
        createdAt: row.createdAt,
      })),
      meta: pageMeta(Number(totalRows[0]?.value ?? 0), query.page, query.pageSize),
    };
  }

  async listRoleOptions() {
    const rows = await this.database.db
      .select({ id: roles.id, key: roles.key, name: roles.name })
      .from(roles)
      .where(isNull(roles.deletedAt))
      .orderBy(roles.name);
    return rows;
  }
}
