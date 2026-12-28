import { z } from 'zod';

/** Operations contracts (build.md Phase 13 / sections 7.6 and 9.3). */

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const searchSchema = z.string().trim().max(120).optional();
const uuidSchema = z.string().uuid();
const reasonSchema = z.string().trim().min(2).max(400);
const wholeNumber = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^(0|[1-9]\d{0,15})$/, 'Enter a non-negative whole number'));
const positiveWhole = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^[1-9]\d{0,15}$/, 'Enter a positive whole number'));
const localLinkSchema = z
  .string()
  .trim()
  .max(500)
  .regex(/^(\/|https?:\/\/)/, 'Use a local path or an https URL')
  .optional();
const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/, 'Use lowercase letters, numbers, dashes or underscores');

export const SUBSCRIPTION_PLAN_STATUSES = ['draft', 'published', 'archived'] as const;
export const SUBSCRIPTION_STATUSES = ['trialing', 'active', 'past_due', 'cancelled', 'expired'] as const;
export const SUBSCRIPTION_INTERVALS = ['monthly', 'quarterly', 'yearly'] as const;
export const COUPON_DISCOUNT_TYPES = ['percent', 'fixed'] as const;
export const COUPON_STATUSES = ['active', 'disabled', 'expired'] as const;
export const NOTIFICATION_CHANNELS = ['in_app', 'push', 'email', 'sms'] as const;
export const CAMPAIGN_STATUSES = ['draft', 'scheduled', 'sending', 'sent', 'failed', 'cancelled'] as const;
export const AUDIENCE_SEGMENTS = ['all', 'active', 'new_users', 'creators', 'subscribers'] as const;
export const DELIVERY_STATUSES = ['pending', 'sent', 'failed'] as const;
export const TICKET_STATUSES = ['open', 'pending', 'resolved', 'closed'] as const;
export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export const DISPUTE_STATUSES = ['open', 'under_review', 'escalated', 'resolved'] as const;

const planFeatureSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    label: z.string().trim().min(1).max(100),
    included: z.boolean().default(true),
  })
  .strict();

export const subscriptionPlanCreateSchema = z
  .object({
    key: slugSchema,
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(600).optional(),
    priceMinor: wholeNumber,
    currency: z.string().trim().min(3).max(3).default('NGN'),
    interval: z.enum(SUBSCRIPTION_INTERVALS).default('monthly'),
    trialDays: z.coerce.number().int().min(0).max(365).default(0),
    features: z.array(planFeatureSchema).max(30).default([]),
    sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
    reason: reasonSchema,
  })
  .strict();
export const subscriptionPlanUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(600).optional(),
    priceMinor: wholeNumber.optional(),
    currency: z.string().trim().min(3).max(3).optional(),
    interval: z.enum(SUBSCRIPTION_INTERVALS).optional(),
    trialDays: z.coerce.number().int().min(0).max(365).optional(),
    features: z.array(planFeatureSchema).max(30).optional(),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.description !== undefined ||
      value.priceMinor !== undefined ||
      value.currency !== undefined ||
      value.interval !== undefined ||
      value.trialDays !== undefined ||
      value.features !== undefined ||
      value.sortOrder !== undefined,
    { message: 'Provide at least one change' },
  );
export const subscriptionPlanParamsSchema = z.object({ id: uuidSchema }).strict();
export const subscriptionPlanActionSchema = z
  .object({ action: z.enum(['publish', 'archive']), reason: reasonSchema })
  .strict();
export const subscriptionPlansQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, search: searchSchema, status: z.enum(SUBSCRIPTION_PLAN_STATUSES).optional() })
  .strict();
export const subscribersQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(SUBSCRIPTION_STATUSES).optional(),
    planId: uuidSchema.optional(),
  })
  .strict();
export const subscriberParamsSchema = z.object({ id: uuidSchema }).strict();
export const subscriberActionSchema = z
  .object({
    action: z.enum(['cancel', 'extend']),
    days: z.coerce.number().int().min(1).max(365).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.action !== 'extend' || value.days !== undefined, { message: 'Enter the number of days to extend' });
export const subscriberRefundSchema = z
  .object({ amountMinor: positiveWhole.optional(), reason: reasonSchema })
  .strict();
export const subscriptionAnalyticsQuerySchema = z.object({ days: z.coerce.number().int().min(7).max(365).default(90) }).strict();

export const couponsQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, search: searchSchema, status: z.enum(COUPON_STATUSES).optional() })
  .strict();
