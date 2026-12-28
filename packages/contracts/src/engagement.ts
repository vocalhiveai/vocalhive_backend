import { z } from 'zod';

/** Engagement contracts (build.md Phase 12 / sections 6.4, 6.5, 6.6, 7.5 and 9.3). */

export const GIFT_STATUSES = ['active', 'disabled', 'archived'] as const;
export const GIFT_TRANSACTION_STATUSES = ['completed', 'flagged', 'refunded', 'failed'] as const;
export const LIVESTREAM_STATUSES = ['scheduled', 'live', 'ended', 'cancelled'] as const;
export const LIVESTREAM_VIEWS = ['live', 'scheduled', 'history', 'reports'] as const;
export const LIVESTREAM_REPORT_STATUSES = ['open', 'resolved', 'dismissed'] as const;
export const CONVERSATION_STATUSES = ['active', 'restricted', 'closed'] as const;
export const GROUP_STATUSES = ['active', 'suspended', 'archived'] as const;
export const COMMENT_STATUSES = ['visible', 'flagged', 'hidden', 'removed'] as const;
export const SOCIAL_REPORT_STATUSES = ['open', 'under_review', 'resolved', 'dismissed'] as const;
export const CONTEST_STATUSES = ['draft', 'open', 'voting', 'judging', 'published', 'completed', 'cancelled'] as const;
export const REGISTRATION_STATUSES = ['submitted', 'under_review', 'approved', 'rejected', 'qualified', 'disqualified'] as const;
export const ROUND_STATUSES = ['upcoming', 'open', 'voting', 'judging', 'closed', 'published'] as const;
export const SUBMISSION_STATUSES = ['submitted', 'in_review', 'scored', 'qualified', 'disqualified'] as const;
export const PRIZE_TYPES = ['cash', 'recording_deal', 'other'] as const;
export const PRIZE_STATUSES = ['planned', 'awarded', 'paid', 'cancelled'] as const;
export const JUDGE_STATUSES = ['invited', 'active', 'suspended', 'removed'] as const;
export const JUDGE_ASSIGNMENT_STATUSES = ['assigned', 'in_progress', 'completed', 'removed'] as const;
export const JUDGE_SCORE_STATUSES = ['draft', 'submitted', 'locked'] as const;
export const JUDGE_CONFLICT_STATUSES = ['open', 'resolved', 'dismissed'] as const;

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const searchSchema = z.string().trim().max(120).optional();
const uuidSchema = z.string().uuid();
const reasonSchema = z.string().trim().min(2).max(400);
export const engagementReasonSchema = z.object({ reason: reasonSchema }).strict();
const localMediaSchema = z
  .string()
  .trim()
  .max(500)
  .regex(/^(\/|https?:\/\/)/, 'Use a local media path or an https URL')
  .optional();
const wholeNumber = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^(0|[1-9]\d{0,15})$/, 'Enter a non-negative whole number'));
const positiveWhole = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^[1-9]\d{0,15}$/, 'Enter a positive whole number'));
const scoreNumber = z.coerce.number().min(0).max(100);
const slugSchema = z.string().trim().min(2).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes');

// Gifts

export const giftsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    categoryId: uuidSchema.optional(),
    status: z.enum(GIFT_STATUSES).optional(),
    featured: z.coerce.boolean().optional(),
  })
  .strict();
export const giftParamsSchema = z.object({ id: uuidSchema }).strict();
export const giftCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    categoryId: uuidSchema,
    description: z.string().trim().max(500).optional(),
    coinCost: positiveWhole,
    imageUrl: localMediaSchema,
    animationUrl: localMediaSchema,
    isFeatured: z.boolean().default(false),
    status: z.enum(GIFT_STATUSES).default('active'),
    sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
    reason: reasonSchema,
  })
  .strict();
export const giftUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    categoryId: uuidSchema.optional(),
    description: z.string().trim().max(500).optional(),
    coinCost: positiveWhole.optional(),
    imageUrl: localMediaSchema,
    animationUrl: localMediaSchema,
    isFeatured: z.boolean().optional(),
    status: z.enum(GIFT_STATUSES).optional(),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.categoryId !== undefined ||
      value.description !== undefined ||
      value.coinCost !== undefined ||
      value.imageUrl !== undefined ||
      value.animationUrl !== undefined ||
      value.isFeatured !== undefined ||
      value.status !== undefined ||
      value.sortOrder !== undefined,
    { message: 'Provide at least one change' },
  );
export const giftCategoryParamsSchema = z.object({ id: uuidSchema }).strict();
export const giftCategoryUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
    isActive: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.name !== undefined || value.sortOrder !== undefined || value.isActive !== undefined, {
    message: 'Provide at least one change',
  });
export const giftTransactionsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(GIFT_TRANSACTION_STATUSES).optional(),
    context: z.string().trim().max(40).optional(),
  })
  .strict();
