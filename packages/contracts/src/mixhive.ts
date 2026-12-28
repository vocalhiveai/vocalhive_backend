import { z } from 'zod';

/** Mixhive contracts (build.md Phase 11 / sections 6.4, 7.4 and 9.3). */

export const MIXHIVE_APPLICATION_STATUSES = ['draft', 'submitted', 'under_review', 'approved', 'rejected', 'more_info_required'] as const;
export const MIXHIVE_DJ_STATUSES = ['active', 'suspended', 'inactive'] as const;
export const MIXHIVE_VERIFICATION_STATUSES = ['pending', 'verified', 'rejected'] as const;
export const MIXHIVE_BOOKING_STATUSES = [
  'draft',
  'requested',
  'quoted',
  'negotiating',
  'agreed',
  'awaiting_payment',
  'paid',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'declined',
  'expired',
  'disputed',
] as const;
export const MIXHIVE_BOOKING_VIEWS = ['all', 'requests', 'quotes', 'active', 'completed', 'cancelled', 'disputes'] as const;
export const MIXHIVE_SHOW_VIEWS = ['live', 'scheduled', 'history', 'reports'] as const;
export const MIXHIVE_SHOW_STATUSES = ['scheduled', 'live', 'ended', 'cancelled'] as const;
export const MIXHIVE_SONG_REQUEST_STATUSES = ['pending', 'queued', 'played', 'declined'] as const;
export const MIXHIVE_STAGE_SESSION_TYPES = ['live', 'rehearsal'] as const;
export const MIXHIVE_STAGE_SESSION_STATUSES = ['scheduled', 'live', 'ended', 'cancelled'] as const;
export const MIXHIVE_RECEIVER_STATUSES = ['active', 'inactive', 'offline'] as const;
export const MIXHIVE_PHYSICAL_EVENT_STATUSES = ['planned', 'in_progress', 'completed', 'cancelled'] as const;
export const MIXHIVE_BATTLE_STATUSES = ['draft', 'scheduled', 'live', 'voting_closed', 'completed', 'cancelled'] as const;
export const MIXHIVE_COLLABORATION_STATUSES = ['draft', 'scheduled', 'live', 'ended', 'cancelled'] as const;
export const MIXHIVE_COURSE_STATUSES = ['draft', 'published', 'archived'] as const;
export const MIXHIVE_COURSE_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export const MIXHIVE_PRODUCT_STATUSES = ['pending', 'active', 'paused', 'rejected'] as const;
export const MIXHIVE_ORDER_STATUSES = ['pending', 'confirmed', 'tracking', 'delivered', 'disputed', 'refunded', 'cancelled'] as const;
export const MIXHIVE_SELLER_STATUSES = ['pending', 'approved', 'suspended'] as const;
export const MIXHIVE_BUSINESS_STATUSES = ['active', 'suspended', 'pending'] as const;
export const MIXHIVE_CORPORATE_EVENT_STATUSES = ['draft', 'confirmed', 'completed', 'cancelled'] as const;
export const MIXHIVE_INVOICE_STATUSES = ['draft', 'issued', 'paid', 'void', 'overdue'] as const;
export const MIXHIVE_RESCUE_STATUSES = ['submitted', 'matching', 'assigned', 'resolved', 'cancelled'] as const;
export const MIXHIVE_REVIEW_STATUSES = ['published', 'hidden', 'removed'] as const;
export const MIXHIVE_JOB_STATUSES = ['queued', 'processing', 'completed', 'failed', 'cancelled'] as const;

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const searchSchema = z.string().trim().max(120).optional();
const uuidSchema = z.string().uuid();
const reasonSchema = z.string().trim().min(2).max(400);

const nonNegativeWhole = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^(0|[1-9]\d{0,15})$/, 'Enter a non-negative whole number'));

const positiveWhole = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^[1-9]\d{0,15}$/, 'Enter a positive whole number'));

const percentString = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage from 0 to 100'))
  .refine((value) => Number(value) <= 100, 'Enter a percentage from 0 to 100');

const dateString = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const timeString = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const slugSchema = z.string().trim().min(2).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes');

export const mixhiveJobsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_JOB_STATUSES).optional(),
    type: z.string().trim().max(50).optional(),
  })
  .strict();
