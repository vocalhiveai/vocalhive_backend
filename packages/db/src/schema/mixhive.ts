import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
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

/** Mixhive module (section 9.1): DJs, bookings, stage, shows, battles, academy, marketplace, business, rescue, mixes. */

export const djApplications = pgTable(
  'dj_applications',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    status: text('status').notNull().default('draft'),
    stageName: text('stage_name'),
    yearsExperience: integer('years_experience'),
    bio: text('bio'),
    documentUrls: jsonb('document_urls').$type<string[]>(),
    selfieUrl: text('selfie_url'),
    reviewNote: text('review_note'),
    reviewedBy: ref('reviewed_by'),
    submittedAt: ts('submitted_at'),
    reviewedAt: ts('reviewed_at'),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index('dj_applications_user_idx').on(t.userId), index('dj_applications_status_idx').on(t.status, t.createdAt)],
);

export const djProfiles = pgTable(
  'dj_profiles',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    applicationId: uuid('application_id').references(() => djApplications.id, { onDelete: 'set null' }),
    stageName: text('stage_name').notNull(),
    bio: text('bio'),
    city: text('city'),
    state: text('state'),
    country: text('country'),
    hourlyRateVirtualMinor: money('hourly_rate_virtual_minor').notNull().default(sql`0`),
    hourlyRatePhysicalMinor: money('hourly_rate_physical_minor').notNull().default(sql`0`),
    hourlyRateHybridMinor: money('hourly_rate_hybrid_minor').notNull().default(sql`0`),
    currency: text('currency').notNull().default('NGN'),
    verificationStatus: text('verification_status').notNull().default('pending'),
    status: text('status').notNull().default('active'),
    rating: numeric('rating', { precision: 3, scale: 2 }),
    totalBookings: integer('total_bookings').notNull().default(0),
    followers: integer('followers').notNull().default(0),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [uniqueIndex('dj_profiles_user_uq').on(t.userId), index('dj_profiles_status_idx').on(t.status)],
);