export const giftTransactionParamsSchema = z.object({ id: uuidSchema }).strict();

// Livestreams

export const livestreamsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    view: z.enum(LIVESTREAM_VIEWS).default('live'),
    status: z.enum(LIVESTREAM_STATUSES).optional(),
  })
  .strict();
export const livestreamParamsSchema = z.object({ id: uuidSchema }).strict();
export const livestreamReportsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(LIVESTREAM_REPORT_STATUSES).optional(),
  })
  .strict();
export const livestreamReportParamsSchema = z.object({ id: uuidSchema }).strict();
export const livestreamReportActionSchema = z
  .object({ action: z.enum(['resolve', 'dismiss']), reason: reasonSchema })
  .strict();

// Messaging and social

export const conversationsQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, search: searchSchema, status: z.enum(CONVERSATION_STATUSES).optional() })
  .strict();
export const conversationParamsSchema = z.object({ id: uuidSchema }).strict();
export const conversationActionSchema = z
  .object({ action: z.enum(['restrict', 'close', 'reopen']), reason: reasonSchema })
  .strict();
export const groupsQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, search: searchSchema, status: z.enum(GROUP_STATUSES).optional() })
  .strict();
export const groupParamsSchema = z.object({ id: uuidSchema }).strict();
export const groupUpdateSchema = z.object({ status: z.enum(GROUP_STATUSES), reason: reasonSchema }).strict();
export const commentsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(COMMENT_STATUSES).optional(),
    targetType: z.string().trim().max(40).optional(),
  })
  .strict();
export const commentParamsSchema = z.object({ id: uuidSchema }).strict();
export const commentModerateSchema = z
  .object({ action: z.enum(['flag', 'hide', 'remove', 'restore', 'dismiss']), reason: reasonSchema })
  .strict();
export const socialReportsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(SOCIAL_REPORT_STATUSES).optional(),
    targetType: z.string().trim().max(40).optional(),
  })
  .strict();
export const socialReportParamsSchema = z.object({ id: uuidSchema }).strict();
export const socialReportActionSchema = z
  .object({ action: z.enum(['warn', 'hide', 'remove', 'suspend', 'dismiss']), reason: reasonSchema })
  .strict();
export const blocksQuerySchema = z.object({ page: pageSchema, pageSize: pageSizeSchema, search: searchSchema }).strict();
export const blockParamsSchema = z.object({ id: uuidSchema }).strict();
export const blockRemoveSchema = z.object({ reason: reasonSchema }).strict();

// VR contests

const contestStageSchema = z
  .object({
    stageNumber: z.coerce.number().int().min(1).max(8).optional(),
    name: z.string().trim().min(2).max(100),
    bracketSize: z.coerce.number().int().min(1).max(100000).optional(),
    judgeWeight: z.coerce.number().int().min(0).max(100),
    publicWeight: z.coerce.number().int().min(0).max(100),
    voteCostCoins: wholeNumber.default('0'),
    startsAt: z.coerce.date().optional(),
    endsAt: z.coerce.date().optional(),
  })
  .strict()
  .refine((stage) => stage.judgeWeight + stage.publicWeight === 100, {
    message: 'Judge and public weights must add up to 100',
  });
const contestPrizeSchema = z
  .object({
    rank: z.coerce.number().int().min(1).max(100),
    title: z.string().trim().min(2).max(120),
    prizeType: z.enum(PRIZE_TYPES).default('cash'),
    amountMinor: wholeNumber.optional(),
    description: z.string().trim().max(500).optional(),
  })
  .strict();

export const contestsQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, search: searchSchema, status: z.enum(CONTEST_STATUSES).optional() })
  .strict();
export const contestParamsSchema = z.object({ id: uuidSchema }).strict();
export const contestCreateSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    slug: slugSchema.optional(),
    season: z.string().trim().max(60).optional(),
    description: z.string().trim().max(2000).optional(),
    prizePoolMinor: wholeNumber.default('0'),
    prizeDescription: z.string().trim().max(500).optional(),
    currency: z.string().trim().min(3).max(3).default('NGN'),
    status: z.enum(['draft', 'open']).default('draft'),
    rules: z.string().trim().max(4000).optional(),
    categories: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    entryRules: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
    startsAt: z.coerce.date().optional(),
    endsAt: z.coerce.date().optional(),
    stages: z.array(contestStageSchema).min(1).max(8),
    prizes: z.array(contestPrizeSchema).max(20).default([]),
    judgeIds: z.array(uuidSchema).max(50).default([]),
    reason: reasonSchema,
  })
  .strict();
