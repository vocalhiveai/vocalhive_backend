import { Injectable } from '@nestjs/common';
import { INVITATION_TTL_HOURS } from '@vocalhive/contracts';
import {
  and,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  type SQL,
  adminInvitations,
  adminSessions,
  adminUserRoles,
  adminUsers,
  loginAttempts,
  permissions as permissionsTable,
  refreshTokens,
  rolePermissions,
  roles as rolesTable,
  uuidv7,
} from '@vocalhive/db';
import { ConfigService } from '../../../platform/infrastructure/config.service.js';
import { DatabaseService } from '../../../platform/infrastructure/database.service.js';
import { MailService } from '../../../platform/infrastructure/mail.service.js';
import { KernelError } from '../../../platform/domain/errors.js';
import type { RequestActor } from '../../../platform/api/auth-metadata.js';
import { PasswordService } from '../infrastructure/password.service.js';
import { AuditService } from '../infrastructure/audit.service.js';
import { AuthService, type AdminRoleSummary, type PublicAdmin, type RequestMeta } from './auth.service.js';
import { randomToken, sha256Hex } from '../domain/crypto.js';

export interface AdminListQuery {
  page: number;
  pageSize: number;
  search?: string;
  status?: 'active' | 'suspended' | 'invited';
  roleId?: string;
}

export interface InvitationListQuery {
  page: number;
  pageSize: number;
  status?: 'pending' | 'accepted' | 'revoked' | 'expired';
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly config: ConfigService,
    private readonly passwords: PasswordService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  private acceptUrl(token: string): string {
    return `${this.config.get('WEB_URL')}/accept-invitation?token=${encodeURIComponent(token)}`;
  }

  private async sendInvitationEmail(input: {
    email: string;
    inviteUrl: string;
    roleName?: string;
    expiresAt: Date;
    invitedByName?: string;
  }): Promise<void> {
    const rolePhrase = input.roleName ? ` as ${input.roleName}` : '';
    const opener = input.invitedByName ? `${input.invitedByName} invited you` : 'You are invited';
    const expires = input.expiresAt.toISOString();
    const subject = 'You are invited to the VocalHive Super Admin Console';
    const text = `${opener} to join the VocalHive Super Admin Console${rolePhrase}.\n\nAccept the invitation: ${input.inviteUrl}\n\nThis link expires at ${expires}.\n`;
    const html = `<p>${escapeHtml(opener)} to join the VocalHive Super Admin Console${escapeHtml(rolePhrase)}.</p><p><a href="${escapeHtml(input.inviteUrl)}">Accept invitation</a></p><p>This link expires at ${escapeHtml(expires)}.</p>`;
    await this.mail.send({ to: input.email, subject, text, html });
  }

