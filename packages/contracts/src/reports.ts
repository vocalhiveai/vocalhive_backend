import { z } from 'zod';

/** Reports & BI contracts (build.md Phase 13 / sections 7.7 and 9.1). */

export const REPORT_KEYS = [
  'executive',
  'financial',
  'users',
  'creators',
  'wallets',
  'gifting',
  'livestream',
  'studio',
  'mixhive',
  'music',
  'contest',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export const REPORT_FORMATS = ['csv', 'pdf'] as const;
export const REPORT_SCHEDULES = ['daily', 'weekly', 'monthly'] as const;

const dateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .optional();

export const reportKeyParamsSchema = z.object({ key: z.enum(REPORT_KEYS) }).strict();
export const reportQuerySchema = z.object({ from: dateSchema, to: dateSchema }).strict();
export const reportExportParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const reportExportCreateSchema = z
  .object({ format: z.enum(REPORT_FORMATS).default('csv'), from: dateSchema, to: dateSchema })
  .strict();
export const reportExportsListSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    reportKey: z.enum(REPORT_KEYS).optional(),
    status: z.enum(['queued', 'processing', 'completed', 'failed']).optional(),
  })
  .strict();
export const reportSchedulesListSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    reportKey: z.enum(REPORT_KEYS).optional(),
    active: z.coerce.boolean().optional(),
  })
  .strict();
export const reportScheduleCreateSchema = z
  .object({
    reportKey: z.enum(REPORT_KEYS),
    format: z.enum(REPORT_FORMATS).default('csv'),
    schedule: z.enum(REPORT_SCHEDULES),
    recipients: z.array(z.string().trim().email().max(160)).min(1).max(20),
    params: z.object({ from: dateSchema, to: dateSchema }).strict().optional(),
    reason: z.string().trim().min(2).max(400),
  })
  .strict();
export const reportScheduleParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const reportScheduleUpdateSchema = z
  .object({
    schedule: z.enum(REPORT_SCHEDULES).optional(),
    recipients: z.array(z.string().trim().email().max(160)).min(1).max(20).optional(),
    isActive: z.boolean().optional(),
    format: z.enum(REPORT_FORMATS).optional(),
    reason: z.string().trim().min(2).max(400),
  })
  .strict()
  .refine(
    (value) =>
      value.schedule !== undefined || value.recipients !== undefined || value.isActive !== undefined || value.format !== undefined,
    { message: 'Provide at least one change' },
  );

export type ReportExportCreate = z.infer<typeof reportExportCreateSchema>;
export type ReportScheduleCreate = z.infer<typeof reportScheduleCreateSchema>;
export type ReportScheduleUpdate = z.infer<typeof reportScheduleUpdateSchema>;