export const mixhiveJobParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveJobActionSchema = z
  .object({ action: z.enum(['retry', 'cancel']), reason: reasonSchema })
  .strict();

export const mixhivePresetCreateSchema = z
  .object({
    key: z.string().trim().min(2).max(80).regex(/^[a-z0-9][a-z0-9_-]*$/, 'Use lowercase letters, numbers, dash or underscore'),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional(),
    params: z.record(z.string(), z.unknown()).optional(),
    isActive: z.boolean().default(true),
    sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
    reason: reasonSchema,
  })
  .strict();
export const mixhivePresetParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhivePresetUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    params: z.record(z.string(), z.unknown()).optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.description !== undefined ||
      value.params !== undefined ||
      value.isActive !== undefined ||
      value.sortOrder !== undefined,
    { message: 'Provide at least one change' },
  );

export const mixhiveApplicationsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_APPLICATION_STATUSES).optional(),
  })
  .strict();
export const mixhiveApplicationParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveApplicationActionSchema = z.object({ reason: reasonSchema }).strict();

export const mixhiveDjsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_DJ_STATUSES).optional(),
    verificationStatus: z.enum(MIXHIVE_VERIFICATION_STATUSES).optional(),
  })
  .strict();
export const mixhiveDjParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveDjUpdateSchema = z
  .object({
    status: z.enum(MIXHIVE_DJ_STATUSES).optional(),
    verificationStatus: z.enum(MIXHIVE_VERIFICATION_STATUSES).optional(),
    bio: z.string().trim().max(1000).optional(),
    city: z.string().trim().max(80).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.status !== undefined ||
      value.verificationStatus !== undefined ||
      value.bio !== undefined ||
      value.city !== undefined,
    { message: 'Provide at least one change' },
  );

export const mixhiveAvailabilityQuerySchema = z.object({ djId: uuidSchema.optional() }).strict();
export const mixhiveAvailabilityRuleCreateSchema = z
  .object({
    djId: uuidSchema,
    dayOfWeek: z.coerce.number().int().min(0).max(6),
    startTime: timeString,
    endTime: timeString,
    isActive: z.boolean().default(true),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.startTime < value.endTime, {
    message: 'End time must be after start time',
    path: ['endTime'],
  });
export const mixhiveAvailabilityRuleParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveAvailabilityRuleUpdateSchema = z
  .object({ isActive: z.boolean(), reason: reasonSchema })
  .strict();

export const mixhiveReviewsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_REVIEW_STATUSES).optional(),
  })
  .strict();
export const mixhiveReviewParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveReviewModerateSchema = z
  .object({ action: z.enum(['publish', 'hide', 'remove']), reason: reasonSchema })
  .strict();

export const mixhiveBookingsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_BOOKING_STATUSES).optional(),
    view: z.enum(MIXHIVE_BOOKING_VIEWS).default('all'),
  })
  .strict();
export const mixhiveBookingParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveBookingActionSchema = z.object({ reason: reasonSchema }).strict();
export const mixhiveBookingResolveSchema = z
  .object({ outcome: z.enum(['completed', 'cancelled']), reason: reasonSchema })
  .strict();
export const mixhivePricingParamsSchema = z.object({ key: z.string().trim().min(2).max(80) }).strict();
export const mixhivePricingUpdateSchema = z
  .object({
    ratePercent: percentString.optional(),
    amountMinor: nonNegativeWhole.optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.ratePercent !== undefined || value.amountMinor !== undefined, {
    message: 'Set a rate or amount',
  });

export const mixhiveShowsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    view: z.enum(MIXHIVE_SHOW_VIEWS).default('live'),
    status: z.enum(MIXHIVE_SHOW_STATUSES).optional(),
  })
  .strict();
export const mixhiveShowParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveShowActionSchema = z.object({ reason: reasonSchema }).strict();

export const mixhiveSongRequestsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_SONG_REQUEST_STATUSES).optional(),
  })
  .strict();
export const mixhiveSongRequestParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveSongRequestUpdateSchema = z
  .object({ status: z.enum(MIXHIVE_SONG_REQUEST_STATUSES), reason: reasonSchema })
  .strict();

