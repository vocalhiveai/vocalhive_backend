import { boolean, index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { id, json, ref, timestamps, ts } from './helpers.js';

/** Reports module (section 9.1): report definitions, exports and schedules. */

export const reportDefinitions = pgTable(
  'report_definitions',
  {
    id: id(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    category: text('category'),
    defaultRangeDays: integer('default_range_days').notNull().default(30),
    formats: json('formats'),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex('report_definitions_key_uq').on(t.key)],
);

export const reportExports = pgTable(
  'report_exports',
  {
    id: id(),
    reportKey: text('report_key').notNull(),
    format: text('format').notNull().default('csv'),
    status: text('status').notNull().default('queued'),
    params: json('params'),
    fileUrl: text('file_url'),
    fileName: text('file_name'),
    rowCount: integer('row_count'),
    requestedBy: ref('requested_by'),
    expiresAt: ts('expires_at'),
    error: text('error'),
    createdAt: ts('created_at').notNull().defaultNow(),
    completedAt: ts('completed_at'),
  },
  (t) => [index('report_exports_status_idx').on(t.status), index('report_exports_requested_by_idx').on(t.requestedBy)],
);

export const scheduledReports = pgTable(
  'scheduled_reports',
  {
    id: id(),
    reportKey: text('report_key').notNull(),
    format: text('format').notNull().default('csv'),
    schedule: text('schedule').notNull(),
    recipients: json('recipients'),
    params: json('params'),
    isActive: boolean('is_active').notNull().default(true),
    nextRunAt: ts('next_run_at'),
    lastRunAt: ts('last_run_at'),
    createdBy: ref('created_by'),
    ...timestamps(),
  },
  (t) => [index('scheduled_reports_active_idx').on(t.isActive, t.nextRunAt)],
);
