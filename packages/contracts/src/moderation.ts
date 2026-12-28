import { z } from 'zod';

/** Content Moderation contracts (build.md section 7.4 / Phase 10). */

export const MODERATION_CASE_STATUSES = ['open', 'under_review', 'resolved', 'appealed'] as const;
export const MODERATION_CASE_VIEWS = ['open', 'under_review', 'resolved', 'appealed'] as const;
export const MODERATION_SOURCES = ['report', 'auto_flag'] as const;
export const MODERATION_ACTIONS = ['approve', 'remove', 'warn', 'suspend', 'escalate'] as const;

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const searchSchema = z.string().trim().max(120).optional();
const uuidSchema = z.string().uuid();
const reasonSchema = z.string().trim().min(2).max(400);

export const moderationCasesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MODERATION_CASE_STATUSES).optional(),
    source: z.enum(MODERATION_SOURCES).optional(),
    contentType: z.string().trim().max(40).optional(),
  })
  .strict();

export const moderationCaseParamsSchema = z.object({ id: uuidSchema }).strict();
export const moderationActionSchema = z
  .object({
    action: z.enum(MODERATION_ACTIONS),
    reason: reasonSchema,
  })
  .strict();
export const moderationBulkSchema = z
  .object({
    caseIds: z.array(uuidSchema).min(1).max(50),
    action: z.enum(MODERATION_ACTIONS),
    reason: reasonSchema,
  })
  .strict();

export type ModerationCasesQuery = z.infer<typeof moderationCasesQuerySchema>;
export type ModerationAction = z.infer<typeof moderationActionSchema>;
export type ModerationBulk = z.infer<typeof moderationBulkSchema>;
export type ModerationActionName = (typeof MODERATION_ACTIONS)[number];

export interface ModerationCaseItem {
  id: string;
  caseNumber: string;
  source: string;
  contentType: string;
  contentId: string;
  reportedByUserId: string | null;
  reporterName: string | null;
  reporterHandle: string | null;
  reason: string;
  riskScore: number | null;
  priority: string;
  status: string;
  assignedTo: string | null;
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  reportCount: number;
  contentPreview: string | null;
}

export interface ModerationCaseDetail extends ModerationCaseItem {
  reports: Array<{
    id: string;
    reporterUserId: string | null;
    reporterName: string | null;
    targetType: string;
    targetId: string;
    reason: string;
    details: string | null;
    createdAt: string;
  }>;
  actions: Array<{
    id: string;
    actorId: string | null;
    actorEmail: string | null;
    action: string;
    reason: string | null;
    notes: string | null;
    after: Record<string, unknown> | null;
    createdAt: string;
  }>;
}

export interface ModerationStats {
  openQueue: number;
  underReview: number;
  resolvedToday: number;
  averageReviewHours: number;
  autoFlagged: number;
}