export const mixhiveStageSessionsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    type: z.enum(MIXHIVE_STAGE_SESSION_TYPES).optional(),
    status: z.enum(MIXHIVE_STAGE_SESSION_STATUSES).optional(),
  })
  .strict();
export const mixhiveStageSessionParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveStageSessionActionSchema = z
  .object({ action: z.enum(['start', 'end', 'cancel']), reason: reasonSchema })
  .strict();

export const mixhiveReceiversQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_RECEIVER_STATUSES).optional(),
  })
  .strict();
export const mixhiveReceiverParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveReceiverUpdateSchema = z
  .object({ status: z.enum(MIXHIVE_RECEIVER_STATUSES), reason: reasonSchema })
  .strict();

export const mixhivePhysicalEventsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_PHYSICAL_EVENT_STATUSES).optional(),
  })
  .strict();
export const mixhivePhysicalEventParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhivePhysicalEventUpdateSchema = z
  .object({ status: z.enum(MIXHIVE_PHYSICAL_EVENT_STATUSES), reason: reasonSchema })
  .strict();

export const mixhiveBattlesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_BATTLE_STATUSES).optional(),
  })
  .strict();
export const mixhiveBattleParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveBattleActionSchema = z.object({ reason: reasonSchema }).strict();
export const mixhiveBattleCreateSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    djAId: uuidSchema,
    djBId: uuidSchema,
    scheduledAt: z.coerce.date().optional(),
    rules: z.record(z.string(), z.unknown()).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.djAId !== value.djBId, { message: 'Choose two different DJs', path: ['djBId'] });
export const mixhiveBattleUpdateSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    djAId: uuidSchema.optional(),
    djBId: uuidSchema.optional(),
    scheduledAt: z.coerce.date().optional(),
    rules: z.record(z.string(), z.unknown()).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.djAId !== undefined ||
      value.djBId !== undefined ||
      value.scheduledAt !== undefined ||
      value.rules !== undefined,
    { message: 'Provide at least one change' },
  );

export const mixhiveVotesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    battleId: uuidSchema.optional(),
  })
  .strict();

export const mixhiveCollaborationsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_COLLABORATION_STATUSES).optional(),
  })
  .strict();
export const mixhiveCollaborationParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveCollaborationCreateSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    hostUserId: uuidSchema,
    collaboratorDjId: uuidSchema.optional(),
    showId: uuidSchema.optional(),
    scheduledAt: z.coerce.date().optional(),
    status: z.enum(MIXHIVE_COLLABORATION_STATUSES).default('draft'),
    reason: reasonSchema,
  })
  .strict();
export const mixhiveCollaborationUpdateSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    collaboratorDjId: uuidSchema.optional(),
    showId: uuidSchema.optional(),
    scheduledAt: z.coerce.date().optional(),
    status: z.enum(MIXHIVE_COLLABORATION_STATUSES).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.collaboratorDjId !== undefined ||
      value.showId !== undefined ||
      value.scheduledAt !== undefined ||
      value.status !== undefined,
    { message: 'Provide at least one change' },
  );

export const mixhiveCoursesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_COURSE_STATUSES).optional(),
  })
  .strict();
export const mixhiveCourseParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveCourseCreateSchema = z
  .object({
    title: z.string().trim().min(3).max(160),
    slug: slugSchema.optional(),
    description: z.string().trim().max(1200).optional(),
    level: z.enum(MIXHIVE_COURSE_LEVELS).default('beginner'),
    priceMinor: nonNegativeWhole.default('0'),
    status: z.enum(MIXHIVE_COURSE_STATUSES).default('draft'),
    reason: reasonSchema,
  })
  .strict();
export const mixhiveCourseUpdateSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().max(1200).optional(),
    level: z.enum(MIXHIVE_COURSE_LEVELS).optional(),
    priceMinor: nonNegativeWhole.optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.description !== undefined ||
      value.level !== undefined ||
      value.priceMinor !== undefined,
    { message: 'Provide at least one change' },
  );
export const mixhiveCourseActionSchema = z.object({ reason: reasonSchema }).strict();
export const mixhiveLessonCreateSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    content: z.string().trim().max(4000).optional(),
    durationSeconds: z.coerce.number().int().min(0).max(86_400).default(0),
    isPublished: z.boolean().default(false),
    reason: reasonSchema,
  })
  .strict();