export const contestUpdateSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    season: z.string().trim().max(60).optional(),
    description: z.string().trim().max(2000).optional(),
    prizePoolMinor: wholeNumber.optional(),
    prizeDescription: z.string().trim().max(500).optional(),
    currency: z.string().trim().min(3).max(3).optional(),
    status: z.enum(CONTEST_STATUSES).optional(),
    rules: z.string().trim().max(4000).optional(),
    categories: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    entryRules: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
    startsAt: z.coerce.date().optional(),
    endsAt: z.coerce.date().optional(),
    stages: z.array(contestStageSchema).min(1).max(8).optional(),
    prizes: z.array(contestPrizeSchema).max(20).optional(),
    judgeIds: z.array(uuidSchema).max(50).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.season !== undefined ||
      value.description !== undefined ||
      value.prizePoolMinor !== undefined ||
      value.prizeDescription !== undefined ||
      value.currency !== undefined ||
      value.status !== undefined ||
      value.rules !== undefined ||
      value.categories !== undefined ||
      value.entryRules !== undefined ||
      value.startsAt !== undefined ||
      value.endsAt !== undefined ||
      value.stages !== undefined ||
      value.prizes !== undefined ||
      value.judgeIds !== undefined,
    { message: 'Provide at least one change' },
  );
export const contestActionSchema = z
  .object({ action: z.enum(['open', 'close_registration', 'cancel']), reason: reasonSchema })
  .strict();

export const contestRegistrationsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    contestId: uuidSchema.optional(),
    stage: z.coerce.number().int().min(1).max(8).optional(),
    status: z.enum(REGISTRATION_STATUSES).optional(),
  })
  .strict();
export const contestRegistrationParamsSchema = z.object({ id: uuidSchema }).strict();
export const contestRegistrationActionSchema = z
  .object({ action: z.enum(['approve', 'reject', 'qualify', 'disqualify']), reason: reasonSchema })
  .strict();

export const contestRoundsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    contestId: uuidSchema.optional(),
    status: z.enum(ROUND_STATUSES).optional(),
  })
  .strict();
export const contestRoundParamsSchema = z.object({ id: uuidSchema }).strict();
export const contestRoundUpdateSchema = z
  .object({
    status: z.enum(ROUND_STATUSES).optional(),
    judgeWeight: z.coerce.number().int().min(0).max(100).optional(),
    publicWeight: z.coerce.number().int().min(0).max(100).optional(),
    voteCostCoins: wholeNumber.optional(),
    startsAt: z.coerce.date().optional(),
    endsAt: z.coerce.date().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.status !== undefined ||
      value.judgeWeight !== undefined ||
      value.publicWeight !== undefined ||
      value.voteCostCoins !== undefined ||
      value.startsAt !== undefined ||
      value.endsAt !== undefined,
    { message: 'Provide at least one change' },
  );

export const contestSubmissionsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    contestId: uuidSchema.optional(),
    roundId: uuidSchema.optional(),
    status: z.enum(SUBMISSION_STATUSES).optional(),
  })
  .strict();
export const contestSubmissionParamsSchema = z.object({ id: uuidSchema }).strict();
export const contestSubmissionActionSchema = z
  .object({
    action: z.enum(['play', 'score', 'qualify', 'disqualify']),
    score: scoreNumber.optional(),
    reason: reasonSchema,
  })
  .strict();

export const contestVotesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    contestId: uuidSchema.optional(),
    roundId: uuidSchema.optional(),
    verified: z.coerce.boolean().optional(),
  })
  .strict();
export const contestVoteEligibilitySchema = z
  .object({
    roundId: uuidSchema,
    registrationId: uuidSchema,
    voterUserId: uuidSchema,
    reason: reasonSchema,
  })
  .strict();

export const contestLeaderboardQuerySchema = z
  .object({ contestId: uuidSchema.optional(), stage: z.coerce.number().int().min(1).max(8).optional() })
  .strict();
export const contestLeaderboardPublishSchema = z.object({ reason: reasonSchema }).strict();

export const contestPrizesQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, contestId: uuidSchema.optional(), status: z.enum(PRIZE_STATUSES).optional() })
  .strict();
export const contestPrizeParamsSchema = z.object({ id: uuidSchema }).strict();
export const contestPrizePayoutSchema = z
  .object({ registrationId: uuidSchema.optional(), reason: reasonSchema })
  .strict();
export const contestReportsQuerySchema = z.object({ contestId: uuidSchema.optional() }).strict();

// Judges

export const judgesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(JUDGE_STATUSES).optional(),
  })
  .strict();
export const judgeCreateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    expertise: z.string().trim().max(200).optional(),
    compensationMinor: wholeNumber.default('0'),
    reason: reasonSchema,
  })
  .strict();
export const judgeParamsSchema = z.object({ id: uuidSchema }).strict();
export const judgeUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    email: z.string().trim().email().max(160).optional(),
    expertise: z.string().trim().max(200).optional(),
    status: z.enum(JUDGE_STATUSES).optional(),
    compensationMinor: wholeNumber.optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.fullName !== undefined ||
      value.email !== undefined ||
      value.expertise !== undefined ||
      value.status !== undefined ||
      value.compensationMinor !== undefined,
    { message: 'Provide at least one change' },
  );

