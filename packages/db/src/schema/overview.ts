import { date, index, numeric, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { id, json, ref, timestamps, ts } from './helpers.js';

/** Overview module (section 9.1): daily metric rollups and the real-time activity feed. */

export const dailyMetrics = pgTable(
  'daily_metrics',
  {
    id: id(),
    date: date('date').notNull(),
    metricKey: text('metric_key').notNull(),
    dimension: text('dimension').notNull().default(''),
    value: numeric('value', { precision: 20, scale: 6 }).notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('daily_metrics_unique').on(t.date, t.metricKey, t.dimension),
    index('daily_metrics_metric_idx').on(t.metricKey, t.date),
  ],
);

/** Activity feed rows for the dashboard and real-time activity page. Never store PII in titles. */
export const activityEvents = pgTable(
  'activity_events',
  {
    id: id(),
    type: text('type').notNull(),
    severity: text('severity').notNull().default('info'),
    title: text('title').notNull(),
    description: text('description'),
    entityType: text('entity_type'),
    entityId: ref('entity_id'),
    metadata: json('metadata'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('activity_events_created_idx').on(t.createdAt),
    index('activity_events_type_idx').on(t.type),
    index('activity_events_severity_idx').on(t.severity),
  ],
);
