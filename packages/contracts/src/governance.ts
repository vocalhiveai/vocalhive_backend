import { z } from 'zod';

/** Governance contracts (build.md Phase 14): settings, security, monitoring, errors, audit. */

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const reasonSchema = z.string().trim().min(2, 'A reason with at least 2 characters is required').max(300);

export const GOVERNANCE_SETTING_CATEGORIES = [
  'general',
  'branding',
  'localization',
  'payments',
  'email_sms',
  'storage',
  'maintenance',
] as const;
export type GovernanceSettingCategory = (typeof GOVERNANCE_SETTING_CATEGORIES)[number];

export const governanceSettingCategorySchema = z.enum(GOVERNANCE_SETTING_CATEGORIES);
export const governanceSettingCategoryParamsSchema = z.object({ category: governanceSettingCategorySchema }).strict();

export const governanceSettingsUpdateSchema = z
  .object({
    category: governanceSettingCategorySchema,
    values: z.record(z.string(), z.unknown()),
    reason: reasonSchema,
  })
  .strict();
export type GovernanceSettingsUpdate = z.infer<typeof governanceSettingsUpdateSchema>;

export const featureFlagParamsSchema = z
  .object({ key: z.string().trim().min(2).max(80).regex(/^[a-z0-9_.-]+$/) })
  .strict();
export const featureFlagUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    description: z.string().trim().max(300).nullable().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.enabled !== undefined || value.description !== undefined, {
    message: 'Provide enabled or description',
  });

const pngJpegWebp = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const brandingAssetSchema = z
  .object({
    kind: z.enum(['logo', 'favicon']),
    fileName: z.string().trim().min(1).max(120),
    contentType: z.enum(pngJpegWebp),
    dataBase64: z
      .string()
      .min(8)
      .max(8_000_000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'File data must be base64'),
    reason: reasonSchema,
  })
  .strict();
export type BrandingAssetInput = z.infer<typeof brandingAssetSchema>;

export const securitySessionsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.enum(['active', 'revoked', 'all']).default('all'),
    search: z.string().trim().max(120).optional(),
  })
  .strict();
export type SecuritySessionsQuery = z.infer<typeof securitySessionsQuerySchema>;

export const securitySessionParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const securitySessionRevokeSchema = z.object({ reason: reasonSchema }).strict();

export const loginAttemptsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    result: z.enum(['all', 'success', 'failed']).default('all'),
    search: z.string().trim().max(120).optional(),
  })
  .strict();
export type LoginAttemptsQuery = z.infer<typeof loginAttemptsQuerySchema>;

const ipv4Cidr = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\/(?:3[0-2]|[12]?\d))?$/;
const ipv6Cidr = /^[0-9A-Fa-f:]{2,39}(?:\/(?:12[0-8]|1[01]\d|[1-9]?\d))?$/;

export const cidrSchema = z
  .string()
  .trim()
  .min(2)
  .max(50)
  .refine((value) => ipv4Cidr.test(value) || (value.includes(':') && ipv6Cidr.test(value)), {
    message: 'Enter a valid IPv4 or IPv6 address or CIDR block',
  });

export const ipAllowlistCreateSchema = z
  .object({
    cidr: cidrSchema,
    label: z.string().trim().max(120).optional(),
    isActive: z.boolean().default(true),
    reason: reasonSchema,
  })
  .strict();
export type IpAllowlistCreate = z.infer<typeof ipAllowlistCreateSchema>;

