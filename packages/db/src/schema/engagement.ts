import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, json, money, ref, softDelete, timestamps, ts } from './helpers.js';

/** Engagement module (section 9.1): gifts, livestreams, messaging, social reports, contests and judges. */

export const giftCategories = pgTable(
  'gift_categories',
  {
    id: id(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex('gift_categories_name_uq').on(t.name), uniqueIndex('gift_categories_slug_uq').on(t.slug)],
);

export const gifts = pgTable(
  'gifts',
  {
    id: id(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => giftCategories.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description'),
    coinCost: money('coin_cost').notNull(),
    imageUrl: text('image_url'),
    animationUrl: text('animation_url'),
    isFeatured: boolean('is_featured').notNull().default(false),
    sentCount: money('sent_count').notNull().default(sql`0`),
    status: text('status').notNull().default('active'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index('gifts_category_idx').on(t.categoryId), index('gifts_status_idx').on(t.status)],
);

export const giftTransactions = pgTable(
  'gift_transactions',
  {
    id: id(),
    senderUserId: ref('sender_user_id').notNull(),
    receiverUserId: ref('receiver_user_id').notNull(),
    giftId: uuid('gift_id')
      .notNull()
      .references(() => gifts.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull().default(1),
    coinsTotal: money('coins_total').notNull(),
    context: text('context').notNull(),
    contextId: ref('context_id'),
    status: text('status').notNull().default('completed'),
    flaggedReason: text('flagged_reason'),
    transactionId: ref('transaction_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('gift_transactions_sender_idx').on(t.senderUserId),
    index('gift_transactions_receiver_idx').on(t.receiverUserId),
    index('gift_transactions_status_idx').on(t.status),
    index('gift_transactions_created_idx').on(t.createdAt),
  ],
);

export const livestreams = pgTable(
  'livestreams',
  {
    id: id(),
    hostUserId: ref('host_user_id').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    status: text('status').notNull().default('scheduled'),
    scheduledAt: ts('scheduled_at'),
    startedAt: ts('started_at'),
    endedAt: ts('ended_at'),
    viewerCount: integer('viewer_count').notNull().default(0),
    peakViewers: integer('peak_viewers').notNull().default(0),
    giftCoins: money('gift_coins').notNull().default(sql`0`),
    streamKey: text('stream_key'),
    playbackUrl: text('playback_url'),
    featured: boolean('featured').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    index('livestreams_status_idx').on(t.status),
    index('livestreams_host_idx').on(t.hostUserId),
    index('livestreams_started_idx').on(t.startedAt),
  ],
);

export const livestreamReports = pgTable(
  'livestream_reports',
  {
    id: id(),
    livestreamId: uuid('livestream_id')
      .notNull()
      .references(() => livestreams.id, { onDelete: 'cascade' }),
    reporterUserId: ref('reporter_user_id'),
    reason: text('reason').notNull(),
    details: text('details'),
    status: text('status').notNull().default('open'),
    resolvedBy: ref('resolved_by'),
    resolvedAt: ts('resolved_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('livestream_reports_status_idx').on(t.status), index('livestream_reports_stream_idx').on(t.livestreamId)],
);

export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    userAId: ref('user_a_id').notNull(),
    userBId: ref('user_b_id').notNull(),
    lastMessageAt: ts('last_message_at'),
    messageCount: integer('message_count').notNull().default(0),
    status: text('status').notNull().default('active'),
    flaggedCount: integer('flagged_count').notNull().default(0),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('conversations_user_a_idx').on(t.userAId), index('conversations_user_b_idx').on(t.userBId)],
);

export const groups = pgTable(
  'groups',
  {
    id: id(),
    name: text('name').notNull(),
    description: text('description'),
    ownerUserId: ref('owner_user_id').notNull(),
    memberCount: integer('member_count').notNull().default(0),
    status: text('status').notNull().default('active'),
    ...timestamps(),
  },
  (t) => [index('groups_status_idx').on(t.status)],
);

export const comments = pgTable(
  'comments',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    targetType: text('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    body: text('body').notNull(),
    status: text('status').notNull().default('visible'),
    reportCount: integer('report_count').notNull().default(0),
    removedBy: ref('removed_by'),
    removedAt: ts('removed_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('comments_target_idx').on(t.targetType, t.targetId), index('comments_status_idx').on(t.status)],
);

export const socialReports = pgTable(
  'social_reports',
  {
    id: id(),
    reporterUserId: ref('reporter_user_id').notNull(),
    targetType: text('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    reason: text('reason').notNull(),
    details: text('details'),
    status: text('status').notNull().default('open'),
    actionTaken: text('action_taken'),
    resolvedBy: ref('resolved_by'),
    resolvedAt: ts('resolved_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('social_reports_status_idx').on(t.status, t.createdAt), index('social_reports_target_idx').on(t.targetType, t.targetId)],
);

export const blocks = pgTable(
  'blocks',
  {
    id: id(),
    blockerUserId: ref('blocker_user_id').notNull(),
    blockedUserId: ref('blocked_user_id').notNull(),
    reason: text('reason'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('blocks_pair_uq').on(t.blockerUserId, t.blockedUserId)],
);

export const contests = pgTable(
  'contests',
  {
    id: id(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    season: text('season'),
    description: text('description'),
    prizePoolMinor: money('prize_pool_minor').notNull().default(sql`0`),
    prizeDescription: text('prize_description'),
    currency: text('currency').notNull().default('NGN'),
    status: text('status').notNull().default('draft'),
    registrationCount: integer('registration_count').notNull().default(0),
    stages: jsonb('stages').$type<unknown[]>(),
    rules: text('rules'),
    startsAt: ts('starts_at'),
    endsAt: ts('ends_at'),
    createdBy: ref('created_by'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
  },
  (t) => [uniqueIndex('contests_slug_uq').on(t.slug), index('contests_status_idx').on(t.status)],
);

export const contestRegistrations = pgTable(
  'contest_registrations',
  {
    id: id(),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    userId: ref('user_id').notNull(),
    stage: integer('stage').notNull().default(1),
    status: text('status').notNull().default('submitted'),
    displayName: text('display_name'),
    musicalProfile: json('musical_profile'),
    entryReference: text('entry_reference'),
    reviewedBy: ref('reviewed_by'),
    reviewedAt: ts('reviewed_at'),
    rejectionReason: text('rejection_reason'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('contest_registrations_contest_user_uq').on(t.contestId, t.userId),
    index('contest_registrations_contest_status_idx').on(t.contestId, t.status),
  ],
);

export const contestRounds = pgTable(
  'contest_rounds',
  {
    id: id(),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    stageNumber: integer('stage_number').notNull(),
    name: text('name').notNull(),
    bracketSize: integer('bracket_size'),
    judgeWeight: integer('judge_weight').notNull().default(100),
    publicWeight: integer('public_weight').notNull().default(0),
    voteCostCoins: money('vote_cost_coins').notNull().default(sql`0`),
    status: text('status').notNull().default('upcoming'),
    startsAt: ts('starts_at'),
    endsAt: ts('ends_at'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('contest_rounds_stage_uq').on(t.contestId, t.stageNumber), index('contest_rounds_status_idx').on(t.status)],
);

export const contestSubmissions = pgTable(
  'contest_submissions',
  {
    id: id(),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    registrationId: uuid('registration_id')
      .notNull()
      .references(() => contestRegistrations.id, { onDelete: 'cascade' }),
    roundId: uuid('round_id').references(() => contestRounds.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    mediaUrl: text('media_url'),
    status: text('status').notNull().default('submitted'),
    score: numeric('score', { precision: 8, scale: 2 }),
    qualified: boolean('qualified'),
    ...timestamps(),
  },
  (t) => [index('contest_submissions_contest_idx').on(t.contestId), index('contest_submissions_registration_idx').on(t.registrationId)],
);

export const contestVotes = pgTable(
  'contest_votes',
  {
    id: id(),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    roundId: uuid('round_id')
      .notNull()
      .references(() => contestRounds.id, { onDelete: 'cascade' }),
    registrationId: uuid('registration_id')
      .notNull()
      .references(() => contestRegistrations.id, { onDelete: 'cascade' }),
    voterUserId: ref('voter_user_id').notNull(),
    voteCostCoins: money('vote_cost_coins').notNull().default(sql`0`),
    weight: integer('weight').notNull().default(1),
    isVerified: boolean('is_verified').notNull().default(true),
    ip: text('ip'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('contest_votes_unique').on(t.roundId, t.registrationId, t.voterUserId),
    index('contest_votes_contest_idx').on(t.contestId),
  ],
);

export const contestPrizes = pgTable(
  'contest_prizes',
  {
    id: id(),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    rank: integer('rank').notNull(),
    title: text('title').notNull(),
    prizeType: text('prize_type').notNull().default('cash'),
    amountMinor: money('amount_minor'),
    description: text('description'),
    status: text('status').notNull().default('planned'),
    awardedToRegistrationId: uuid('awarded_to_registration_id').references(() => contestRegistrations.id, {
      onDelete: 'set null',
    }),
    payoutId: ref('payout_id'),
    ...timestamps(),
  },
  (t) => [index('contest_prizes_contest_idx').on(t.contestId)],
);

export const judges = pgTable(
  'judges',
  {
    id: id(),
    userId: ref('user_id'),
    email: text('email'),
    fullName: text('full_name').notNull(),
    expertise: text('expertise'),
    status: text('status').notNull().default('invited'),
    completedAssignments: integer('completed_assignments').notNull().default(0),
    compensationMinor: money('compensation_minor').notNull().default(sql`0`),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [uniqueIndex('judges_email_uq').on(t.email), index('judges_status_idx').on(t.status)],
);

export const judgeAssignments = pgTable(
  'judge_assignments',
  {
    id: id(),
    judgeId: uuid('judge_id')
      .notNull()
      .references(() => judges.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    roundId: uuid('round_id').references(() => contestRounds.id, { onDelete: 'set null' }),
    category: text('category'),
    status: text('status').notNull().default('assigned'),
    dueAt: ts('due_at'),
    completedAt: ts('completed_at'),
    ...timestamps(),
  },
  (t) => [index('judge_assignments_judge_idx').on(t.judgeId), index('judge_assignments_contest_idx').on(t.contestId)],
);

export const contestScores = pgTable(
  'contest_scores',
  {
    id: id(),
    judgeId: uuid('judge_id')
      .notNull()
      .references(() => judges.id, { onDelete: 'cascade' }),
    assignmentId: uuid('assignment_id').references(() => judgeAssignments.id, { onDelete: 'set null' }),
    contestId: uuid('contest_id')
      .notNull()
      .references(() => contests.id, { onDelete: 'cascade' }),
    registrationId: uuid('registration_id')
      .notNull()
      .references(() => contestRegistrations.id, { onDelete: 'cascade' }),
    roundId: uuid('round_id').references(() => contestRounds.id, { onDelete: 'set null' }),
    submissionId: uuid('submission_id').references(() => contestSubmissions.id, { onDelete: 'set null' }),
    scorecard: json('scorecard'),
    totalScore: numeric('total_score', { precision: 8, scale: 2 }),
    status: text('status').notNull().default('draft'),
    feedback: text('feedback'),
    isOverdue: boolean('is_overdue').notNull().default(false),
    submittedAt: ts('submitted_at'),
    lockedAt: ts('locked_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('contest_scores_unique').on(t.judgeId, t.contestId, t.registrationId),
    index('contest_scores_contest_idx').on(t.contestId),
  ],
);

export const judgeConflicts = pgTable(
  'judge_conflicts',
  {
    id: id(),
    judgeId: uuid('judge_id')
      .notNull()
      .references(() => judges.id, { onDelete: 'cascade' }),
    contestId: uuid('contest_id').references(() => contests.id, { onDelete: 'cascade' }),
    registrationId: uuid('registration_id').references(() => contestRegistrations.id, { onDelete: 'set null' }),
    submissionId: uuid('submission_id').references(() => contestSubmissions.id, { onDelete: 'set null' }),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('open'),
    resolvedBy: ref('resolved_by'),
    resolvedAt: ts('resolved_at'),
    ...timestamps(),
  },
  (t) => [index('judge_conflicts_judge_idx').on(t.judgeId), index('judge_conflicts_status_idx').on(t.status)],
);
