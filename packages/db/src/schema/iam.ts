import { boolean, index, integer, jsonb, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, json, ref, softDelete, timestamps, ts } from './helpers.js';

/** IAM module (section 9.1): admins, roles, permissions, sessions, invitations, audit. */

export const roles = pgTable(
  'roles',
  {
    id: id(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isSystem: boolean('is_system').notNull().default(false),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [uniqueIndex('roles_key_uq').on(t.key)],
);

export const permissions = pgTable(
  'permissions',
  {
    id: id(),
    key: text('key').notNull(),
    module: text('module').notNull(),
    description: text('description'),
    isHighRisk: boolean('is_high_risk').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('permissions_key_uq').on(t.key), index('permissions_module_idx').on(t.module)],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] }), index('role_permissions_permission_idx').on(t.permissionId)],
);

export const adminUsers = pgTable(
  'admin_users',
  {
    id: id(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    passwordHash: text('password_hash'),
    status: text('status').notNull().default('active'),
    totpSecretEncrypted: text('totp_secret_encrypted'),
    totpEnabled: boolean('totp_enabled').notNull().default(false),
    recoveryCodes: jsonb('recovery_codes').$type<string[]>(),
    lastLoginAt: ts('last_login_at'),
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    lockedUntil: ts('locked_until'),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [uniqueIndex('admin_users_email_uq').on(t.email), index('admin_users_status_idx').on(t.status)],
);

export const adminUserRoles = pgTable(
  'admin_user_roles',
  {
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    assignedBy: ref('assigned_by'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.adminUserId, t.roleId] }), index('admin_user_roles_role_idx').on(t.roleId)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: id(),
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    familyId: uuid('family_id').notNull(),
    replacedByTokenId: ref('replaced_by_token_id'),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('refresh_tokens_hash_uq').on(t.tokenHash),
    index('refresh_tokens_family_idx').on(t.familyId),
    index('refresh_tokens_admin_idx').on(t.adminUserId),
  ],
);

export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: id(),
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    refreshTokenId: uuid('refresh_token_id').references(() => refreshTokens.id, { onDelete: 'set null' }),
    ip: text('ip'),
    userAgent: text('user_agent'),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('admin_sessions_admin_idx').on(t.adminUserId), index('admin_sessions_expires_idx').on(t.expiresAt)],
);

export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: id(),
    email: text('email').notNull(),
    adminUserId: ref('admin_user_id'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    success: boolean('success').notNull().default(false),
    reason: text('reason'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('login_attempts_email_idx').on(t.email, t.createdAt), index('login_attempts_ip_idx').on(t.ip, t.createdAt)],
);

export const adminInvitations = pgTable(
  'admin_invitations',
  {
    id: id(),
    email: text('email').notNull(),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'restrict' }),
    tokenHash: text('token_hash').notNull(),
    invitedBy: uuid('invited_by').references(() => adminUsers.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('pending'),
    expiresAt: ts('expires_at').notNull(),
    acceptedAt: ts('accepted_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('admin_invitations_token_uq').on(t.tokenHash),
    index('admin_invitations_email_idx').on(t.email),
    index('admin_invitations_status_idx').on(t.status),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    actorId: ref('actor_id'),
    actorType: text('actor_type').notNull().default('admin'),
    actorEmail: text('actor_email'),
    action: text('action').notNull(),
    module: text('module'),
    targetType: text('target_type'),
    targetId: ref('target_id'),
    before: json('before'),
    after: json('after'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    requestId: text('request_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_created_idx').on(t.createdAt),
    index('audit_logs_actor_idx').on(t.actorId),
    index('audit_logs_action_idx').on(t.action),
    index('audit_logs_target_idx').on(t.targetType, t.targetId),
  ],
);