  async listAdmins(query: AdminListQuery) {
    const conditions: SQL[] = [isNull(adminUsers.deletedAt)];
    if (query.search) {
      const pattern = `%${query.search.replace(/[%_]/g, '\\$&')}%`;
      const searchCondition = or(ilike(adminUsers.email, pattern), ilike(adminUsers.fullName, pattern));
      if (searchCondition) conditions.push(searchCondition);
    }
    if (query.status) conditions.push(eq(adminUsers.status, query.status));
    if (query.roleId) {
      conditions.push(
        inArray(
          adminUsers.id,
          this.database.db.select({ id: adminUserRoles.adminUserId }).from(adminUserRoles).where(eq(adminUserRoles.roleId, query.roleId)),
        ),
      );
    }
    const where = and(...conditions);
    const [totalRows, activeRows, suspendedRows, pendingInvitationRows] = await Promise.all([
      this.database.db.select({ value: count() }).from(adminUsers).where(where),
      this.database.db
        .select({ value: count() })
        .from(adminUsers)
        .where(and(isNull(adminUsers.deletedAt), eq(adminUsers.status, 'active'))),
      this.database.db
        .select({ value: count() })
        .from(adminUsers)
        .where(and(isNull(adminUsers.deletedAt), eq(adminUsers.status, 'suspended'))),
      this.database.db
        .select({ value: count() })
        .from(adminInvitations)
        .where(and(eq(adminInvitations.status, 'pending'), gt(adminInvitations.expiresAt, new Date()))),
    ]);
    const total = Number(totalRows[0]?.value ?? 0);
    const rows = await this.database.db
      .select()
      .from(adminUsers)
      .where(where)
      .orderBy(desc(adminUsers.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);

    const ids = rows.map((row) => row.id);
    const roleRows = ids.length
      ? await this.database.db
          .select({ adminUserId: adminUserRoles.adminUserId, id: rolesTable.id, key: rolesTable.key, name: rolesTable.name })
          .from(adminUserRoles)
          .innerJoin(rolesTable, eq(adminUserRoles.roleId, rolesTable.id))
          .where(inArray(adminUserRoles.adminUserId, ids))
      : [];
    const rolesByAdmin = new Map<string, AdminRoleSummary[]>();
    for (const role of roleRows) {
      const list = rolesByAdmin.get(role.adminUserId) ?? [];
      list.push({ id: role.id, key: role.key, name: role.name });
      rolesByAdmin.set(role.adminUserId, list);
    }
    return {
      items: rows.map((row) => ({ ...this.auth.toPublicAdmin(row), roles: rolesByAdmin.get(row.id) ?? [] })),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
        stats: {
          total,
          active: Number(activeRows[0]?.value ?? 0),
          suspended: Number(suspendedRows[0]?.value ?? 0),
          pendingInvitations: Number(pendingInvitationRows[0]?.value ?? 0),
        },
      },
    };
  }

  async getAdmin(adminId: string) {
    const access = await this.auth.loadAccess(adminId);
    if (!access) throw new KernelError('ADMIN_NOT_FOUND', 'Admin not found', 404);
    const attempts = await this.database.db
      .select()
      .from(loginAttempts)
      .where(eq(loginAttempts.adminUserId, adminId))
      .orderBy(desc(loginAttempts.createdAt))
      .limit(10);
    return {
      ...this.auth.toPublicAdmin(access.admin),
      roles: access.roles,
      permissions: access.permissions,
      recentLoginAttempts: attempts.map((attempt) => ({
        id: attempt.id,
        ip: attempt.ip,
        success: attempt.success,
        reason: attempt.reason,
        createdAt: attempt.createdAt,
      })),
    };
  }