export const ipAllowlistParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const ipAllowlistUpdateSchema = z
  .object({
    cidr: cidrSchema.optional(),
    label: z.string().trim().max(120).nullable().optional(),
    isActive: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.cidr !== undefined || value.label !== undefined || value.isActive !== undefined, {
    message: 'Provide at least one field to update',
  });

export const twoFactorPolicySchema = z
  .object({
    enforceForAll: z.boolean().default(false),
    enforceForRoles: z.array(z.string().trim().min(2).max(60)).max(50).default([]),
    reason: reasonSchema,
  })
  .strict();
export type TwoFactorPolicyInput = z.infer<typeof twoFactorPolicySchema>;

export const monitoringQueueQuerySchema = z
  .object({
    state: z.enum(['failed', 'completed', 'delayed', 'active', 'waiting']).default('failed'),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export const monitoringQueueParamsSchema = z.object({ queue: z.string().trim().min(2).max(80) }).strict();

export const monitoringQueueActionSchema = z
  .object({
    action: z.enum(['retry', 'drain']),
    jobId: z.string().trim().min(1).max(200).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.action !== 'retry' || (value.jobId !== undefined && value.jobId.length > 0), {
    message: 'jobId is required to retry a job',
  });
export type MonitoringQueueAction = z.infer<typeof monitoringQueueActionSchema>;

export const incidentSeveritySchema = z.enum(['sev1', 'sev2', 'sev3', 'sev4']);
export const incidentStatusSchema = z.enum(['open', 'monitoring', 'resolved']);

export const incidentCreateSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().max(2000).optional(),
    severity: incidentSeveritySchema.default('sev3'),
    reason: reasonSchema,
  })
  .strict();
export type IncidentCreate = z.infer<typeof incidentCreateSchema>;

export const incidentParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const incidentUpdateSchema = z
  .object({
    status: incidentStatusSchema,
    reason: reasonSchema,
  })
  .strict();

export const errorLevelSchema = z.enum(['fatal', 'error', 'warning', 'info']);
export const errorIssueStatusSchema = z.enum(['unresolved', 'resolved', 'ignored']);

export const errorIssuesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: z.string().trim().max(120).optional(),
    status: errorIssueStatusSchema.optional(),
    level: errorLevelSchema.optional(),
    service: z.string().trim().max(60).optional(),
  })
  .strict();
export type ErrorIssuesQuery = z.infer<typeof errorIssuesQuerySchema>;

export const errorIssueParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const errorIssueUpdateSchema = z
  .object({
    status: errorIssueStatusSchema.optional(),
    assigneeId: z.string().uuid().nullable().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.status !== undefined || value.assigneeId !== undefined, {
    message: 'Provide status or assigneeId',
  });

export const errorEventsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    issueId: z.string().uuid().optional(),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

export const alertRuleSeveritySchema = z.enum(['critical', 'warning', 'info']);
export const alertRulesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: z.string().trim().max(120).optional(),
    active: z.enum(['true', 'false']).optional(),
  })
  .strict();

const channelsSchema = z.array(z.string().trim().min(1).max(60)).max(10).default(['in_app']);

export const alertRuleCreateSchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    metric: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(/^[a-zA-Z_:][a-zA-Z0-9_:.-]*$/, 'Use a Prometheus metric name'),
    condition: z.enum(['gt', 'gte', 'lt', 'lte', 'eq']),
    threshold: z.union([z.number(), z.string().trim().min(1).max(40)]),
    severity: alertRuleSeveritySchema.default('warning'),
    isActive: z.boolean().default(true),
    channels: channelsSchema,
    reason: reasonSchema,
  })
  .strict();
export type AlertRuleCreate = z.infer<typeof alertRuleCreateSchema>;

export const alertRuleParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const alertRuleUpdateSchema = z
  .object({
    name: z.string().trim().min(3).max(120).optional(),
    metric: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(/^[a-zA-Z_:][a-zA-Z0-9_:.-]*$/)
      .optional(),
    condition: z.enum(['gt', 'gte', 'lt', 'lte', 'eq']).optional(),
    threshold: z.union([z.number(), z.string().trim().min(1).max(40)]).optional(),
    severity: alertRuleSeveritySchema.optional(),
    isActive: z.boolean().optional(),
    channels: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.metric !== undefined ||
      value.condition !== undefined ||
      value.threshold !== undefined ||
      value.severity !== undefined ||
      value.isActive !== undefined ||
      value.channels !== undefined,
    { message: 'Provide at least one field to update' },
  );
export type AlertRuleUpdate = z.infer<typeof alertRuleUpdateSchema>;
