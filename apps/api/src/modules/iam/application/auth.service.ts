import { Inject, Injectable } from '@nestjs/common';
import {
  MAX_FAILED_LOGINS,
  LOCKOUT_MINUTES,
  STEP_UP_TTL_SECONDS,
  type LoginInput,
} from '@vocalhive/contracts';
import {
  and,
  desc,
  eq,
  inArray,
  isNull,
  adminSessions,
  adminUserRoles,
  adminUsers,
  permissions as permissionsTable,
  refreshTokens,
  rolePermissions,
  roles as rolesTable,
  loginAttempts,
  sql,
  uuidv7,
  type Database,
} from '@vocalhive/db';
import type { Logger } from 'pino';
import { ConfigService } from '../../../platform/infrastructure/config.service.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { APP_LOGGER } from '../../../platform/infrastructure/logger.js';
import { KernelError } from '../../../platform/domain/errors.js';
import { verifyAccessToken } from '../../../platform/domain/realtime-auth.js';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { ActivityService } from '../../overview/application/activity.service.js';
import { PasswordService } from '../infrastructure/password.service.js';
import { AuditService } from '../infrastructure/audit.service.js';
import { RateLimitService } from '../infrastructure/rate-limit.service.js';
import { decryptSecret, encryptSecret, randomToken, sha256Hex } from '../domain/crypto.js';
import { signJwt } from '../domain/jwt.js';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from '../domain/totp.js';

export interface RequestMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export interface PublicAdmin {
  id: string;
  email: string;
  fullName: string;
  status: string;
  totpEnabled: boolean;
  lastLoginAt: Date | null;
  failedLoginCount: number;
  lockedUntil: Date | null;
  createdAt: Date;
}

export interface AdminRoleSummary {
  id: string;
  key: string;
  name: string;
}

export interface AdminAccess {
  admin: typeof adminUsers.$inferSelect;
  roles: AdminRoleSummary[];
  permissions: string[];
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  accessTokenExpiresIn: number;
  refreshTokenExpiresIn: number;
  tokenType: 'Bearer';
  admin: PublicAdmin & { roles: AdminRoleSummary[]; permissions: string[] };
}

export interface CreateAdminInput {
  email: string;
  fullName: string;
  password: string;
  roleKeys?: string[];
  roleIds?: string[];
}