  async invite(actor: RequestActor, input: { email: string; roleId: string; fullName?: string }) {
    const email = input.email.trim().toLowerCase();
    const roleRows = await this.database.db
      .select({ id: rolesTable.id, key: rolesTable.key, name: rolesTable.name })
      .from(rolesTable)
      .where(and(eq(rolesTable.id, input.roleId), isNull(rolesTable.deletedAt)))
      .limit(1);
    const role = roleRows[0];
    if (!role) throw new KernelError('ROLE_NOT_FOUND', 'Role not found', 404);
    const highRiskRows = await this.database.db
      .select({ isHighRisk: permissionsTable.isHighRisk })
      .from(rolePermissions)
      .innerJoin(permissionsTable, eq(rolePermissions.permissionId, permissionsTable.id))
      .where(eq(rolePermissions.roleId, role.id));
    if ((role.key === 'super_admin' || highRiskRows.some((row) => row.isHighRisk)) && !actor.roles.includes('super_admin')) {
      throw new KernelError('HIGH_RISK_PERMISSION_FORBIDDEN', 'Only a Super Admin can assign a role with high-risk permissions', 403);
    }
    const existingAdmin = await this.database.db.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, email)).limit(1);
    if (existingAdmin.length > 0) throw new KernelError('EMAIL_EXISTS', 'An admin with this email already exists', 409);
    const pending = await this.database.db
      .select({ id: adminInvitations.id, expiresAt: adminInvitations.expiresAt })
      .from(adminInvitations)
      .where(and(eq(adminInvitations.email, email), eq(adminInvitations.status, 'pending')))
      .limit(1);
    const pendingInvitation = pending[0];
    if (pendingInvitation) {
      if (pendingInvitation.expiresAt.getTime() > Date.now()) {
        throw new KernelError('INVITATION_EXISTS', 'A pending invitation already exists for this email', 409);
      }
      await this.database.db
        .update(adminInvitations)
        .set({ status: 'revoked', updatedAt: new Date() })
        .where(and(eq(adminInvitations.id, pendingInvitation.id), eq(adminInvitations.status, 'pending')));
    }

    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_HOURS * 3_600_000);
    const inserted = await this.database.db
      .insert(adminInvitations)
      .values({
        email,
        roleId: input.roleId,
        tokenHash: sha256Hex(token),
        invitedBy: actor.adminId,
        status: 'pending',
        expiresAt,
      })
      .returning();
    const invitation = inserted[0];
    if (!invitation) throw new KernelError('INVITATION_FAILED', 'Invitation could not be created', 500);
    try {
      await this.sendInvitationEmail({
        email,
        inviteUrl: this.acceptUrl(token),
        roleName: role.name,
        expiresAt,
        invitedByName: actor.fullName,
      });
    } catch {
      await this.database.db
        .update(adminInvitations)
        .set({ status: 'revoked', updatedAt: new Date() })
        .where(eq(adminInvitations.id, invitation.id));
      throw new KernelError('INVITATION_EMAIL_FAILED', 'Invitation email could not be sent', 502);
    }
    return {
      id: invitation.id,
      email: invitation.email,
      roleId: invitation.roleId,
      role,
      ...(input.fullName ? { fullName: input.fullName } : {}),
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      invitedBy: invitation.invitedBy,
    };
  }

  async listInvitations(query: InvitationListQuery) {
    const conditions: SQL[] = [];
    const now = new Date();
    if (query.status === 'expired') {
      conditions.push(eq(adminInvitations.status, 'pending'), lte(adminInvitations.expiresAt, now));
    } else if (query.status === 'pending') {
      conditions.push(eq(adminInvitations.status, 'pending'), gt(adminInvitations.expiresAt, now));
    } else if (query.status) {
      conditions.push(eq(adminInvitations.status, query.status));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const totalRows = await this.database.db.select({ value: count() }).from(adminInvitations).where(where);
    const total = Number(totalRows[0]?.value ?? 0);
    const rows = await this.database.db
      .select()
      .from(adminInvitations)
      .where(where)
      .orderBy(desc(adminInvitations.createdAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize);
    const roleIds = [...new Set(rows.map((row) => row.roleId))];
    const roleRows = roleIds.length
      ? await this.database.db
          .select({ id: rolesTable.id, key: rolesTable.key, name: rolesTable.name })
          .from(rolesTable)
          .where(inArray(rolesTable.id, roleIds))
      : [];
    const roleById = new Map(roleRows.map((role) => [role.id, role]));
    return {
      items: rows.map((row) => ({
        id: row.id,
        email: row.email,
        roleId: row.roleId,
        role: roleById.get(row.roleId) ?? null,
        status: row.status === 'pending' && row.expiresAt.getTime() <= now.getTime() ? 'expired' : row.status,
        expiresAt: row.expiresAt,
        acceptedAt: row.acceptedAt,
        invitedBy: row.invitedBy,
        createdAt: row.createdAt,
      })),
      meta: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)) },
    };
  }

  async resendInvitation(invitationId: string) {
    const rows = await this.database.db.select().from(adminInvitations).where(eq(adminInvitations.id, invitationId)).limit(1);
    const invitation = rows[0];
    if (!invitation) throw new KernelError('INVITATION_NOT_FOUND', 'Invitation not found', 404);
    if (invitation.status !== 'pending') throw new KernelError('INVITATION_NOT_PENDING', 'Only pending invitations can be resent', 409);
    const token = randomToken(32);
    const newTokenHash = sha256Hex(token);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_HOURS * 3_600_000);
    const updated = await this.database.db
      .update(adminInvitations)
      .set({ tokenHash: newTokenHash, expiresAt, updatedAt: new Date() })
      .where(and(eq(adminInvitations.id, invitationId), eq(adminInvitations.status, 'pending')))
      .returning();
    const row = updated[0];
    if (!row) throw new KernelError('INVITATION_NOT_PENDING', 'Only pending invitations can be resent', 409);
    try {
      await this.sendInvitationEmail({ email: row.email, inviteUrl: this.acceptUrl(token), expiresAt: row.expiresAt });
    } catch {
      await this.database.db
        .update(adminInvitations)
        .set({
          tokenHash: invitation.tokenHash,
          expiresAt: invitation.expiresAt,
          updatedAt: invitation.updatedAt,
        })
        .where(and(eq(adminInvitations.id, invitationId), eq(adminInvitations.tokenHash, newTokenHash)));
      throw new KernelError('INVITATION_EMAIL_FAILED', 'Invitation email could not be sent', 502);
    }
    return {
      id: row.id,
      email: row.email,
      status: row.status,
      expiresAt: row.expiresAt,
    };
  }

  async revokeInvitation(invitationId: string) {
    const rows = await this.database.db.select().from(adminInvitations).where(eq(adminInvitations.id, invitationId)).limit(1);
    const invitation = rows[0];
    if (!invitation) throw new KernelError('INVITATION_NOT_FOUND', 'Invitation not found', 404);
    if (invitation.status !== 'pending') throw new KernelError('INVITATION_NOT_PENDING', 'Only pending invitations can be revoked', 409);
    await this.database.db
      .update(adminInvitations)
      .set({ status: 'revoked', updatedAt: new Date() })
      .where(eq(adminInvitations.id, invitationId));
    return { id: invitation.id, status: 'revoked' as const };
  }

  async acceptInvitation(
    input: { token: string; fullName: string; password: string },
    meta: RequestMeta & { requestId?: string },
  ): Promise<PublicAdmin & { roles: AdminRoleSummary[] }> {
    const rows = await this.database.db
      .select()
      .from(adminInvitations)
      .where(eq(adminInvitations.tokenHash, sha256Hex(input.token)))
      .limit(1);
    const invitation = rows[0];
    if (!invitation) throw new KernelError('INVITATION_INVALID', 'Invitation token is invalid', 400);
    if (invitation.status === 'accepted') throw new KernelError('INVITATION_ACCEPTED', 'Invitation was already accepted', 409);
    if (invitation.status === 'revoked') throw new KernelError('INVITATION_REVOKED', 'Invitation was revoked', 410);
    if (invitation.expiresAt.getTime() <= Date.now()) {
      await this.database.db.update(adminInvitations).set({ status: 'expired', updatedAt: new Date() }).where(eq(adminInvitations.id, invitation.id));
      throw new KernelError('INVITATION_EXPIRED', 'Invitation has expired', 410);
    }
    const existing = await this.database.db.select({ id: adminUsers.id }).from(adminUsers).where(eq(adminUsers.email, invitation.email)).limit(1);
    if (existing.length > 0) throw new KernelError('EMAIL_EXISTS', 'An admin with this email already exists', 409);
    const roleRows = await this.database.db
      .select({ id: rolesTable.id, key: rolesTable.key, name: rolesTable.name })
      .from(rolesTable)
      .where(and(eq(rolesTable.id, invitation.roleId), isNull(rolesTable.deletedAt)))
      .limit(1);
    const role = roleRows[0];
    if (!role) throw new KernelError('ROLE_NOT_FOUND', 'Invited role no longer exists', 409);

    const passwordHash = await this.passwords.hash(input.password);
    const adminId = uuidv7();
    const acceptedAt = new Date();
    await this.database.db.transaction(async (tx) => {
      const claimed = await tx
        .update(adminInvitations)
        .set({ status: 'accepted', acceptedAt, updatedAt: acceptedAt })
        .where(and(eq(adminInvitations.id, invitation.id), eq(adminInvitations.status, 'pending')))
        .returning({ id: adminInvitations.id });
      if (claimed.length === 0) throw new KernelError('INVITATION_ACCEPTED', 'Invitation was already accepted', 409);
      await tx.insert(adminUsers).values({
        id: adminId,
        email: invitation.email,
        fullName: input.fullName.trim(),
        passwordHash,
        status: 'active',
      });
      await tx.insert(adminUserRoles).values({ adminUserId: adminId, roleId: role.id, assignedBy: invitation.invitedBy });
      await tx
        .update(adminInvitations)
        .set({ status: 'revoked', updatedAt: acceptedAt })
        .where(and(eq(adminInvitations.email, invitation.email), eq(adminInvitations.status, 'pending')));
    });
    await this.audit.record({
      actorId: null,
      actorType: 'invitation',
      actorEmail: invitation.email,
      action: 'people.admins.invitation_accept',
      module: 'people',
      targetType: 'admin_user',
      targetId: adminId,
      after: { email: invitation.email, roleKey: role.key, status: 'active', invitedBy: invitation.invitedBy },
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
      requestId: meta.requestId ?? null,
    });
    const created = await this.database.db.select().from(adminUsers).where(eq(adminUsers.id, adminId)).limit(1);
    const admin = created[0];
    if (!admin) throw new KernelError('INVITATION_FAILED', 'Admin account could not be created', 500);
    return { ...this.auth.toPublicAdmin(admin), roles: [role] };
  }

  async updateStatus(actor: RequestActor, adminId: string, status: 'active' | 'suspended') {
    const access = await this.auth.loadAccess(adminId);
    if (!access) throw new KernelError('ADMIN_NOT_FOUND', 'Admin not found', 404);
    if (access.roles.some((role) => role.key === 'super_admin') && !actor.roles.includes('super_admin')) {
      throw new KernelError('HIGH_RISK_PERMISSION_FORBIDDEN', 'Only a Super Admin can change a Super Admin account', 403);
    }
    if (adminId === actor.adminId && status === 'suspended') {
      throw new KernelError('CANNOT_SUSPEND_SELF', 'You cannot suspend your own admin account', 400);
    }
    const before = { status: access.admin.status };
    const updated = await this.database.db.update(adminUsers).set({ status }).where(eq(adminUsers.id, adminId)).returning();
    const admin = updated[0] ?? { ...access.admin, status };
    if (status === 'suspended') await this.revokeSessionsFor(adminId);
    return { before, admin: { ...this.auth.toPublicAdmin(admin), roles: access.roles } };
  }

  async updateAdminRole(actor: RequestActor, adminId: string, roleId: string, reason?: string) {
    const access = await this.auth.loadAccess(adminId);
    if (!access) throw new KernelError('ADMIN_NOT_FOUND', 'Admin not found', 404);
    if (access.roles.some((role) => role.key === 'super_admin') && !actor.roles.includes('super_admin')) {
      throw new KernelError('HIGH_RISK_PERMISSION_FORBIDDEN', 'Only a Super Admin can change a Super Admin account', 403);
    }
    if (adminId === actor.adminId) {
      throw new KernelError('CANNOT_CHANGE_OWN_ROLE', 'You cannot change your own role', 400);
    }
    const roleRows = await this.database.db
      .select({ id: rolesTable.id, key: rolesTable.key, name: rolesTable.name })
      .from(rolesTable)
      .where(and(eq(rolesTable.id, roleId), isNull(rolesTable.deletedAt)))
      .limit(1);
    const role = roleRows[0];
    if (!role) throw new KernelError('ROLE_NOT_FOUND', 'Role not found', 404);
    const highRiskRows = await this.database.db
      .select({ isHighRisk: permissionsTable.isHighRisk })
      .from(rolePermissions)
      .innerJoin(permissionsTable, eq(rolePermissions.permissionId, permissionsTable.id))
      .where(eq(rolePermissions.roleId, role.id));
    if ((role.key === 'super_admin' || highRiskRows.some((row) => row.isHighRisk)) && !actor.roles.includes('super_admin')) {
      throw new KernelError('HIGH_RISK_PERMISSION_FORBIDDEN', 'Only a Super Admin can assign a role with high-risk permissions', 403);
    }
    if (access.roles.length === 1 && access.roles[0]?.id === role.id) {
      throw new KernelError('ROLE_UNCHANGED', 'This admin already has that role', 409);
    }
    const before = { roleIds: access.roles.map((item) => item.id), roleKeys: access.roles.map((item) => item.key), reason: reason ?? null };
    const now = new Date();
    await this.database.db.transaction(async (tx) => {
      await tx.delete(adminUserRoles).where(eq(adminUserRoles.adminUserId, adminId));
      await tx.insert(adminUserRoles).values({ adminUserId: adminId, roleId: role.id, assignedBy: actor.adminId, createdAt: now });
    });
    const updated = await this.auth.loadAccess(adminId);
    if (!updated) throw new KernelError('ADMIN_NOT_FOUND', 'Admin not found', 404);
    return { before, admin: { ...this.auth.toPublicAdmin(updated.admin), roles: updated.roles } };
  }

  async listAdminActivity(adminId: string, query: { page: number; pageSize: number }) {
    const access = await this.auth.loadAccess(adminId);
    if (!access) throw new KernelError('ADMIN_NOT_FOUND', 'Admin not found', 404);
    return this.audit.list({ actorId: adminId, page: query.page, pageSize: query.pageSize });
  }

  async listAdminSessions(adminId: string) {
    const access = await this.auth.loadAccess(adminId);
    if (!access) throw new KernelError('ADMIN_NOT_FOUND', 'Admin not found', 404);
    const rows = await this.database.db
      .select()
      .from(adminSessions)
      .where(eq(adminSessions.adminUserId, adminId))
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
      active: !row.revokedAt && row.expiresAt.getTime() > now,
    }));
  }

  async revokeAdminSessions(adminId: string) {
    const access = await this.auth.loadAccess(adminId);
    if (!access) throw new KernelError('ADMIN_NOT_FOUND', 'Admin not found', 404);
    const revokedSessions = await this.revokeSessionsFor(adminId);
    return { adminId, revokedSessions };
  }

  private async revokeSessionsFor(adminId: string): Promise<number> {
    const now = new Date();
    await this.database.db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(refreshTokens.adminUserId, adminId), isNull(refreshTokens.revokedAt)));
    const sessions = await this.database.db
      .update(adminSessions)
      .set({ revokedAt: now })
      .where(and(eq(adminSessions.adminUserId, adminId), isNull(adminSessions.revokedAt)))
      .returning({ id: adminSessions.id });
    return sessions.length;
  }

  async unlockAdmin(adminId: string) {
    const access = await this.auth.loadAccess(adminId);
    if (!access) throw new KernelError('ADMIN_NOT_FOUND', 'Admin not found', 404);
    const before = { failedLoginCount: access.admin.failedLoginCount, lockedUntil: access.admin.lockedUntil };
    const updated = await this.database.db
      .update(adminUsers)
      .set({ failedLoginCount: 0, lockedUntil: null })
      .where(eq(adminUsers.id, adminId))
      .returning();
    const admin = updated[0] ?? { ...access.admin, failedLoginCount: 0, lockedUntil: null };
    return { before, admin: { ...this.auth.toPublicAdmin(admin), roles: access.roles } };
  }
}
