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

/** Library module (section 9.1): music library, rights, distribution releases, deliveries, royalties, takedowns. */

export const genres = pgTable(
  'genres',
  {
    id: id(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex('genres_name_uq').on(t.name), uniqueIndex('genres_slug_uq').on(t.slug)],
);

export const albums = pgTable(
  'albums',
  {
    id: id(),
    ownerUserId: ref('owner_user_id').notNull(),
    title: text('title').notNull(),
    artistName: text('artist_name').notNull(),
    coverUrl: text('cover_url'),
    releaseType: text('release_type').notNull().default('single'),
    status: text('status').notNull().default('draft'),
    releasedAt: ts('released_at'),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index('albums_owner_idx').on(t.ownerUserId), index('albums_status_idx').on(t.status)],
);

export const tracks = pgTable(
  'tracks',
  {
    id: id(),
    ownerUserId: ref('owner_user_id').notNull(),
    albumId: uuid('album_id').references(() => albums.id, { onDelete: 'set null' }),
    genreId: uuid('genre_id').references(() => genres.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    artistName: text('artist_name').notNull(),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    audioUrl: text('audio_url'),
    coverUrl: text('cover_url'),
    lyrics: text('lyrics'),
    isrc: text('isrc'),
    status: text('status').notNull().default('draft'),
    streamCount: money('stream_count').notNull().default(sql`0`),
    metadata: json('metadata'),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex('tracks_isrc_uq').on(t.isrc),
    index('tracks_owner_idx').on(t.ownerUserId),
    index('tracks_album_idx').on(t.albumId),
    index('tracks_genre_idx').on(t.genreId),
    index('tracks_status_idx').on(t.status),
  ],
);

export const trackRights = pgTable(
  'track_rights',
  {
    id: id(),
    trackId: uuid('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'cascade' }),
    ownerUserId: ref('owner_user_id').notNull(),
    ownershipPercent: numeric('ownership_percent', { precision: 5, scale: 2 }).notNull().default('100'),
    rightsType: text('rights_type').notNull().default('original'),
    territories: json('territories'),
    agreementRef: text('agreement_ref'),
    verified: boolean('verified').notNull().default(false),
    ...timestamps(),
  },
  (t) => [uniqueIndex('track_rights_track_uq').on(t.trackId)],
);

export const playlists = pgTable(
  'playlists',
  {
    id: id(),
    ownerUserId: ref('owner_user_id').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    coverUrl: text('cover_url'),
    isPublic: boolean('is_public').notNull().default(false),
    trackCount: integer('track_count').notNull().default(0),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index('playlists_owner_idx').on(t.ownerUserId)],
);

export const playlistItems = pgTable(
  'playlist_items',
  {
    id: id(),
    playlistId: uuid('playlist_id')
      .notNull()
      .references(() => playlists.id, { onDelete: 'cascade' }),
    trackId: uuid('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('playlist_items_unique').on(t.playlistId, t.trackId), index('playlist_items_track_idx').on(t.trackId)],
);

export const distributionProfiles = pgTable(
  'distribution_profiles',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    artistName: text('artist_name').notNull(),
    labelName: text('label_name'),
    email: text('email'),
    phone: text('phone'),
    address: text('address'),
    completed: boolean('completed').notNull().default(false),
    ...timestamps(),
  },
  (t) => [uniqueIndex('distribution_profiles_user_uq').on(t.userId)],
);

export const distributionStores = pgTable(
  'distribution_stores',
  {
    id: id(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    leadTimeDays: integer('lead_time_days').notNull().default(7),
    logoUrl: text('logo_url'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex('distribution_stores_key_uq').on(t.key)],
);

export const releases = pgTable(
  'releases',
  {
    id: id(),
    reference: text('reference').notNull(),
    userId: ref('user_id').notNull(),
    profileId: uuid('profile_id').references(() => distributionProfiles.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    artistName: text('artist_name').notNull(),
    releaseType: text('release_type').notNull().default('single'),
    coverUrl: text('cover_url'),
    genreId: uuid('genre_id').references(() => genres.id, { onDelete: 'set null' }),
    language: text('language'),
    releaseDate: date('release_date'),
    status: text('status').notNull().default('draft'),
    upc: text('upc'),
    copyright: text('copyright'),
    rightsConfirmed: boolean('rights_confirmed').notNull().default(false),
    feeCoins: money('fee_coins').notNull().default(sql`2000`),
    feeHoldId: ref('fee_hold_id'),
    rejectionReason: text('rejection_reason'),
    submittedAt: ts('submitted_at'),
    liveAt: ts('live_at'),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex('releases_reference_uq').on(t.reference),
    index('releases_user_idx').on(t.userId),
    index('releases_status_idx').on(t.status, t.createdAt),
  ],
);

export const releaseTracks = pgTable(
  'release_tracks',
  {
    id: id(),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    trackId: uuid('track_id')
      .notNull()
      .references(() => tracks.id, { onDelete: 'restrict' }),
    position: integer('position').notNull().default(1),
    isrc: text('isrc'),
  },
  (t) => [uniqueIndex('release_tracks_unique').on(t.releaseId, t.position), index('release_tracks_track_idx').on(t.trackId)],
);

export const releasePlatforms = pgTable(
  'release_platforms',
  {
    id: id(),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => distributionStores.id, { onDelete: 'restrict' }),
    status: text('status').notNull().default('pending'),
    storeUrl: text('store_url'),
    deliveredAt: ts('delivered_at'),
    error: text('error'),
  },
  (t) => [uniqueIndex('release_platforms_unique').on(t.releaseId, t.storeId), index('release_platforms_store_idx').on(t.storeId)],
);

export const distributionDeliveries = pgTable(
  'distribution_deliveries',
  {
    id: id(),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    storeId: uuid('store_id')
      .notNull()
      .references(() => distributionStores.id, { onDelete: 'restrict' }),
    attempt: integer('attempt').notNull().default(1),
    status: text('status').notNull().default('pending'),
    providerRef: text('provider_ref'),
    error: text('error'),
    startedAt: ts('started_at'),
    finishedAt: ts('finished_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('distribution_deliveries_release_idx').on(t.releaseId), index('distribution_deliveries_status_idx').on(t.status)],
);

export const distributionStatusEvents = pgTable(
  'distribution_status_events',
  {
    id: id(),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    note: text('note'),
    actorType: text('actor_type').notNull().default('system'),
    actorId: ref('actor_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('distribution_status_events_release_idx').on(t.releaseId, t.createdAt)],
);

export const distributionFeeQuotes = pgTable(
  'distribution_fee_quotes',
  {
    id: id(),
    releaseId: uuid('release_id')
      .notNull()
      .references(() => releases.id, { onDelete: 'cascade' }),
    coins: money('coins').notNull(),
    status: text('status').notNull().default('quoted'),
    holdId: ref('hold_id'),
    transactionId: ref('transaction_id'),
    ...timestamps(),
  },
  (t) => [index('distribution_fee_quotes_release_idx').on(t.releaseId)],
);

export const royaltyStatements = pgTable(
  'royalty_statements',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    releaseId: uuid('release_id').references(() => releases.id, { onDelete: 'set null' }),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    platform: text('platform'),
    streams: money('streams').notNull().default(sql`0`),
    grossMinor: money('gross_minor').notNull().default(sql`0`),
    deductionsMinor: money('deductions_minor').notNull().default(sql`0`),
    netMinor: money('net_minor').notNull().default(sql`0`),
    currency: text('currency').notNull().default('NGN'),
    status: text('status').notNull().default('pending'),
    paidAt: ts('paid_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('royalty_statements_user_idx').on(t.userId), index('royalty_statements_status_idx').on(t.status)],
);

export const royaltySplits = pgTable(
  'royalty_splits',
  {
    id: id(),
    trackId: uuid('track_id').references(() => tracks.id, { onDelete: 'cascade' }),
    releaseId: uuid('release_id').references(() => releases.id, { onDelete: 'cascade' }),
    payeeUserId: ref('payee_user_id'),
    payeeName: text('payee_name').notNull(),
    percent: numeric('percent', { precision: 5, scale: 2 }).notNull(),
    role: text('role'),
    status: text('status').notNull().default('pending'),
    approvedBy: ref('approved_by'),
    approvedAt: ts('approved_at'),
    ...timestamps(),
  },
  (t) => [index('royalty_splits_release_idx').on(t.releaseId), index('royalty_splits_status_idx').on(t.status)],
);

export const takedownRequests = pgTable(
  'takedown_requests',
  {
    id: id(),
    releaseId: uuid('release_id').references(() => releases.id, { onDelete: 'cascade' }),
    trackId: uuid('track_id').references(() => tracks.id, { onDelete: 'cascade' }),
    requestedBy: ref('requested_by'),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('pending'),
    note: text('note'),
    decidedBy: ref('decided_by'),
    decidedAt: ts('decided_at'),
    ...timestamps(),
  },
  (t) => [index('takedown_requests_status_idx').on(t.status), index('takedown_requests_release_idx').on(t.releaseId)],
);