export const couponCreateSchema = z
  .object({
    code: z.string().trim().toUpperCase().min(3).max(24).regex(/^[A-Z0-9_-]+$/, 'Use letters, numbers, dashes or underscores'),
    discountType: z.enum(COUPON_DISCOUNT_TYPES).default('percent'),
    percentOff: z.coerce.number().int().min(1).max(100).optional(),
    amountMinor: wholeNumber.optional(),
    maxRedemptions: z.coerce.number().int().min(1).max(1_000_000).optional(),
    expiresAt: z.coerce.date().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => (value.discountType === 'percent' ? value.percentOff !== undefined : value.amountMinor !== undefined), {
    message: 'Enter a discount value',
  });
export const couponParamsSchema = z.object({ id: uuidSchema }).strict();
export const couponUpdateSchema = z
  .object({
    status: z.enum(COUPON_STATUSES).optional(),
    maxRedemptions: z.coerce.number().int().min(1).max(1_000_000).optional(),
    expiresAt: z.coerce.date().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.status !== undefined || value.maxRedemptions !== undefined || value.expiresAt !== undefined, {
    message: 'Provide at least one change',
  });
export const billingEventsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    type: z.string().trim().max(60).optional(),
    subscriptionId: uuidSchema.optional(),
  })
  .strict();

export const notificationCampaignsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(CAMPAIGN_STATUSES).optional(),
  })
  .strict();
export const notificationCampaignCreateSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    body: z.string().trim().min(2).max(2000),
    channels: z.array(z.enum(NOTIFICATION_CHANNELS)).min(1).max(4),
    audience: z.object({ segment: z.enum(AUDIENCE_SEGMENTS).default('all') }).strict(),
    deepLink: localLinkSchema,
    templateKey: z.string().trim().max(80).optional(),
    mode: z.enum(['draft', 'now', 'schedule']).default('draft'),
    scheduledAt: z.coerce.date().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.mode !== 'schedule' || value.scheduledAt !== undefined, { message: 'Choose a schedule time' });
export const notificationCampaignParamsSchema = z.object({ id: uuidSchema }).strict();
export const notificationCampaignActionSchema = z
  .object({ action: z.enum(['send', 'cancel']), reason: reasonSchema })
  .strict();
export const notificationTestSchema = z
  .object({
    email: z.string().trim().email().max(160),
    title: z.string().trim().min(2).max(120),
    body: z.string().trim().min(2).max(2000),
    templateKey: z.string().trim().max(80).optional(),
    reason: reasonSchema,
  })
  .strict();
export const notificationTemplatesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    channel: z.enum(NOTIFICATION_CHANNELS).optional(),
    status: z.enum(['active', 'disabled']).optional(),
  })
  .strict();
export const notificationTemplateCreateSchema = z
  .object({
    key: slugSchema,
    name: z.string().trim().min(2).max(120),
    channel: z.enum(NOTIFICATION_CHANNELS).default('in_app'),
    subject: z.string().trim().max(160).optional(),
    body: z.string().trim().min(2).max(4000),
    variables: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
    status: z.enum(['active', 'disabled']).default('active'),
    reason: reasonSchema,
  })
  .strict();
export const notificationTemplateParamsSchema = z.object({ id: uuidSchema }).strict();
export const notificationTemplateUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    channel: z.enum(NOTIFICATION_CHANNELS).optional(),
    subject: z.string().trim().max(160).optional(),
    body: z.string().trim().min(2).max(4000).optional(),
    variables: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
    status: z.enum(['active', 'disabled']).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.channel !== undefined ||
      value.subject !== undefined ||
      value.body !== undefined ||
      value.variables !== undefined ||
      value.status !== undefined,
    { message: 'Provide at least one change' },
  );
export const notificationDeliveriesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(DELIVERY_STATUSES).optional(),
    channel: z.enum(NOTIFICATION_CHANNELS).optional(),
    campaignId: uuidSchema.optional(),
  })
  .strict();
export const notificationDeliveryParamsSchema = z.object({ id: uuidSchema }).strict();

export const cannedRepliesQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, search: searchSchema, category: z.string().trim().max(60).optional() })
  .strict();
export const cannedReplyCreateSchema = z
  .object({
    title: z.string().trim().min(2).max(120),
    body: z.string().trim().min(2).max(3000),
    category: z.string().trim().max(60).optional(),
    reason: reasonSchema,
  })
  .strict();
export const cannedReplyParamsSchema = z.object({ id: uuidSchema }).strict();
export const cannedReplyUpdateSchema = z
  .object({
    title: z.string().trim().min(2).max(120).optional(),
    body: z.string().trim().min(2).max(3000).optional(),
    category: z.string().trim().max(60).optional(),
    isActive: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) => value.title !== undefined || value.body !== undefined || value.category !== undefined || value.isActive !== undefined,
    { message: 'Provide at least one change' },
  );
export const helpArticlesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    category: z.string().trim().max(60).optional(),
    status: z.enum(['draft', 'published', 'archived']).optional(),
    faq: z.coerce.boolean().optional(),
  })
  .strict();
export const helpArticleCreateSchema = z
  .object({
    slug: slugSchema,
    title: z.string().trim().min(2).max(160),
    category: z.string().trim().min(2).max(60),
    excerpt: z.string().trim().max(300).optional(),
    body: z.string().trim().min(2).max(10000),
    isFaq: z.boolean().default(false),
    status: z.enum(['draft', 'published', 'archived']).default('published'),
    sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
    reason: reasonSchema,
  })
  .strict();