export const judgeAssignmentsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    judgeId: uuidSchema.optional(),
    contestId: uuidSchema.optional(),
    roundId: uuidSchema.optional(),
    status: z.enum(JUDGE_ASSIGNMENT_STATUSES).optional(),
  })
  .strict();
export const judgeAssignmentCreateSchema = z
  .object({
    judgeId: uuidSchema,
    contestId: uuidSchema,
    roundId: uuidSchema.optional(),
    category: z.string().trim().max(80).optional(),
    dueAt: z.coerce.date().optional(),
    reason: reasonSchema,
  })
  .strict();
export const judgeAssignmentParamsSchema = z.object({ id: uuidSchema }).strict();

export const judgeScoresQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    contestId: uuidSchema.optional(),
    judgeId: uuidSchema.optional(),
    roundId: uuidSchema.optional(),
    status: z.enum(JUDGE_SCORE_STATUSES).optional(),
  })
  .strict();
export const judgeScoreParamsSchema = z.object({ id: uuidSchema }).strict();
export const judgeScoreAuditSchema = z
  .object({ action: z.enum(['lock', 'unlock']), reason: reasonSchema })
  .strict();

export const judgeConflictsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    judgeId: uuidSchema.optional(),
    contestId: uuidSchema.optional(),
    status: z.enum(JUDGE_CONFLICT_STATUSES).optional(),
  })
  .strict();
export const judgeConflictCreateSchema = z
  .object({
    judgeId: uuidSchema,
    contestId: uuidSchema.optional(),
    registrationId: uuidSchema.optional(),
    submissionId: uuidSchema.optional(),
    reason: z.string().trim().min(2).max(500),
  })
  .strict();
export const judgeConflictParamsSchema = z.object({ id: uuidSchema }).strict();
export const judgeConflictResolveSchema = z
  .object({ action: z.enum(['resolve', 'dismiss']), reason: reasonSchema })
  .strict();

export type GiftsQuery = z.infer<typeof giftsQuerySchema>;
export type GiftCreate = z.infer<typeof giftCreateSchema>;
export type GiftUpdate = z.infer<typeof giftUpdateSchema>;
export type GiftCategoryUpdate = z.infer<typeof giftCategoryUpdateSchema>;
export type GiftTransactionsQuery = z.infer<typeof giftTransactionsQuerySchema>;
export type LivestreamsQuery = z.infer<typeof livestreamsQuerySchema>;
export type LivestreamReportsQuery = z.infer<typeof livestreamReportsQuerySchema>;
export type ConversationsQuery = z.infer<typeof conversationsQuerySchema>;
export type GroupsQuery = z.infer<typeof groupsQuerySchema>;
export type CommentsQuery = z.infer<typeof commentsQuerySchema>;
export type SocialReportsQuery = z.infer<typeof socialReportsQuerySchema>;
export type BlocksQuery = z.infer<typeof blocksQuerySchema>;
export type ContestsQuery = z.infer<typeof contestsQuerySchema>;
export type ContestCreate = z.infer<typeof contestCreateSchema>;
export type ContestUpdate = z.infer<typeof contestUpdateSchema>;
export type ContestRegistrationsQuery = z.infer<typeof contestRegistrationsQuerySchema>;
export type ContestRoundsQuery = z.infer<typeof contestRoundsQuerySchema>;
export type ContestRoundUpdate = z.infer<typeof contestRoundUpdateSchema>;
export type ContestSubmissionsQuery = z.infer<typeof contestSubmissionsQuerySchema>;
export type ContestVotesQuery = z.infer<typeof contestVotesQuerySchema>;
export type ContestVoteEligibility = z.infer<typeof contestVoteEligibilitySchema>;
export type ContestLeaderboardQuery = z.infer<typeof contestLeaderboardQuerySchema>;
export type ContestPrizesQuery = z.infer<typeof contestPrizesQuerySchema>;
export type JudgesQuery = z.infer<typeof judgesQuerySchema>;
export type JudgeCreate = z.infer<typeof judgeCreateSchema>;
export type JudgeUpdate = z.infer<typeof judgeUpdateSchema>;
export type JudgeAssignmentsQuery = z.infer<typeof judgeAssignmentsQuerySchema>;
export type JudgeAssignmentCreate = z.infer<typeof judgeAssignmentCreateSchema>;
export type JudgeScoresQuery = z.infer<typeof judgeScoresQuerySchema>;
export type JudgeConflictsQuery = z.infer<typeof judgeConflictsQuerySchema>;
export type JudgeConflictCreate = z.infer<typeof judgeConflictCreateSchema>;
