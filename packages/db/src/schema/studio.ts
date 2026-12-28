import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, json, money, ref, softDelete, timestamps, ts } from './helpers.js';

/** Studio module (section 9.1): Vocal Studio generations, AI providers, models, presets, voice profiles, quotas, music videos. */

export const aiProviders = pgTable(
  'ai_providers',
  {
    id: id(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('disabled'),
    baseUrl: text('base_url'),
    secretRef: text('secret_ref'),
    routingWeight: integer('routing_weight').notNull().default(100),
    latencyMs: integer('latency_ms'),
    successRate: numeric('success_rate', { precision: 5, scale: 2 }),
    costPerCallMinor: money('cost_per_call_minor'),
    lastCheckedAt: ts('last_checked_at'),
    metadata: json('metadata'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('ai_providers_key_uq').on(t.key)],
);

export const aiModels = pgTable(
  'ai_models',
  {
    id: id(),
    providerId: uuid('provider_id')
      .notNull()
      .references(() => aiProviders.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull().default('music'),
    status: text('status').notNull().default('active'),
    coinCost: money('coin_cost'),
    sortOrder: integer('sort_order').notNull().default(0),
    metadata: json('metadata'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('ai_models_provider_key_uq').on(t.providerId, t.key), index('ai_models_provider_idx').on(t.providerId)],
);

export const vocalStudioGenerations = pgTable(
  'vocal_studio_generations',
  {
    id: id(),
    reference: text('reference').notNull(),
    userId: ref('user_id').notNull(),
    providerId: uuid('provider_id').references(() => aiProviders.id, { onDelete: 'set null' }),
    modelKey: text('model_key'),
    featureType: text('feature_type').notNull(),
    status: text('status').notNull().default('queued'),
    prompt: text('prompt'),
    params: json('params'),
    coinCost: money('coin_cost').notNull().default(sql`0`),
    holdId: ref('hold_id'),
    resultUrl: text('result_url'),
    errorMessage: text('error_message'),
    flagged: boolean('flagged').notNull().default(false),
    durationSeconds: integer('duration_seconds'),
    startedAt: ts('started_at'),
    completedAt: ts('completed_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('vocal_studio_generations_reference_uq').on(t.reference),
    index('vocal_studio_generations_user_idx').on(t.userId),
    index('vocal_studio_generations_status_idx').on(t.status, t.createdAt),
    index('vocal_studio_generations_feature_idx').on(t.featureType),
  ],
);

export const generationEvents = pgTable(
  'generation_events',
  {
    id: id(),
    generationId: uuid('generation_id')
      .notNull()
      .references(() => vocalStudioGenerations.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    message: text('message'),
    metadata: json('metadata'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('generation_events_generation_idx').on(t.generationId, t.createdAt)],
);

export const studioPresets = pgTable(
  'studio_presets',
  {
    id: id(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    description: text('description'),
    params: json('params'),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex('studio_presets_key_uq').on(t.key)],
);

export const voiceProfiles = pgTable(
  'voice_profiles',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('consent_pending'),
    consent: boolean('consent').notNull().default(false),
    consentAt: ts('consent_at'),
    sampleUrl: text('sample_url'),
    modelRef: text('model_ref'),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index('voice_profiles_user_idx').on(t.userId), index('voice_profiles_status_idx').on(t.status)],
);

export const usageQuotas = pgTable(
  'usage_quotas',
  {
    id: id(),
    scope: text('scope').notNull().default('user'),
    userId: ref('user_id'),
    featureType: text('feature_type').notNull(),
    dailyLimit: money('daily_limit'),
    monthlyLimit: money('monthly_limit'),
    usedToday: money('used_today').notNull().default(sql`0`),
    usedThisMonth: money('used_this_month').notNull().default(sql`0`),
    periodStart: date('period_start'),
    ...timestamps(),
  },
  (t) => [index('usage_quotas_scope_idx').on(t.scope, t.featureType), index('usage_quotas_user_idx').on(t.userId)],
);

export const musicVideos = pgTable(
  'music_videos',
  {
    id: id(),
    reference: text('reference').notNull(),
    userId: ref('user_id').notNull(),
    generationId: uuid('generation_id').references(() => vocalStudioGenerations.id, { onDelete: 'set null' }),
    modelKey: text('model_key'),
    style: text('style'),
    status: text('status').notNull().default('queued'),
    coinCost: money('coin_cost').notNull().default(sql`0`),
    holdId: ref('hold_id'),
    outputUrl: text('output_url'),
    thumbnailUrl: text('thumbnail_url'),
    durationSeconds: integer('duration_seconds'),
    views: money('views').notNull().default(sql`0`),
    flagged: boolean('flagged').notNull().default(false),
    errorMessage: text('error_message'),
    retryCount: integer('retry_count').notNull().default(0),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex('music_videos_reference_uq').on(t.reference),
    index('music_videos_user_idx').on(t.userId),
    index('music_videos_status_idx').on(t.status, t.createdAt),
  ],
);