type DbExecutor = Database;

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly rateLimits: RateLimitService,
    private readonly activity: ActivityService,
    @Inject(APP_LOGGER) private readonly logger: Logger,
  ) {}

  toPublicAdmin(admin: typeof adminUsers.$inferSelect): PublicAdmin {
    return {
      id: admin.id,
      email: admin.email,
      fullName: admin.fullName,
      status: admin.status,
      totpEnabled: admin.totpEnabled,
      lastLoginAt: admin.lastLoginAt,
      failedLoginCount: admin.failedLoginCount,
      lockedUntil: admin.lockedUntil,
      createdAt: admin.createdAt,
    };
  }

  async loadAccess(adminId: string, executor: DbExecutor = this.database.db): Promise<AdminAccess | undefined> {
    const admins = await executor
      .select()
      .from(adminUsers)
      .where(and(eq(adminUsers.id, adminId), isNull(adminUsers.deletedAt)))
      .limit(1);
    const admin = admins[0];
    if (!admin) return undefined;
    const roleRows = await executor
      .select({ id: rolesTable.id, key: rolesTable.key, name: rolesTable.name })
      .from(adminUserRoles)
      .innerJoin(rolesTable, eq(adminUserRoles.roleId, rolesTable.id))
      .where(and(eq(adminUserRoles.adminUserId, adminId), isNull(rolesTable.deletedAt)));
    const permissionRows = await executor
      .selectDistinct({ key: permissionsTable.key })
      .from(adminUserRoles)
      .innerJoin(rolesTable, eq(adminUserRoles.roleId, rolesTable.id))
      .innerJoin(rolePermissions, eq(adminUserRoles.roleId, rolePermissions.roleId))
      .innerJoin(permissionsTable, eq(rolePermissions.permissionId, permissionsTable.id))
      .where(and(eq(adminUserRoles.adminUserId, adminId), isNull(rolesTable.deletedAt)));
    return {
      admin,
      roles: roleRows,
      permissions: permissionRows.map((row) => row.key).sort(),
    };
  }

  /** Create an admin account (used by the reset script, tests and the Installation Wizard). */
  async createAdmin(input: CreateAdminInput): Promise<PublicAdmin & { roles: AdminRoleSummary[] }> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.database.db.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, email)).limit(1);
    if (existing.length > 0) throw new KernelError('EMAIL_EXISTS', 'An admin with this email already exists', 409);

    const roleIds = new Set(input.roleIds ?? []);
    if (input.roleKeys && input.roleKeys.length > 0) {
      const roleRows = await this.database.db
        .select({ id: rolesTable.id, key: rolesTable.key })
        .from(rolesTable)
        .where(and(inArray(rolesTable.key, input.roleKeys), isNull(rolesTable.deletedAt)));
      const foundKeys = new Set(roleRows.map((row) => row.key));
      const missing = input.roleKeys.filter((key) => !foundKeys.has(key));
      if (missing.length > 0) throw new KernelError('ROLE_NOT_FOUND', `Unknown role: ${missing.join(', ')}`, 400);
      for (const row of roleRows) roleIds.add(row.id);
    }
    if (roleIds.size > 0) {
      const valid = await this.database.db
        .select({ id: rolesTable.id })
        .from(rolesTable)
        .where(and(inArray(rolesTable.id, [...roleIds]), isNull(rolesTable.deletedAt)));
      if (valid.length !== roleIds.size) throw new KernelError('ROLE_NOT_FOUND', 'One or more roles do not exist', 400);
    }

    const passwordHash = await this.passwords.hash(input.password);
    const created = await this.database.db
      .insert(adminUsers)
      .values({ email, fullName: input.fullName.trim(), passwordHash, status: 'active' })
      .returning();
    const admin = created[0];
    if (!admin) throw new KernelError('ADMIN_CREATE_FAILED', 'Admin account could not be created', 500);
    if (roleIds.size > 0) {
      await this.database.db.insert(adminUserRoles).values([...roleIds].map((roleId) => ({ adminUserId: admin.id, roleId })));
    }
    const roleRows = roleIds.size
      ? await this.database.db
          .select({ id: rolesTable.id, key: rolesTable.key, name: rolesTable.name })
          .from(adminUserRoles)
          .innerJoin(rolesTable, eq(adminUserRoles.roleId, rolesTable.id))
          .where(eq(adminUserRoles.adminUserId, admin.id))
      : [];
    this.logger.info({ adminId: admin.id }, 'Admin account created');
    return { ...this.toPublicAdmin(admin), roles: roleRows };
  }

  async login(input: LoginInput, meta: RequestMeta): Promise<AuthTokens> {
    const email = input.email.trim().toLowerCase();
    const limit = await this.rateLimits.enforceLogin(meta.ip, email);
    if (!limit.allowed) {
      await this.recordAttempt(email, null, meta, false, 'rate_limited');
      throw new KernelError('RATE_LIMITED', 'Too many sign-in attempts. Try again later.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const rows = await this.database.db
      .select()
      .from(adminUsers)
      .where(and(eq(adminUsers.email, email), isNull(adminUsers.deletedAt)))
      .limit(1);
    let admin = rows[0];
    const now = new Date();

    if (!admin) {
      await this.recordAttempt(email, null, meta, false, 'invalid_credentials');
      throw new KernelError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
    }

    if (admin.lockedUntil && admin.lockedUntil.getTime() > now.getTime()) {
      await this.recordAttempt(email, admin.id, meta, false, 'locked');
      throw new KernelError('ACCOUNT_LOCKED', 'Account is temporarily locked after too many failed sign-in attempts', 423, {
        lockedUntil: admin.lockedUntil.toISOString(),
      });
    }
    if (admin.lockedUntil && admin.lockedUntil.getTime() <= now.getTime()) {
      const cleared = await this.database.db
        .update(adminUsers)
        .set({ failedLoginCount: 0, lockedUntil: null })
        .where(eq(adminUsers.id, admin.id))
        .returning();
      admin = cleared[0] ?? { ...admin, failedLoginCount: 0, lockedUntil: null };
    }

    const passwordOk = await this.passwords.verify(admin.passwordHash, input.password);
    if (!passwordOk) await this.failLogin(admin, 'invalid_credentials', meta);

    if (admin.status !== 'active') {
      await this.recordAttempt(email, admin.id, meta, false, 'suspended');
      throw new KernelError('ACCOUNT_SUSPENDED', 'This admin account is suspended', 403);
    }

    let recoveryCodes = admin.recoveryCodes;
    if (admin.totpEnabled) {
      if (input.recoveryCode) {
        const hashed = sha256Hex(normalizeRecoveryCode(input.recoveryCode));
        const existing = recoveryCodes ?? [];
        if (!existing.includes(hashed)) await this.failLogin(admin, 'invalid_recovery_code', meta, 'INVALID_TWO_FACTOR_CODE');
        const remaining = existing.filter((item) => item !== hashed);
        const consumed = await this.database.db
          .update(adminUsers)
          .set({ recoveryCodes: remaining })
          .where(and(eq(adminUsers.id, admin.id), sql`${adminUsers.recoveryCodes} @> ${JSON.stringify([hashed])}::jsonb`))
          .returning({ id: adminUsers.id });
        if (consumed.length === 0) await this.failLogin(admin, 'recovery_code_reused', meta, 'INVALID_TWO_FACTOR_CODE');
        recoveryCodes = remaining;
      } else if (input.totpCode) {
        if (!admin.totpSecretEncrypted) {
          await this.recordAttempt(email, admin.id, meta, false, 'two_factor_misconfigured');
          throw new KernelError('TWO_FACTOR_MISCONFIGURED', 'Two-factor authentication is not configured', 403);
        }
        const secret = decryptSecret(admin.totpSecretEncrypted, this.config.get('ENCRYPTION_KEY'));
        if (!verifyTotp(secret, input.totpCode)) {
          await this.failLogin(admin, 'invalid_two_factor', meta, 'INVALID_TWO_FACTOR_CODE');
        }
      } else {
        await this.recordAttempt(email, admin.id, meta, false, 'two_factor_required');
        throw new KernelError('TWO_FACTOR_REQUIRED', 'Two-factor code required', 401);
      }
    }

    const updatedRows = await this.database.db
      .update(adminUsers)
      .set({
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: now,
        ...(recoveryCodes !== admin.recoveryCodes ? { recoveryCodes } : {}),
      })
      .where(eq(adminUsers.id, admin.id))
      .returning();
    admin = updatedRows[0] ?? admin;

    const access = await this.loadAccess(admin.id);
    if (!access) throw new KernelError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
    const tokens = await this.issueSession(access, meta);
    await this.recordAttempt(email, admin.id, meta, true, 'success');
    await this.audit.record({
      actorId: admin.id,
      actorEmail: admin.email,
      action: 'auth.login',
      module: 'auth',
      targetType: 'admin_user',
      targetId: admin.id,
      after: { success: true },
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    await this.recordActivity({
      type: 'login',
      severity: 'info',
      title: 'Admin signed in',
      description: 'A Super Admin opened the console.',
      entityType: 'admin_user',
      entityId: admin.id,
      metadata: { action: 'login', roles: access.roles.map((role) => role.key) },
    });
    return tokens;
  }

  /** Best-effort activity feed entry: a feed outage must not block sign-in or sign-out. */
  private async recordActivity(input: Parameters<ActivityService['record']>[0]): Promise<void> {
    try {
      await this.activity.record(input);
    } catch (error) {
      this.logger.warn(
        { type: input.type, err: error instanceof Error ? error.message : String(error) },
        'Could not write activity feed event',
      );
    }
  }

  private async failLogin(
    admin: typeof adminUsers.$inferSelect,
    reason: string,
    meta: RequestMeta,
    code = 'INVALID_CREDENTIALS',
  ): Promise<never> {
    const attempts = admin.failedLoginCount + 1;
    const locked = attempts >= MAX_FAILED_LOGINS;
    await this.database.db
      .update(adminUsers)
      .set({
        failedLoginCount: locked ? 0 : attempts,
        lockedUntil: locked ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : admin.lockedUntil,
      })
      .where(eq(adminUsers.id, admin.id));
    await this.recordAttempt(admin.email, admin.id, meta, false, locked ? 'locked' : reason);
    if (code === 'INVALID_TWO_FACTOR_CODE') {
      throw new KernelError(code, locked ? 'Account locked after too many failed attempts' : 'Invalid two-factor code', 401);
    }
    throw new KernelError('INVALID_CREDENTIALS', locked ? 'Account locked after too many failed attempts' : 'Invalid email or password', 401);
  }

  private async recordAttempt(
    email: string,
    adminUserId: string | null,
    meta: RequestMeta,
    success: boolean,
    reason: string,
  ): Promise<void> {
    await this.database.db.insert(loginAttempts).values({
      email,
      adminUserId,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
      success,
      reason,
    });
  }

  private async issueSession(access: AdminAccess, meta: RequestMeta): Promise<AuthTokens> {
    const sessionId = uuidv7();
    const refreshTokenId = uuidv7();
    const familyId = uuidv7();
    const refreshToken = randomToken(48);
    const now = new Date();
    const refreshTtl = this.config.get('JWT_REFRESH_TTL_SECONDS');
    const expiresAt = new Date(now.getTime() + refreshTtl * 1000);
    await this.database.db.insert(refreshTokens).values({
      id: refreshTokenId,
      adminUserId: access.admin.id,
      tokenHash: sha256Hex(refreshToken),
      familyId,
      expiresAt,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    await this.database.db.insert(adminSessions).values({
      id: sessionId,
      adminUserId: access.admin.id,
      refreshTokenId,
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
      expiresAt,
    });
    return this.buildTokens(access, refreshToken, sessionId);
  }

  private buildTokens(access: AdminAccess, refreshToken: string, sessionId: string): AuthTokens {
    const accessTtl = this.config.get('JWT_ACCESS_TTL_SECONDS');
    const refreshTtl = this.config.get('JWT_REFRESH_TTL_SECONDS');
    const accessToken = signJwt(
      {
        sub: access.admin.id,
        type: 'access',
        sid: sessionId,
        jti: randomToken(8),
        permissions: access.permissions,
        roles: access.roles.map((role) => role.key),
      },
      this.config.get('JWT_ACCESS_SECRET'),
      accessTtl,
    );
    return {
      accessToken,
      refreshToken,
      csrfToken: randomToken(24),
      accessTokenExpiresIn: accessTtl,
      refreshTokenExpiresIn: refreshTtl,
      tokenType: 'Bearer',
      admin: { ...this.toPublicAdmin(access.admin), roles: access.roles, permissions: access.permissions },
    };
  }

  /** Rotate a refresh token. Reuse of a rotated/revoked token revokes the whole token family. */
  async refresh(rawToken: string, meta: RequestMeta): Promise<AuthTokens> {
    const tokenHash = sha256Hex(rawToken);
    const rows = await this.database.db.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, tokenHash)).limit(1);
    const token = rows[0];
    if (!token) throw new KernelError('INVALID_REFRESH_TOKEN', 'Refresh token is invalid', 401);

    if (token.revokedAt || token.replacedByTokenId) {
      await this.revokeFamily(token.familyId, token.adminUserId);
      await this.audit.record({
        actorId: token.adminUserId,
        action: 'auth.refresh_token_reuse',
        module: 'auth',
        targetType: 'admin_user',
        targetId: token.adminUserId,
        after: { familyRevoked: true },
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      });
      throw new KernelError('REFRESH_TOKEN_REUSED', 'Refresh token reuse detected; session family revoked', 401);
    }
    if (token.expiresAt.getTime() <= Date.now()) {
      throw new KernelError('REFRESH_TOKEN_EXPIRED', 'Refresh token has expired', 401);
    }
    const access = await this.loadAccess(token.adminUserId);
    if (!access || access.admin.status !== 'active') {
      await this.revokeFamily(token.familyId, token.adminUserId);
      throw new KernelError('ACCOUNT_SUSPENDED', 'This admin account is not active', 403);
    }

    const newTokenId = uuidv7();
    const newRaw = randomToken(48);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.config.get('JWT_REFRESH_TTL_SECONDS') * 1000);

    const rotated = await this.database.db.transaction(async (tx) => {
      const updated = await tx
        .update(refreshTokens)
        .set({ revokedAt: now, replacedByTokenId: newTokenId })
        .where(and(eq(refreshTokens.id, token.id), isNull(refreshTokens.revokedAt), isNull(refreshTokens.replacedByTokenId)))
        .returning({ id: refreshTokens.id });
      if (updated.length === 0) return false;
      await tx.insert(refreshTokens).values({
        id: newTokenId,
        adminUserId: token.adminUserId,
        tokenHash: sha256Hex(newRaw),
        familyId: token.familyId,
        expiresAt,
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      });
      const sessions = await tx.select().from(adminSessions).where(eq(adminSessions.refreshTokenId, token.id)).limit(1);
      const session = sessions[0];
      if (session) {
        await tx
          .update(adminSessions)
          .set({ refreshTokenId: newTokenId, lastSeenAt: now, expiresAt })
          .where(eq(adminSessions.id, session.id));
      } else {
        await tx.insert(adminSessions).values({
          adminUserId: token.adminUserId,
          refreshTokenId: newTokenId,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
          expiresAt,
        });
      }
      return true;
    });

    if (!rotated) {
      await this.revokeFamily(token.familyId, token.adminUserId);
      throw new KernelError('REFRESH_TOKEN_REUSED', 'Refresh token reuse detected; session family revoked', 401);
    }
    const sessionRows = await this.database.db
      .select({ id: adminSessions.id })
      .from(adminSessions)
      .where(eq(adminSessions.refreshTokenId, newTokenId))
      .limit(1);
    const sessionId = sessionRows[0]?.id;
    if (!sessionId) throw new KernelError('REFRESH_FAILED', 'Session could not be refreshed', 500);
    return this.buildTokens(access, newRaw, sessionId);
  }

  private async revokeFamily(familyId: string, adminUserId: string): Promise<void> {
    const now = new Date();
    const family = await this.database.db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(eq(refreshTokens.familyId, familyId));
    await this.database.db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
    const ids = family.map((row) => row.id);
    if (ids.length > 0) {
      await this.database.db
        .update(adminSessions)
        .set({ revokedAt: now })
        .where(and(eq(adminSessions.adminUserId, adminUserId), inArray(adminSessions.refreshTokenId, ids), isNull(adminSessions.revokedAt)));
    }
  }

  async logout(actor: RequestActor, meta: RequestMeta & { requestId?: string }): Promise<{ success: true }> {
    const now = new Date();
    const sessions = await this.database.db
      .select()
      .from(adminSessions)
      .where(and(eq(adminSessions.id, actor.sessionId), eq(adminSessions.adminUserId, actor.adminId)))
      .limit(1);
    const session = sessions[0];
    if (session) {
      if (session.refreshTokenId) {
        const tokens = await this.database.db
          .select({ familyId: refreshTokens.familyId })
          .from(refreshTokens)
          .where(eq(refreshTokens.id, session.refreshTokenId))
          .limit(1);
        const familyId = tokens[0]?.familyId;
        if (familyId) await this.revokeFamily(familyId, actor.adminId);
      }
      await this.database.db
        .update(adminSessions)
        .set({ revokedAt: now })
        .where(and(eq(adminSessions.id, actor.sessionId), isNull(adminSessions.revokedAt)));
    }
    await this.audit.record({
      actorId: actor.adminId,
      actorEmail: actor.email,
      action: 'auth.logout',
      module: 'auth',
      targetType: 'admin_session',
      targetId: actor.sessionId,
      after: { success: true },
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
      requestId: meta.requestId ?? null,
    });
    await this.recordActivity({
      type: 'login',
      severity: 'info',
      title: 'Admin signed out',
      description: 'A Super Admin closed a console session.',
      entityType: 'admin_session',
      entityId: actor.sessionId,
      metadata: { action: 'logout' },
    });
    return { success: true };
  }

  async me(actor: RequestActor) {
    const access = await this.loadAccess(actor.adminId);
    if (!access) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
    return {
      admin: { ...this.toPublicAdmin(access.admin), roles: access.roles },
      permissions: access.permissions,
      sessionId: actor.sessionId,
      twoFactorEnabled: access.admin.totpEnabled,
    };
  }

  async listSessions(actor: RequestActor) {
    const rows = await this.database.db
      .select()
      .from(adminSessions)
      .where(eq(adminSessions.adminUserId, actor.adminId))
      .orderBy(desc(adminSessions.createdAt));
    const now = Date.now();
    return rows.map((row) => ({
      id: row.id,
      ip: row.ip,
      userAgent: row.userAgent,
      lastSeenAt: row.lastSeenAt,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      createdAt: row.createdAt,
      current: row.id === actor.sessionId,
      active: !row.revokedAt && row.expiresAt.getTime() > now,
    }));
  }

  async revokeSession(actor: RequestActor, sessionId: string): Promise<{ id: string; revoked: true }> {
    const rows = await this.database.db
      .select()
      .from(adminSessions)
      .where(and(eq(adminSessions.id, sessionId), eq(adminSessions.adminUserId, actor.adminId)))
      .limit(1);
    const session = rows[0];
    if (!session) throw new KernelError('SESSION_NOT_FOUND', 'Session not found', 404);
    if (!session.revokedAt) {
      if (session.refreshTokenId) {
        const tokens = await this.database.db
          .select({ familyId: refreshTokens.familyId })
          .from(refreshTokens)
          .where(eq(refreshTokens.id, session.refreshTokenId))
          .limit(1);
        const familyId = tokens[0]?.familyId;
        if (familyId) await this.revokeFamily(familyId, actor.adminId);
      }
      await this.database.db.update(adminSessions).set({ revokedAt: new Date() }).where(eq(adminSessions.id, session.id));
    }
    return { id: session.id, revoked: true };
  }

  /** Authenticate a bearer/cookie access token against the live session and admin status. */
  async validateAccessToken(token: string): Promise<RequestActor> {
    let claims;
    try {
      claims = verifyAccessToken(token, this.config.get('JWT_ACCESS_SECRET'));
    } catch {
      throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
    }
    if (!claims.sid) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
    const rows = await this.database.db
      .select()
      .from(adminSessions)
      .where(and(eq(adminSessions.id, claims.sid), eq(adminSessions.adminUserId, claims.sub)))
      .limit(1);
    const session = rows[0];
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw new KernelError('UNAUTHORIZED', 'Session is no longer active', 401);
    }
    const access = await this.loadAccess(claims.sub);
    if (!access || access.admin.status !== 'active') {
      throw new KernelError('UNAUTHORIZED', 'Admin account is not active', 401);
    }
    return {
      adminId: access.admin.id,
      email: access.admin.email,
      fullName: access.admin.fullName,
      roles: access.roles.map((role) => role.key),
      permissions: access.permissions,
      sessionId: session.id,
    };
  }

  async setupTwoFactor(adminId: string): Promise<{ secret: string; otpauthUrl: string; issuer: string }> {
    const access = await this.loadAccess(adminId);
    if (!access) throw new KernelError('NOT_FOUND', 'Admin not found', 404);
    if (access.admin.totpEnabled) {
      throw new KernelError('TWO_FACTOR_ALREADY_ENABLED', 'Two-factor authentication is already enabled', 409);
    }
    const secret = generateTotpSecret();
    await this.database.db
      .update(adminUsers)
      .set({ totpSecretEncrypted: encryptSecret(secret, this.config.get('ENCRYPTION_KEY')) })
      .where(eq(adminUsers.id, adminId));
    return { secret, otpauthUrl: otpauthUrl(access.admin.email, secret), issuer: 'VocalHive' };
  }

  async verifyTwoFactor(adminId: string, code: string): Promise<{ enabled: true; recoveryCodes: string[] }> {
    const access = await this.loadAccess(adminId);
    if (!access) throw new KernelError('NOT_FOUND', 'Admin not found', 404);
    if (access.admin.totpEnabled) {
      throw new KernelError('TWO_FACTOR_ALREADY_ENABLED', 'Two-factor authentication is already enabled', 409);
    }
    if (!access.admin.totpSecretEncrypted) {
      throw new KernelError('TWO_FACTOR_NOT_SET_UP', 'Start two-factor setup first', 409);
    }
    const secret = decryptSecret(access.admin.totpSecretEncrypted, this.config.get('ENCRYPTION_KEY'));
    if (!verifyTotp(secret, code)) {
      throw new KernelError('INVALID_TOTP_CODE', 'Invalid two-factor code', 400);
    }
    const recoveryCodes = generateRecoveryCodes();
    const hashes = recoveryCodes.map((item) => sha256Hex(item));
    await this.database.db
      .update(adminUsers)
      .set({ totpEnabled: true, recoveryCodes: hashes })
      .where(eq(adminUsers.id, adminId));
    return { enabled: true, recoveryCodes };
  }

  async disableTwoFactor(adminId: string, password: string): Promise<{ enabled: false }> {
    const access = await this.loadAccess(adminId);
    if (!access) throw new KernelError('NOT_FOUND', 'Admin not found', 404);
    const ok = await this.passwords.verify(access.admin.passwordHash, password);
    if (!ok) throw new KernelError('INVALID_CREDENTIALS', 'Password is incorrect', 401);
    await this.database.db
      .update(adminUsers)
      .set({ totpEnabled: false, totpSecretEncrypted: null, recoveryCodes: null })
      .where(eq(adminUsers.id, adminId));
    return { enabled: false };
  }

  async stepUp(actor: RequestActor, input: { password?: string; totpCode?: string }): Promise<{ stepUpToken: string; expiresInSeconds: number }> {
    const limit = await this.rateLimits.enforceStepUp(actor.adminId);
    if (!limit.allowed) {
      throw new KernelError('RATE_LIMITED', 'Too many step-up attempts. Try again later.', 429, {
        retryAfterSeconds: limit.retryAfterSeconds,
      });
    }
    const access = await this.loadAccess(actor.adminId);
    if (!access) throw new KernelError('UNAUTHORIZED', 'Authentication required', 401);
    const now = Date.now();
    if (access.admin.lockedUntil && access.admin.lockedUntil.getTime() > now) {
      throw new KernelError('ACCOUNT_LOCKED', 'Account is temporarily locked after too many failed attempts', 423, {
        lockedUntil: access.admin.lockedUntil.toISOString(),
      });
    }
    let ok = false;
    if (input.password !== undefined) {
      ok = await this.passwords.verify(access.admin.passwordHash, input.password);
    } else if (input.totpCode !== undefined) {
      if (!access.admin.totpEnabled || !access.admin.totpSecretEncrypted) {
        throw new KernelError('TWO_FACTOR_NOT_ENABLED', 'Two-factor authentication is not enabled', 400);
      }
      const secret = decryptSecret(access.admin.totpSecretEncrypted, this.config.get('ENCRYPTION_KEY'));
      ok = verifyTotp(secret, input.totpCode);
    }
    if (!ok) {
      const attempts = access.admin.failedLoginCount + 1;
      const locked = attempts >= MAX_FAILED_LOGINS;
      await this.database.db
        .update(adminUsers)
        .set({
          failedLoginCount: locked ? 0 : attempts,
          lockedUntil: locked ? new Date(now + LOCKOUT_MINUTES * 60_000) : access.admin.lockedUntil,
        })
        .where(eq(adminUsers.id, actor.adminId));
      await this.audit.record({
        actorId: actor.adminId,
        actorEmail: actor.email,
        action: 'auth.step_up_failed',
        module: 'auth',
        targetType: 'admin_user',
        targetId: actor.adminId,
        after: { locked },
      });
      throw new KernelError('STEP_UP_FAILED', locked ? 'Account locked after too many failed attempts' : 'Step-up verification failed', 401);
    }
    const stepUpToken = signJwt(
      { sub: actor.adminId, type: 'step_up', sid: actor.sessionId, jti: randomToken(8) },
      this.config.get('JWT_ACCESS_SECRET'),
      STEP_UP_TTL_SECONDS,
    );
    return { stepUpToken, expiresInSeconds: STEP_UP_TTL_SECONDS };
  }
}
