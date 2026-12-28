import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { id, json, ref, timestamps, ts } from './helpers.js';

/** Platform module (section 9.1): settings, flags, outbox, idempotency, encrypted secrets. */

export const appSettings = pgTable(
  'app_settings',
  {
    id: id(),
    key: text('key').notNull(),
    // Settings hold any JSON value (boolean, string, number, object).
    value: jsonb('value').$type<unknown>().notNull(),
    updatedBy: ref('updated_by'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('app_settings_key_uq').on(t.key)],
);

export const featureFlags = pgTable(
  'feature_flags',
  {
    id: id(),
    key: text('key').notNull(),
    description: text('description'),
    enabled: boolean('enabled').notNull().default(false),
    rules: json('rules'),
    updatedBy: ref('updated_by'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('feature_flags_key_uq').on(t.key)],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: id(),
    eventType: text('event_type').notNull(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: ref('aggregate_id').notNull(),
    payload: json('payload').notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    availableAt: ts('available_at').notNull().defaultNow(),
    processedAt: ts('processed_at'),
    lastError: text('last_error'),
    ...timestamps(),
  },
  (t) => [
    index('outbox_events_status_idx').on(t.status, t.availableAt),
    index('outbox_events_aggregate_idx').on(t.aggregateType, t.aggregateId),
  ],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: id(),
    key: text('key').notNull(),
    scope: text('scope').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status'),
    responseBody: json('response_body'),
    expiresAt: ts('expires_at').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('idempotency_keys_scope_key_uq').on(t.scope, t.key),
    index('idempotency_keys_expires_idx').on(t.expiresAt),
  ],
);

export const encryptedSecrets = pgTable(
  'encrypted_secrets',
  {
    id: id(),
    name: text('name').notNull(),
    cipherText: text('cipher_text').notNull(),
    iv: text('iv').notNull(),
    authTag: text('auth_tag').notNull(),
    keyVersion: integer('key_version').notNull().default(1),
    lastFour: text('last_four'),
    updatedBy: ref('updated_by'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('encrypted_secrets_name_uq').on(t.name)],
);
