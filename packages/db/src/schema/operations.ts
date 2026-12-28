import { boolean, index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { id, json, money, ref, timestamps, ts } from './helpers.js';

/** Operations module (section 9.1): subscriptions, coupons, notifications, support tickets, help centre, disputes. */

export const subscriptionPlans = pgTable(
  'subscription_plans',
  {
    id: id(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    priceMinor: money('price_minor').notNull(),
    currency: text('currency').notNull().default('NGN'),
    interval: text('interval').notNull().default('monthly'),
    trialDays: integer('trial_days').notNull().default(0),
    features: json('features'),
    status: text('status').notNull().default('published'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex('subscription_plans_key_uq').on(t.key), index('subscription_plans_status_idx').on(t.status)],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    planId: ref('plan_id').notNull(),
    status: text('status').notNull().default('active'),
    startedAt: ts('started_at').notNull().defaultNow(),
    trialEndsAt: ts('trial_ends_at'),
    currentPeriodStart: ts('current_period_start').notNull().defaultNow(),
    currentPeriodEnd: ts('current_period_end').notNull(),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    cancelledAt: ts('cancelled_at'),
    ...timestamps(),
  },
  (t) => [index('subscriptions_user_idx').on(t.userId), index('subscriptions_status_idx').on(t.status)],
);

export const subscriptionEvents = pgTable(
  'subscription_events',
  {
    id: id(),
    subscriptionId: ref('subscription_id').notNull(),
    type: text('type').notNull(),
    data: json('data'),
    actorId: ref('actor_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('subscription_events_subscription_idx').on(t.subscriptionId, t.createdAt)],
);

export const coupons = pgTable(
  'coupons',
  {
    id: id(),
    code: text('code').notNull(),
    discountType: text('discount_type').notNull().default('percent'),
    percentOff: integer('percent_off'),
    amountMinor: money('amount_minor'),
    maxRedemptions: integer('max_redemptions'),
    redemptions: integer('redemptions').notNull().default(0),
    expiresAt: ts('expires_at'),
    status: text('status').notNull().default('active'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('coupons_code_uq').on(t.code)],
);

export const notificationTemplates = pgTable(
  'notification_templates',
  {
    id: id(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    channel: text('channel').notNull().default('in_app'),
    subject: text('subject'),
    body: text('body').notNull(),
    variables: json('variables'),
    status: text('status').notNull().default('active'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('notification_templates_key_uq').on(t.key)],
);

export const notificationCampaigns = pgTable(
  'notification_campaigns',
  {
    id: id(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    channels: json('channels'),
    audience: json('audience'),
    deepLink: text('deep_link'),
    status: text('status').notNull().default('draft'),
    scheduledAt: ts('scheduled_at'),
    sentAt: ts('sent_at'),
    createdBy: ref('created_by'),
    stats: json('stats'),
    ...timestamps(),
  },
  (t) => [index('notification_campaigns_status_idx').on(t.status, t.scheduledAt)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    templateKey: text('template_key'),
    channel: text('channel').notNull().default('in_app'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    deepLink: text('deep_link'),
    isRead: boolean('is_read').notNull().default(false),
    readAt: ts('read_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.isRead)],
);

export const notificationDeliveries = pgTable(
  'notification_deliveries',
  {
    id: id(),
    notificationId: ref('notification_id'),
    campaignId: ref('campaign_id'),
    userId: ref('user_id').notNull(),
    channel: text('channel').notNull(),
    status: text('status').notNull().default('pending'),
    providerRef: text('provider_ref'),
    failureReason: text('failure_reason'),
    attempts: integer('attempts').notNull().default(0),
    sentAt: ts('sent_at'),
    ...timestamps(),
  },
  (t) => [index('notification_deliveries_status_idx').on(t.status), index('notification_deliveries_campaign_idx').on(t.campaignId)],
);

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: id(),
    reference: text('reference').notNull(),
    userId: ref('user_id').notNull(),
    subject: text('subject').notNull(),
    category: text('category').notNull(),
    priority: text('priority').notNull().default('normal'),
    status: text('status').notNull().default('open'),
    assigneeId: ref('assignee_id'),
    linkedType: text('linked_type'),
    linkedId: ref('linked_id'),
    firstResponseAt: ts('first_response_at'),
    resolvedAt: ts('resolved_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('support_tickets_reference_uq').on(t.reference),
    index('support_tickets_status_idx').on(t.status, t.priority),
    index('support_tickets_user_idx').on(t.userId),
  ],
);

export const supportTicketMessages = pgTable(
  'support_ticket_messages',
  {
    id: id(),
    ticketId: ref('ticket_id').notNull(),
    authorType: text('author_type').notNull(),
    authorId: ref('author_id'),
    body: text('body').notNull(),
    attachments: json('attachments'),
    isInternalNote: boolean('is_internal_note').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('support_ticket_messages_ticket_idx').on(t.ticketId, t.createdAt)],
);

export const cannedReplies = pgTable(
  'canned_replies',
  {
    id: id(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    category: text('category'),
    createdBy: ref('created_by'),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [index('canned_replies_category_idx').on(t.category)],
);

export const helpArticles = pgTable(
  'help_articles',
  {
    id: id(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    category: text('category').notNull(),
    excerpt: text('excerpt'),
    body: text('body').notNull(),
    isFaq: boolean('is_faq').notNull().default(false),
    status: text('status').notNull().default('published'),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex('help_articles_slug_uq').on(t.slug), index('help_articles_category_idx').on(t.category)],
);

export const disputes = pgTable(
  'disputes',
  {
    id: id(),
    reference: text('reference').notNull(),
    userId: ref('user_id').notNull(),
    type: text('type').notNull(),
    linkedType: text('linked_type'),
    linkedId: ref('linked_id'),
    amountMinor: money('amount_minor'),
    currency: text('currency').notNull().default('NGN'),
    status: text('status').notNull().default('open'),
    reason: text('reason').notNull(),
    resolution: text('resolution'),
    resolvedBy: ref('resolved_by'),
    resolvedAt: ts('resolved_at'),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('disputes_reference_uq').on(t.reference),
    index('disputes_status_idx').on(t.status, t.createdAt),
    index('disputes_user_idx').on(t.userId),
  ],
);

export const disputeMessages = pgTable(
  'dispute_messages',
  {
    id: id(),
    disputeId: ref('dispute_id').notNull(),
    authorType: text('author_type').notNull(),
    authorId: ref('author_id'),
    body: text('body').notNull(),
    attachments: json('attachments'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('dispute_messages_dispute_idx').on(t.disputeId, t.createdAt)],
);
