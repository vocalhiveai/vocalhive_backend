import { z } from 'zod';
import { ACTIVITY_SEVERITIES, ACTIVITY_TYPES } from './overview-types.js';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Invalid date');

/** Platform Analytics query: date range plus optional compare toggle. Defaults to the last 30 days. */
export const analyticsQuerySchema = z
  .object({
    from: isoDate.optional(),
    to: isoDate.optional(),
    compare: z.enum(['true', 'false']).optional(),
  })
  .strict()
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: 'from must be on or before to',
    path: ['from'],
  });

export const activityQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    type: z.enum(ACTIVITY_TYPES).optional(),
    severity: z.enum(ACTIVITY_SEVERITIES).optional(),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
export type ActivityQuery = z.infer<typeof activityQuerySchema>;