export const helpArticleParamsSchema = z.object({ id: uuidSchema }).strict();
export const helpArticleUpdateSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    category: z.string().trim().min(2).max(60).optional(),
    excerpt: z.string().trim().max(300).optional(),
    body: z.string().trim().min(2).max(10000).optional(),
    isFaq: z.boolean().optional(),
    status: z.enum(['draft', 'published', 'archived']).optional(),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.category !== undefined ||
      value.excerpt !== undefined ||
      value.body !== undefined ||
      value.isFaq !== undefined ||
      value.status !== undefined ||
      value.sortOrder !== undefined,
    { message: 'Provide at least one change' },
  );

export const supportTicketsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(TICKET_STATUSES).optional(),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    category: z.string().trim().max(60).optional(),
    assigneeId: uuidSchema.optional(),
  })
  .strict();
export const supportTicketParamsSchema = z.object({ id: uuidSchema }).strict();
export const supportTicketReplySchema = z
  .object({
    body: z.string().trim().min(2).max(4000),
    isInternalNote: z.boolean().default(false),
    status: z.enum(TICKET_STATUSES).optional(),
  })
  .strict();
export const supportTicketUpdateSchema = z
  .object({
    status: z.enum(TICKET_STATUSES).optional(),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    assigneeId: uuidSchema.nullable().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.status !== undefined || value.priority !== undefined || value.assigneeId !== undefined, {
    message: 'Provide at least one change',
  });

export const disputesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(DISPUTE_STATUSES).optional(),
    type: z.string().trim().max(60).optional(),
  })
  .strict();
export const disputeParamsSchema = z.object({ id: uuidSchema }).strict();
export const disputeMessageSchema = z
  .object({ body: z.string().trim().min(2).max(4000), attachments: z.array(z.string().trim().min(1).max(500)).max(10).optional() })
  .strict();
export const disputeActionSchema = z
  .object({ action: z.enum(['start_review', 'escalate']), reason: reasonSchema })
  .strict();
export const disputeDecisionSchema = z
  .object({
    decision: z.enum(['refund', 'partial_refund', 'reject']),
    amountMinor: positiveWhole.optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.decision !== 'partial_refund' || value.amountMinor !== undefined, {
    message: 'Enter the partial refund amount',
  });

export type SubscriptionPlanCreate = z.infer<typeof subscriptionPlanCreateSchema>;
export type SubscriptionPlanUpdate = z.infer<typeof subscriptionPlanUpdateSchema>;
export type SubscriptionPlansQuery = z.infer<typeof subscriptionPlansQuerySchema>;
export type SubscribersQuery = z.infer<typeof subscribersQuerySchema>;
export type SubscriberAction = z.infer<typeof subscriberActionSchema>;
export type SubscriberRefund = z.infer<typeof subscriberRefundSchema>;
export type CouponCreate = z.infer<typeof couponCreateSchema>;
export type CouponUpdate = z.infer<typeof couponUpdateSchema>;
export type CouponsQuery = z.infer<typeof couponsQuerySchema>;
export type BillingEventsQuery = z.infer<typeof billingEventsQuerySchema>;
export type NotificationCampaignCreate = z.infer<typeof notificationCampaignCreateSchema>;
export type NotificationCampaignsQuery = z.infer<typeof notificationCampaignsQuerySchema>;
export type NotificationTemplateCreate = z.infer<typeof notificationTemplateCreateSchema>;
export type NotificationTemplateUpdate = z.infer<typeof notificationTemplateUpdateSchema>;
export type NotificationTemplatesQuery = z.infer<typeof notificationTemplatesQuerySchema>;
export type NotificationDeliveriesQuery = z.infer<typeof notificationDeliveriesQuerySchema>;
export type CannedReplyCreate = z.infer<typeof cannedReplyCreateSchema>;
export type CannedReplyUpdate = z.infer<typeof cannedReplyUpdateSchema>;
export type CannedRepliesQuery = z.infer<typeof cannedRepliesQuerySchema>;
export type HelpArticleCreate = z.infer<typeof helpArticleCreateSchema>;
export type HelpArticleUpdate = z.infer<typeof helpArticleUpdateSchema>;
export type HelpArticlesQuery = z.infer<typeof helpArticlesQuerySchema>;
export type SupportTicketsQuery = z.infer<typeof supportTicketsQuerySchema>;
export type SupportTicketReply = z.infer<typeof supportTicketReplySchema>;
export type SupportTicketUpdate = z.infer<typeof supportTicketUpdateSchema>;
export type DisputesQuery = z.infer<typeof disputesQuerySchema>;
export type DisputeMessageInput = z.infer<typeof disputeMessageSchema>;
export type DisputeAction = z.infer<typeof disputeActionSchema>;
export type DisputeDecision = z.infer<typeof disputeDecisionSchema>;
