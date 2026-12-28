import { index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { id, json, ref, timestamps, ts } from './helpers.js';

/** Moderation module (section 9.1): cases, reports and actions. */

export const moderationCases = pgTable(
  'moderation_cases',
  {
    id: id(),
    caseNumber: text('case_number').notNull(),
    source: text('source').notNull().default('report'),
    contentType: text('content_type').notNull(),
    contentId: ref('content_id').notNull(),
    reportedByUserId: ref('reported_by_user_id'),
    reason: text('reason').notNull(),
    riskScore: integer('risk_score'),
    priority: text('priority').notNull().default('normal'),
    status: text('status').notNull().default('open'),
    assignedTo: ref('assigned_to'),
    resolution: text('resolution'),
    resolvedBy: ref('resolved_by'),
    resolvedAt: ts('resolved_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('moderation_cases_number_uq').on(t.caseNumber),
    index('moderation_cases_status_idx').on(t.status, t.createdAt),
    index('moderation_cases_content_idx').on(t.contentType, t.contentId),
  ],
);

export const moderationReports = pgTable(
  'moderation_reports',
  {
    id: id(),
    caseId: ref('case_id'),
    reporterUserId: ref('reporter_user_id'),
    targetType: text('target_type').notNull(),
    targetId: ref('target_id').notNull(),
    reason: text('reason').notNull(),
    details: text('details'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('moderation_reports_case_idx').on(t.caseId), index('moderation_reports_target_idx').on(t.targetType, t.targetId)],
);

export const moderationActions = pgTable(
  'moderation_actions',
  {
    id: id(),
    caseId: ref('case_id').notNull(),
    actorId: ref('actor_id'),
    action: text('action').notNull(),
    reason: text('reason'),
    notes: text('notes'),
    before: json('before'),
    after: json('after'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('moderation_actions_case_idx').on(t.caseId)],
);
