import { z } from 'zod';

/**
 * IAM contracts (build.md section 9.1 / Phase 4).
 * All request schemas are strict: unknown fields are rejected.
 */

export const adminEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** Admin password policy: at least 12 characters, upper and lower case, a number and a symbol. */
export const adminPasswordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(200)
  .regex(/[a-z]/, 'Password must contain a lower-case letter')
  .regex(/[A-Z]/, 'Password must contain an upper-case letter')
  .regex(/[0-9]/, 'Password must contain a number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain a symbol');

export const loginSchema = z
  .object({
    email: adminEmailSchema,
    password: z.string().min(1).max(200),
    totpCode: z.string().regex(/^\d{6}$/).optional(),
    recoveryCode: z.string().trim().min(4).max(40).optional(),
  })
  .strict();
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(500).optional() }).strict();

export const stepUpSchema = z
  .object({
    password: z.string().min(1).max(200).optional(),
    totpCode: z.string().regex(/^\d{6}$/).optional(),
  })
  .strict()
  .refine((value) => (value.password !== undefined) !== (value.totpCode !== undefined), {
    message: 'Provide either password or totpCode',
  });

export const twoFactorVerifySchema = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
export const twoFactorDisableSchema = z.object({ password: z.string().min(1).max(200) }).strict();

export const inviteAdminSchema = z
  .object({
    email: adminEmailSchema,
    roleId: z.string().uuid(),
    fullName: z.string().trim().min(2).max(120).optional(),
  })
  .strict();

export const acceptInvitationSchema = z
  .object({
    token: z.string().min(20).max(500),
    fullName: z.string().trim().min(2).max(120),
    password: adminPasswordSchema,
  })
  .strict();

export const updateAdminStatusSchema = z.object({ status: z.enum(['active', 'suspended']) }).strict();

export const createRoleSchema = z
  .object({
    key: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z][a-z0-9_]{1,40}$/, 'Role key must start with a letter and use lower-case letters, numbers or _'),
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(300).optional(),
    permissionKeys: z.array(z.string().min(1).max(100)).max(200).default([]),
  })
  .strict();

export const updateRoleSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    permissionKeys: z.array(z.string().min(1).max(100)).max(200).optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.description !== undefined || value.permissionKeys !== undefined, {
    message: 'Provide at least one field to update',
  });

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);

export const adminListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: z.string().trim().max(120).optional(),
    status: z.enum(['active', 'suspended', 'invited']).optional(),
    roleId: z.string().uuid().optional(),
  })
  .strict();

export const invitationListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.enum(['pending', 'accepted', 'revoked', 'expired']).optional(),
  })
  .strict();

export const auditLogQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    actorId: z.string().uuid().optional(),
    actorEmail: z.string().trim().max(254).optional(),
    search: z.string().trim().max(120).optional(),
    category: z.enum(['all', 'security', 'finance', 'content']).optional(),
    action: z.string().trim().min(1).max(120).optional(),
    module: z.string().trim().min(1).max(60).optional(),
    targetType: z.string().trim().min(1).max(60).optional(),
    targetId: z.string().uuid().optional(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const sessionParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const adminParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const updateAdminRoleSchema = z
  .object({ roleId: z.string().uuid(), reason: z.string().trim().max(300).optional() })
  .strict();
export const adminActivityQuerySchema = z
  .object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) })
  .strict();

export const COOKIE_NAMES = {
  access: 'vh_access',
  refresh: 'vh_refresh',
  csrf: 'vh_csrf',
} as const;

export const STEP_UP_TTL_SECONDS = 300;
export const MAX_FAILED_LOGINS = 10;
export const LOCKOUT_MINUTES = 15;
export const INVITATION_TTL_HOURS = 72;
