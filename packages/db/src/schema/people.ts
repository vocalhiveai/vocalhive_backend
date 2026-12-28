import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, json, money, ref, softDelete, timestamps, ts } from './helpers.js';

/** People module (section 9.1): mobile users, KYC, creators and creator payouts. */

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email'),
    phone: text('phone'),
    handle: text('handle').notNull(),
    fullName: text('full_name').notNull(),
    status: text('status').notNull().default('active'),
    kycTier: integer('kyc_tier').notNull().default(0),
    emailVerifiedAt: ts('email_verified_at'),
    phoneVerifiedAt: ts('phone_verified_at'),
    lastActiveAt: ts('last_active_at'),
    suspendedAt: ts('suspended_at'),
    suspensionReason: text('suspension_reason'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex('users_handle_uq').on(t.handle),
    uniqueIndex('users_email_uq').on(t.email),
    uniqueIndex('users_phone_uq').on(t.phone),
    index('users_status_idx').on(t.status),
    index('users_created_idx').on(t.createdAt),
  ],
);

export const userProfiles = pgTable(
  'user_profiles',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    avatarUrl: text('avatar_url'),
    bio: text('bio'),
    country: text('country'),
    region: text('region'),
    city: text('city'),
    timezone: text('timezone'),
    locale: text('locale'),
    dateOfBirth: date('date_of_birth'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('user_profiles_user_uq').on(t.userId)],
);

export const userStatusHistory = pgTable(
  'user_status_history',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    reason: text('reason'),
    actorId: ref('actor_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('user_status_history_user_idx').on(t.userId, t.createdAt)],
);

export const kycVerifications = pgTable(
  'kyc_verifications',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tier: integer('tier').notNull().default(1),
    status: text('status').notNull().default('pending'),
    bvnMasked: text('bvn_masked'),
    ninMasked: text('nin_masked'),
    documentUrls: jsonb('document_urls').$type<string[]>(),
    selfieUrl: text('selfie_url'),
    reviewNote: text('review_note'),
    reviewedBy: ref('reviewed_by'),
    reviewedAt: ts('reviewed_at'),
    ...timestamps(),
  },
  (t) => [index('kyc_verifications_user_idx').on(t.userId), index('kyc_verifications_status_idx').on(t.status)],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceName: text('device_name'),
    platform: text('platform'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('user_sessions_user_idx').on(t.userId, t.lastSeenAt),
    index('user_sessions_revoked_idx').on(t.revokedAt),
  ],
);

export const creators = pgTable(
  'creators',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    creatorType: text('creator_type').notNull().default('artist'),
    status: text('status').notNull().default('pending'),
    verifiedAt: ts('verified_at'),
    verifiedBy: ref('verified_by'),
    rejectionReason: text('rejection_reason'),
    followersCount: integer('followers_count').notNull().default(0),
    totalEarningsMinor: money('total_earnings_minor').notNull().default(sql`0`),
    currency: text('currency').notNull().default('NGN'),
    featured: boolean('featured').notNull().default(false),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex('creators_user_uq').on(t.userId),
    index('creators_status_idx').on(t.status),
    index('creators_featured_idx').on(t.featured),
  ],
);

export const creatorPayouts = pgTable(
  'creator_payouts',
  {
    id: id(),
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => creators.id, { onDelete: 'restrict' }),
    reference: text('reference').notNull(),
    amountMinor: money('amount_minor').notNull(),
    currency: text('currency').notNull().default('NGN'),
    status: text('status').notNull().default('pending'),
    destination: json('destination'),
    reason: text('reason'),
    processedBy: ref('processed_by'),
    processedAt: ts('processed_at'),
    paidAt: ts('paid_at'),
    failureReason: text('failure_reason'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('creator_payouts_reference_uq').on(t.reference),
    index('creator_payouts_creator_idx').on(t.creatorId),
    index('creator_payouts_status_idx').on(t.status, t.createdAt),
  ],
);

export const creatorPayoutItems = pgTable(
  'creator_payout_items',
  {
    id: id(),
    payoutId: uuid('payout_id')
      .notNull()
      .references(() => creatorPayouts.id, { onDelete: 'cascade' }),
    sourceType: text('source_type').notNull(),
    sourceId: ref('source_id'),
    description: text('description').notNull(),
    amountMinor: money('amount_minor').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('creator_payout_items_payout_idx').on(t.payoutId)],
);
