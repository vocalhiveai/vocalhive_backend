import { boolean, index, integer, numeric, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { id, json, ref, timestamps, ts } from './helpers.js';

/** Governance module (section 9.1): settings, security events, allowlist, alerts, errors, incidents, health checks. */

export const systemSettings = pgTable(
  'system_settings',
  {
    id: id(),
    key: text('key').notNull(),
    value: json('value').notNull(),
    category: text('category').notNull().default('general'),
    updatedBy: ref('updated_by'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('system_settings_key_uq').on(t.key), index('system_settings_category_idx').on(t.category)],
);

export const securityEvents = pgTable(
  'security_events',
  {
    id: id(),
    type: text('type').notNull(),
    severity: text('severity').notNull().default('info'),
    actorId: ref('actor_id'),
    userId: ref('user_id'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    description: text('description').notNull(),
    metadata: json('metadata'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('security_events_created_idx').on(t.createdAt), index('security_events_severity_idx').on(t.severity)],
);

export const ipAllowlist = pgTable(
  'ip_allowlist',
  {
    id: id(),
    cidr: text('cidr').notNull(),
    label: text('label'),
    isActive: boolean('is_active').notNull().default(true),
    createdBy: ref('created_by'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('ip_allowlist_cidr_uq').on(t.cidr)],
);

export const alertRules = pgTable(
  'alert_rules',
  {
    id: id(),
    name: text('name').notNull(),
    metric: text('metric').notNull(),
    condition: text('condition').notNull(),
    threshold: numeric('threshold', { precision: 20, scale: 6 }),
    severity: text('severity').notNull().default('warning'),
    isActive: boolean('is_active').notNull().default(true),
    channels: json('channels'),
    createdBy: ref('created_by'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('alert_rules_name_uq').on(t.name)],
);

export const errorIssues = pgTable(
  'error_issues',
  {
    id: id(),
    fingerprint: text('fingerprint').notNull(),
    title: text('title').notNull(),
    level: text('level').notNull().default('error'),
    service: text('service').notNull().default('api'),
    count: integer('count').notNull().default(1),
    firstSeenAt: ts('first_seen_at').notNull().defaultNow(),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    status: text('status').notNull().default('unresolved'),
    assigneeId: ref('assignee_id'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('error_issues_fingerprint_uq').on(t.fingerprint), index('error_issues_status_idx').on(t.status, t.lastSeenAt)],
);

export const errorEvents = pgTable(
  'error_events',
  {
    id: id(),
    issueId: ref('issue_id'),
    message: text('message').notNull(),
    stackTrace: text('stack_trace'),
    requestId: text('request_id'),
    userId: ref('user_id'),
    url: text('url'),
    metadata: json('metadata'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('error_events_issue_idx').on(t.issueId, t.createdAt)],
);

export const incidents = pgTable(
  'incidents',
  {
    id: id(),
    title: text('title').notNull(),
    description: text('description'),
    severity: text('severity').notNull().default('sev3'),
    status: text('status').notNull().default('open'),
    startedAt: ts('started_at').notNull().defaultNow(),
    resolvedAt: ts('resolved_at'),
    createdBy: ref('created_by'),
    ...timestamps(),
  },
  (t) => [index('incidents_status_idx').on(t.status, t.startedAt)],
);

export const systemChecks = pgTable(
  'system_checks',
  {
    id: id(),
    service: text('service').notNull(),
    status: text('status').notNull().default('up'),
    latencyMs: integer('latency_ms'),
    uptimePercent: numeric('uptime_percent', { precision: 5, scale: 2 }),
    details: json('details'),
    checkedAt: ts('checked_at').notNull().defaultNow(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('system_checks_service_idx').on(t.service, t.checkedAt)],
);