export const djAvailabilityRules = pgTable(
  'dj_availability_rules',
  {
    id: id(),
    djId: uuid('dj_id')
      .notNull()
      .references(() => djProfiles.id, { onDelete: 'cascade' }),
    dayOfWeek: integer('day_of_week').notNull(),
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [index('dj_availability_rules_dj_idx').on(t.djId)],
);

export const bookings = pgTable(
  'bookings',
  {
    id: id(),
    reference: text('reference').notNull(),
    customerUserId: ref('customer_user_id').notNull(),
    djId: uuid('dj_id')
      .notNull()
      .references(() => djProfiles.id, { onDelete: 'restrict' }),
    performanceType: text('performance_type').notNull().default('virtual'),
    eventCategory: text('event_category'),
    eventDate: date('event_date'),
    startTime: text('start_time'),
    endTime: text('end_time'),
    venue: text('venue'),
    requirements: json('requirements'),
    status: text('status').notNull().default('draft'),
    hourlyRateMinor: money('hourly_rate_minor').notNull().default(sql`0`),
    amountMinor: money('amount_minor').notNull().default(sql`0`),
    platformFeeMinor: money('platform_fee_minor').notNull().default(sql`0`),
    depositPercent: integer('deposit_percent').notNull().default(30),
    depositMinor: money('deposit_minor').notNull().default(sql`0`),
    currency: text('currency').notNull().default('NGN'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [
    uniqueIndex('bookings_reference_uq').on(t.reference),
    index('bookings_customer_idx').on(t.customerUserId),
    index('bookings_dj_idx').on(t.djId),
    index('bookings_status_idx').on(t.status, t.eventDate),
  ],
);

export const bookingQuotes = pgTable(
  'booking_quotes',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    version: integer('version').notNull().default(1),
    hourlyRateMinor: money('hourly_rate_minor').notNull(),
    addOns: json('add_ons'),
    subtotalMinor: money('subtotal_minor').notNull(),
    platformFeeMinor: money('platform_fee_minor').notNull(),
    totalMinor: money('total_minor').notNull(),
    depositMinor: money('deposit_minor').notNull(),
    currency: text('currency').notNull().default('NGN'),
    status: text('status').notNull().default('draft'),
    expiresAt: ts('expires_at'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('booking_quotes_version_uq').on(t.bookingId, t.version)],
);

export const bookingEvents = pgTable(
  'booking_events',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    note: text('note'),
    actorId: ref('actor_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('booking_events_booking_idx').on(t.bookingId, t.createdAt)],
);

export const bookingAgreements = pgTable(
  'booking_agreements',
  {
    id: id(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    snapshot: json('snapshot').notNull(),
    acceptedByCustomerAt: ts('accepted_by_customer_at'),
    acceptedByDjAt: ts('accepted_by_dj_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('booking_agreements_booking_uq').on(t.bookingId)],
);

export const djReviews = pgTable(
  'dj_reviews',
  {
    id: id(),
    djId: uuid('dj_id')
      .notNull()
      .references(() => djProfiles.id, { onDelete: 'cascade' }),
    bookingId: ref('booking_id'),
    reviewerUserId: ref('reviewer_user_id').notNull(),
    rating: integer('rating').notNull(),
    comment: text('comment'),
    status: text('status').notNull().default('published'),
    ...timestamps(),
  },
  (t) => [index('dj_reviews_dj_idx').on(t.djId), index('dj_reviews_status_idx').on(t.status)],
);

export const venueReceivers = pgTable(
  'venue_receivers',
  {
    id: id(),
    djId: uuid('dj_id').references(() => djProfiles.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    location: text('location'),
    status: text('status').notNull().default('active'),
    lastSeenAt: ts('last_seen_at'),
    token: text('token'),
    ...timestamps(),
  },
  (t) => [index('venue_receivers_status_idx').on(t.status)],
);

export const stageSessions = pgTable(
  'stage_sessions',
  {
    id: id(),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    djId: uuid('dj_id').references(() => djProfiles.id, { onDelete: 'set null' }),
    venueReceiverId: uuid('venue_receiver_id').references(() => venueReceivers.id, { onDelete: 'set null' }),
    type: text('type').notNull().default('live'),
    status: text('status').notNull().default('scheduled'),
    startedAt: ts('started_at'),
    endedAt: ts('ended_at'),
    quality: json('quality'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('stage_sessions_status_idx').on(t.status), index('stage_sessions_booking_idx').on(t.bookingId)],
);

export const physicalEvents = pgTable(
  'physical_events',
  {
    id: id(),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    venue: text('venue'),
    address: text('address'),
    eventDate: date('event_date'),
    status: text('status').notNull().default('planned'),
    checklist: json('checklist'),
    ...timestamps(),
  },
  (t) => [index('physical_events_status_idx').on(t.status, t.eventDate)],
);

export const djShows = pgTable(
  'dj_shows',
  {
    id: id(),
    djId: uuid('dj_id')
      .notNull()
      .references(() => djProfiles.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    status: text('status').notNull().default('scheduled'),
    scheduledAt: ts('scheduled_at'),
    startedAt: ts('started_at'),
    endedAt: ts('ended_at'),
    viewerCount: integer('viewer_count').notNull().default(0),
    peakViewers: integer('peak_viewers').notNull().default(0),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
  },
  (t) => [index('dj_shows_status_idx').on(t.status), index('dj_shows_dj_idx').on(t.djId)],
);

export const songRequests = pgTable(
  'song_requests',
  {
    id: id(),
    showId: uuid('show_id')
      .notNull()
      .references(() => djShows.id, { onDelete: 'cascade' }),
    userId: ref('user_id').notNull(),
    songTitle: text('song_title').notNull(),
    dedication: text('dedication'),
    status: text('status').notNull().default('pending'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('song_requests_show_idx').on(t.showId, t.status)],
);

export const battles = pgTable(
  'battles',
  {
    id: id(),
    title: text('title').notNull(),
    djAId: uuid('dj_a_id')
      .notNull()
      .references(() => djProfiles.id, { onDelete: 'restrict' }),
    djBId: uuid('dj_b_id')
      .notNull()
      .references(() => djProfiles.id, { onDelete: 'restrict' }),
    scheduledAt: ts('scheduled_at'),
    startedAt: ts('started_at'),
    endedAt: ts('ended_at'),
    status: text('status').notNull().default('draft'),
    rules: json('rules'),
    winnerDjId: ref('winner_dj_id'),
    ...timestamps(),
  },
  (t) => [index('battles_status_idx').on(t.status), index('battles_dj_a_idx').on(t.djAId), index('battles_dj_b_idx').on(t.djBId)],
);

export const battleParticipants = pgTable(
  'battle_participants',
  {
    id: id(),
    battleId: uuid('battle_id')
      .notNull()
      .references(() => battles.id, { onDelete: 'cascade' }),
    djId: uuid('dj_id')
      .notNull()
      .references(() => djProfiles.id, { onDelete: 'restrict' }),
    votes: integer('votes').notNull().default(0),
    giftCoins: money('gift_coins').notNull().default(sql`0`),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('battle_participants_unique').on(t.battleId, t.djId)],
);

export const battleVotes = pgTable(
  'battle_votes',
  {
    id: id(),
    battleId: uuid('battle_id')
      .notNull()
      .references(() => battles.id, { onDelete: 'cascade' }),
    voterUserId: ref('voter_user_id').notNull(),
    participantDjId: ref('participant_dj_id'),
    weight: integer('weight').notNull().default(1),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('battle_votes_battle_idx').on(t.battleId)],
);

export const collaborations = pgTable(
  'collaborations',
  {
    id: id(),
    title: text('title').notNull(),
    hostUserId: ref('host_user_id').notNull(),
    collaboratorDjId: uuid('collaborator_dj_id').references(() => djProfiles.id, { onDelete: 'set null' }),
    showId: uuid('show_id').references(() => djShows.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('draft'),
    scheduledAt: ts('scheduled_at'),
    ...timestamps(),
  },
  (t) => [index('collaborations_status_idx').on(t.status)],
);

export const courses = pgTable(
  'courses',
  {
    id: id(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    level: text('level').notNull().default('beginner'),
    priceMinor: money('price_minor').notNull().default(sql`0`),
    currency: text('currency').notNull().default('NGN'),
    status: text('status').notNull().default('draft'),
    lessonsCount: integer('lessons_count').notNull().default(0),
    createdBy: ref('created_by'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('courses_slug_uq').on(t.slug), index('courses_status_idx').on(t.status)],
);

export const lessons = pgTable(
  'lessons',
  {
    id: id(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    content: text('content'),
    videoUrl: text('video_url'),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    isPublished: boolean('is_published').notNull().default(false),
    ...timestamps(),
  },
  (t) => [index('lessons_course_idx').on(t.courseId, t.sortOrder)],
);

export const enrollments = pgTable(
  'enrollments',
  {
    id: id(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    userId: ref('user_id').notNull(),
    status: text('status').notNull().default('enrolled'),
    progressPercent: integer('progress_percent').notNull().default(0),
    completedAt: ts('completed_at'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('enrollments_course_user_uq').on(t.courseId, t.userId), index('enrollments_user_idx').on(t.userId)],
);

export const quizzes = pgTable(
  'quizzes',
  {
    id: id(),
    lessonId: uuid('lesson_id')
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    passPercent: integer('pass_percent').notNull().default(70),
    questions: jsonb('questions').$type<unknown[]>(),
    ...timestamps(),
  },
  (t) => [index('quizzes_lesson_idx').on(t.lessonId)],
);

export const quizAttempts = pgTable(
  'quiz_attempts',
  {
    id: id(),
    quizId: uuid('quiz_id')
      .notNull()
      .references(() => quizzes.id, { onDelete: 'cascade' }),
    userId: ref('user_id').notNull(),
    scorePercent: numeric('score_percent', { precision: 5, scale: 2 }).notNull(),
    passed: boolean('passed').notNull().default(false),
    answers: json('answers'),
    attemptedAt: ts('attempted_at').notNull().defaultNow(),
  },
  (t) => [index('quiz_attempts_quiz_idx').on(t.quizId), index('quiz_attempts_user_idx').on(t.userId)],
);

export const certificates = pgTable(
  'certificates',
  {
    id: id(),
    enrollmentId: uuid('enrollment_id').references(() => enrollments.id, { onDelete: 'set null' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    userId: ref('user_id').notNull(),
    code: text('code').notNull(),
    issuedAt: ts('issued_at').notNull().defaultNow(),
    status: text('status').notNull().default('valid'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('certificates_code_uq').on(t.code), index('certificates_user_idx').on(t.userId)],
);

export const sellers = pgTable(
  'sellers',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    businessName: text('business_name').notNull(),
    status: text('status').notNull().default('pending'),
    payoutDetails: json('payout_details'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('sellers_user_uq').on(t.userId), index('sellers_status_idx').on(t.status)],
);

export const products = pgTable(
  'products',
  {
    id: id(),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => sellers.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    category: text('category').notNull(),
    description: text('description'),
    priceMinor: money('price_minor').notNull(),
    currency: text('currency').notNull().default('NGN'),
    stock: integer('stock').notNull().default(0),
    imageUrl: text('image_url'),
    status: text('status').notNull().default('active'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
    ...softDelete(),
  },
  (t) => [index('products_seller_idx').on(t.sellerId), index('products_status_idx').on(t.status), index('products_category_idx').on(t.category)],
);

export const orders = pgTable(
  'orders',
  {
    id: id(),
    reference: text('reference').notNull(),
    userId: ref('user_id').notNull(),
    customerName: text('customer_name'),
    status: text('status').notNull().default('pending'),
    subtotalMinor: money('subtotal_minor').notNull().default(sql`0`),
    feesMinor: money('fees_minor').notNull().default(sql`0`),
    totalMinor: money('total_minor').notNull().default(sql`0`),
    currency: text('currency').notNull().default('NGN'),
    shippingAddress: json('shipping_address'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
  },
  (t) => [uniqueIndex('orders_reference_uq').on(t.reference), index('orders_user_idx').on(t.userId), index('orders_status_idx').on(t.status)],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: id(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull().default(1),
    unitPriceMinor: money('unit_price_minor').notNull(),
    totalMinor: money('total_minor').notNull(),
  },
  (t) => [index('order_items_order_idx').on(t.orderId), index('order_items_product_idx').on(t.productId)],
);

export const businessProfiles = pgTable(
  'business_profiles',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    companyName: text('company_name').notNull(),
    contactName: text('contact_name'),
    email: text('email'),
    phone: text('phone'),
    status: text('status').notNull().default('active'),
    creditTermsDays: integer('credit_terms_days').notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex('business_profiles_user_uq').on(t.userId), index('business_profiles_status_idx').on(t.status)],
);

export const corporateEvents = pgTable(
  'corporate_events',
  {
    id: id(),
    businessProfileId: uuid('business_profile_id')
      .notNull()
      .references(() => businessProfiles.id, { onDelete: 'cascade' }),
    bookingId: ref('booking_id'),
    title: text('title').notNull(),
    description: text('description'),
    eventDate: date('event_date'),
    status: text('status').notNull().default('draft'),
    amountMinor: money('amount_minor'),
    currency: text('currency').notNull().default('NGN'),
    ...timestamps(),
  },
  (t) => [index('corporate_events_business_idx').on(t.businessProfileId), index('corporate_events_status_idx').on(t.status)],
);

export const invoices = pgTable(
  'invoices',
  {
    id: id(),
    reference: text('reference').notNull(),
    businessProfileId: uuid('business_profile_id')
      .notNull()
      .references(() => businessProfiles.id, { onDelete: 'restrict' }),
    corporateEventId: uuid('corporate_event_id').references(() => corporateEvents.id, { onDelete: 'set null' }),
    issuedTo: text('issued_to').notNull(),
    amountMinor: money('amount_minor').notNull(),
    currency: text('currency').notNull().default('NGN'),
    status: text('status').notNull().default('draft'),
    dueDate: date('due_date'),
    issuedAt: ts('issued_at'),
    paidAt: ts('paid_at'),
    snapshot: json('snapshot'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('invoices_reference_uq').on(t.reference), index('invoices_business_idx').on(t.businessProfileId), index('invoices_status_idx').on(t.status)],
);

export const rescueRequests = pgTable(
  'rescue_requests',
  {
    id: id(),
    reference: text('reference').notNull(),
    userId: ref('user_id').notNull(),
    bookingId: ref('booking_id'),
    venue: text('venue'),
    eventDate: date('event_date'),
    issue: text('issue').notNull(),
    status: text('status').notNull().default('submitted'),
    assignedDjId: uuid('assigned_dj_id').references(() => djProfiles.id, { onDelete: 'set null' }),
    feeMinor: money('fee_minor'),
    currency: text('currency').notNull().default('NGN'),
    candidateCount: integer('candidate_count').notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex('rescue_requests_reference_uq').on(t.reference), index('rescue_requests_status_idx').on(t.status)],
);

export const mixes = pgTable(
  'mixes',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    title: text('title').notNull(),
    genre: text('genre'),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    audioUrl: text('audio_url'),
    coverUrl: text('cover_url'),
    status: text('status').notNull().default('processing'),
    processingJobId: ref('processing_job_id'),
    isSample: boolean('is_sample').notNull().default(false),
    ...timestamps(),
  },
  (t) => [index('mixes_user_idx').on(t.userId), index('mixes_status_idx').on(t.status)],
);

export const mixhiveProjects = pgTable(
  'mixhive_projects',
  {
    id: id(),
    userId: ref('user_id').notNull(),
    title: text('title').notNull(),
    kind: text('kind').notNull().default('mix'),
    params: json('params'),
    status: text('status').notNull().default('draft'),
    ...timestamps(),
  },
  (t) => [index('mixhive_projects_user_idx').on(t.userId)],
);

export const mixhiveJobs = pgTable(
  'mixhive_jobs',
  {
    id: id(),
    type: text('type').notNull(),
    referenceId: ref('reference_id'),
    status: text('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    error: text('error'),
    result: json('result'),
    startedAt: ts('started_at'),
    completedAt: ts('completed_at'),
    ...timestamps(),
  },
  (t) => [index('mixhive_jobs_status_idx').on(t.status, t.createdAt)],
);

export const mixhivePresets = pgTable(
  'mixhive_presets',
  {
    id: id(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    params: json('params'),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps(),
  },
  (t) => [uniqueIndex('mixhive_presets_key_uq').on(t.key)],
);