export const mixhiveAcademyQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.string().trim().max(40).optional(),
  })
  .strict();
export const mixhiveCertificateParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveCertificateVerifySchema = z.object({ code: z.string().trim().min(3).max(80) }).strict();
export const mixhiveCertificateRetakeSchema = z.object({ reason: reasonSchema }).strict();

export const mixhiveProductsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_PRODUCT_STATUSES).optional(),
    category: z.string().trim().max(60).optional(),
  })
  .strict();
export const mixhiveProductParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveProductUpdateSchema = z
  .object({ status: z.enum(MIXHIVE_PRODUCT_STATUSES), reason: reasonSchema })
  .strict();

export const mixhiveOrdersQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_ORDER_STATUSES).optional(),
    view: z.enum(['all', 'disputes']).default('all'),
  })
  .strict();
export const mixhiveOrderParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveOrderStatusUpdateSchema = z
  .object({ status: z.enum(['confirmed', 'tracking', 'delivered', 'cancelled']), reason: reasonSchema })
  .strict();
export const mixhiveOrderRefundSchema = z.object({ reason: reasonSchema }).strict();
export const mixhiveOrderResolveSchema = z
  .object({ outcome: z.enum(['completed', 'refunded']), reason: reasonSchema })
  .strict();

export const mixhiveSellersQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_SELLER_STATUSES).optional(),
  })
  .strict();
export const mixhiveSellerParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveSellerUpdateSchema = z
  .object({ status: z.enum(MIXHIVE_SELLER_STATUSES), reason: reasonSchema })
  .strict();
export const mixhivePayoutActionSchema = z.object({ reason: reasonSchema }).strict();

export const mixhiveBusinessProfilesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_BUSINESS_STATUSES).optional(),
  })
  .strict();
export const mixhiveBusinessProfileParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveBusinessProfileUpdateSchema = z
  .object({
    status: z.enum(MIXHIVE_BUSINESS_STATUSES).optional(),
    creditTermsDays: z.coerce.number().int().min(0).max(120).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.status !== undefined || value.creditTermsDays !== undefined, {
    message: 'Provide at least one change',
  });

export const mixhiveCorporateEventsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_CORPORATE_EVENT_STATUSES).optional(),
  })
  .strict();
export const mixhiveCorporateEventParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveCorporateEventCreateSchema = z
  .object({
    businessProfileId: uuidSchema,
    title: z.string().trim().min(3).max(160),
    description: z.string().trim().max(1000).optional(),
    eventDate: dateString.optional(),
    amountMinor: nonNegativeWhole.optional(),
    currency: z.string().trim().min(3).max(3).default('NGN'),
    reason: reasonSchema,
  })
  .strict();
export const mixhiveCorporateEventUpdateSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().max(1000).optional(),
    eventDate: dateString.optional(),
    status: z.enum(MIXHIVE_CORPORATE_EVENT_STATUSES).optional(),
    amountMinor: nonNegativeWhole.optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.description !== undefined ||
      value.eventDate !== undefined ||
      value.status !== undefined ||
      value.amountMinor !== undefined,
    { message: 'Provide at least one change' },
  );

export const mixhiveInvoicesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_INVOICE_STATUSES).optional(),
  })
  .strict();
export const mixhiveInvoiceParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveInvoiceCreateSchema = z
  .object({
    businessProfileId: uuidSchema,
    corporateEventId: uuidSchema.optional(),
    issuedTo: z.string().trim().min(2).max(160),
    amountMinor: positiveWhole,
    currency: z.string().trim().min(3).max(3).default('NGN'),
    dueDate: dateString.optional(),
    reason: reasonSchema,
  })
  .strict();
export const mixhiveInvoiceActionSchema = z.object({ reason: reasonSchema }).strict();

export const mixhiveRescueQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(MIXHIVE_RESCUE_STATUSES).optional(),
  })
  .strict();
export const mixhiveRescueParamsSchema = z.object({ id: uuidSchema }).strict();
export const mixhiveRescueAssignSchema = z
  .object({ djId: uuidSchema, feeMinor: nonNegativeWhole.optional(), reason: reasonSchema })
  .strict();
export const mixhiveRescueUpdateSchema = z
  .object({ status: z.enum(MIXHIVE_RESCUE_STATUSES), reason: reasonSchema })
  .strict();

export type MixhiveJobsQuery = z.infer<typeof mixhiveJobsQuerySchema>;
export type MixhivePresetCreate = z.infer<typeof mixhivePresetCreateSchema>;
export type MixhivePresetUpdate = z.infer<typeof mixhivePresetUpdateSchema>;
export type MixhiveApplicationsQuery = z.infer<typeof mixhiveApplicationsQuerySchema>;
export type MixhiveDjsQuery = z.infer<typeof mixhiveDjsQuerySchema>;
export type MixhiveDjUpdate = z.infer<typeof mixhiveDjUpdateSchema>;
export type MixhiveAvailabilityRuleCreate = z.infer<typeof mixhiveAvailabilityRuleCreateSchema>;
export type MixhiveReviewsQuery = z.infer<typeof mixhiveReviewsQuerySchema>;
export type MixhiveBookingsQuery = z.infer<typeof mixhiveBookingsQuerySchema>;
export type MixhivePricingUpdate = z.infer<typeof mixhivePricingUpdateSchema>;
export type MixhiveShowsQuery = z.infer<typeof mixhiveShowsQuerySchema>;
export type MixhiveSongRequestsQuery = z.infer<typeof mixhiveSongRequestsQuerySchema>;
export type MixhiveStageSessionsQuery = z.infer<typeof mixhiveStageSessionsQuerySchema>;
export type MixhiveReceiversQuery = z.infer<typeof mixhiveReceiversQuerySchema>;
export type MixhivePhysicalEventsQuery = z.infer<typeof mixhivePhysicalEventsQuerySchema>;
export type MixhiveBattlesQuery = z.infer<typeof mixhiveBattlesQuerySchema>;
export type MixhiveBattleCreate = z.infer<typeof mixhiveBattleCreateSchema>;
export type MixhiveBattleUpdate = z.infer<typeof mixhiveBattleUpdateSchema>;
export type MixhiveVotesQuery = z.infer<typeof mixhiveVotesQuerySchema>;
export type MixhiveCollaborationsQuery = z.infer<typeof mixhiveCollaborationsQuerySchema>;
export type MixhiveCollaborationCreate = z.infer<typeof mixhiveCollaborationCreateSchema>;
export type MixhiveCollaborationUpdate = z.infer<typeof mixhiveCollaborationUpdateSchema>;
export type MixhiveCoursesQuery = z.infer<typeof mixhiveCoursesQuerySchema>;
export type MixhiveCourseCreate = z.infer<typeof mixhiveCourseCreateSchema>;
export type MixhiveCourseUpdate = z.infer<typeof mixhiveCourseUpdateSchema>;
export type MixhiveLessonCreate = z.infer<typeof mixhiveLessonCreateSchema>;
export type MixhiveAcademyQuery = z.infer<typeof mixhiveAcademyQuerySchema>;
export type MixhiveProductsQuery = z.infer<typeof mixhiveProductsQuerySchema>;
export type MixhiveOrdersQuery = z.infer<typeof mixhiveOrdersQuerySchema>;
export type MixhiveSellersQuery = z.infer<typeof mixhiveSellersQuerySchema>;
export type MixhiveBusinessProfilesQuery = z.infer<typeof mixhiveBusinessProfilesQuerySchema>;
export type MixhiveBusinessProfileUpdate = z.infer<typeof mixhiveBusinessProfileUpdateSchema>;
export type MixhiveCorporateEventsQuery = z.infer<typeof mixhiveCorporateEventsQuerySchema>;
export type MixhiveCorporateEventCreate = z.infer<typeof mixhiveCorporateEventCreateSchema>;
export type MixhiveCorporateEventUpdate = z.infer<typeof mixhiveCorporateEventUpdateSchema>;
export type MixhiveInvoicesQuery = z.infer<typeof mixhiveInvoicesQuerySchema>;
export type MixhiveInvoiceCreate = z.infer<typeof mixhiveInvoiceCreateSchema>;
export type MixhiveRescueQuery = z.infer<typeof mixhiveRescueQuerySchema>;
export type MixhiveRescueAssign = z.infer<typeof mixhiveRescueAssignSchema>;
