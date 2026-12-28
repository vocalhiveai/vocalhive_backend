import { z } from 'zod';

/** People & Access contracts (build.md section 7.3 / Phase 8). */

export const PEOPLE_USER_STATUSES = ['active', 'suspended'] as const;
export const KYC_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const CREATOR_STATUSES = ['pending', 'verified', 'rejected', 'suspended'] as const;
export const CREATOR_PAYOUT_STATUSES = ['pending', 'approved', 'held', 'paid', 'failed'] as const;

export type KycStatus = (typeof KYC_STATUSES)[number];
export type CreatorStatus = (typeof CREATOR_STATUSES)[number];
export type CreatorPayoutStatus = (typeof CREATOR_PAYOUT_STATUSES)[number];

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const idParamsSchema = z.object({ id: z.string().uuid() }).strict();
const searchSchema = z.string().trim().max(120).optional();

export const peopleUsersQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(PEOPLE_USER_STATUSES).optional(),
    kycStatus: z.enum(KYC_STATUSES).optional(),
    sort: z.enum(['newest', 'name', 'last_active']).default('newest'),
  })
  .strict();

export const peopleUserParamsSchema = idParamsSchema;
export const peopleKycReviewParamsSchema = z
  .object({ id: z.string().uuid(), kycId: z.string().uuid() })
  .strict();

export const peopleSuspendUserSchema = z
  .object({ reason: z.string().trim().min(2).max(300) })
  .strict();

export const peopleOptionalReasonSchema = z
  .object({ reason: z.string().trim().min(2).max(300).optional() })
  .strict();

export const peopleKycReviewSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    tier: z.number().int().min(1).max(3).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.decision === 'reject' && (!value.reason || value.reason.length < 2)) {
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'A reason is required when rejecting KYC' });
    }
  });

export const peopleCreatorsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(CREATOR_STATUSES).optional(),
    sort: z.enum(['newest', 'name', 'followers', 'earnings']).default('newest'),
  })
  .strict();

export const peopleCreatorParamsSchema = idParamsSchema;
export const peopleCreatorReasonSchema = z
  .object({ reason: z.string().trim().min(2).max(300) })
  .strict();
export const peopleCreatorFeatureSchema = z
  .object({ featured: z.boolean() })
  .strict();

export const peoplePayoutsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(CREATOR_PAYOUT_STATUSES).optional(),
  })
  .strict();

export const peopleCreatorPayoutParamsSchema = idParamsSchema;
export const peopleCreatorPayoutActionSchema = z
  .object({ reason: z.string().trim().min(2).max(300) })
  .strict();

export type PeopleUsersQuery = z.infer<typeof peopleUsersQuerySchema>;
export type PeopleCreatorsQuery = z.infer<typeof peopleCreatorsQuerySchema>;
export type PeoplePayoutsQuery = z.infer<typeof peoplePayoutsQuerySchema>;
export type PeopleKycReview = z.infer<typeof peopleKycReviewSchema>;

export interface PeopleWalletSummary {
  id: string;
  walletCode: string;
  kind: string;
  currency: string;
  balanceMinor: string;
  status: string;
  lastActivityAt: string | null;
}

export interface PeopleUserListItem {
  id: string;
  fullName: string;
  handle: string;
  email: string | null;
  phone: string | null;
  status: string;
  kycTier: number;
  kycStatus: KycStatus | 'unverified';
  wallets: PeopleWalletSummary[];
  joinedAt: string;
  lastActiveAt: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  isSample: boolean;
}

export interface PeopleKycDocument {
  label: string;
  url: string;
}

export interface PeopleKycRecord {
  id: string;
  tier: number;
  status: string;
  bvnMasked: string | null;
  ninMasked: string | null;
  documentUrls: string[];
  selfieUrl: string | null;
  documents: PeopleKycDocument[];
  reviewNote: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PeopleUserSession {
  id: string;
  deviceName: string | null;
  platform: string | null;
  ip: string | null;
  userAgent: string | null;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  active: boolean;
}

export interface PeopleUserDetail {
  profile: PeopleUserListItem & {
    bio: string | null;
    country: string | null;
    region: string | null;
    city: string | null;
    timezone: string | null;
    locale: string | null;
    dateOfBirth: string | null;
    emailVerifiedAt: string | null;
    phoneVerifiedAt: string | null;
  };
  kycVerifications: PeopleKycRecord[];
  wallets: PeopleWalletSummary[];
  sessions: PeopleUserSession[];
  statusHistory: Array<{ id: string; fromStatus: string | null; toStatus: string; reason: string | null; actorId: string | null; createdAt: string }>;
  securityEvents: Array<{ id: string; type: string; severity: string; ip: string | null; description: string; createdAt: string }>;
  supportTickets: Array<{ id: string; reference: string; subject: string; category: string; priority: string; status: string; createdAt: string }>;
  moderationHistory: Array<{ id: string; caseNumber: string; contentType: string; reason: string; status: string; createdAt: string }>;
  auditTrail: Array<{ id: string; action: string; actorEmail: string | null; targetType: string | null; createdAt: string }>;
}

export interface PeopleCreatorListItem {
  id: string;
  userId: string;
  displayName: string;
  handle: string;
  email: string | null;
  creatorType: string;
  status: string;
  followersCount: number;
  totalEarningsMinor: string;
  currency: string;
  featured: boolean;
  verifiedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  isSample: boolean;
}

export interface PeopleCreatorDetail extends PeopleCreatorListItem {
  profile: {
    bio: string | null;
    country: string | null;
    region: string | null;
    city: string | null;
    emailVerifiedAt: string | null;
    phoneVerifiedAt: string | null;
    kycTier: number;
  };
  earnings: {
    totalEarningsMinor: string;
    paidPayoutsMinor: string;
    pendingPayoutsMinor: string;
    payoutCount: number;
  };
  giftStats: {
    giftsReceivedCount: number;
    coinsReceived: string;
  };
  payouts: Array<{ id: string; reference: string; amountMinor: string; currency: string; status: string; createdAt: string; paidAt: string | null }>;
  tracks: Array<{ id: string; title: string; status: string; streamCount: string; createdAt: string }>;
  audience: { followersCount: number; country: string | null; region: string | null; city: string | null };
  kycVerifications: PeopleKycRecord[];
}

export interface PeoplePayoutListItem {
  id: string;
  reference: string;
  creatorId: string;
  creatorName: string;
  creatorHandle: string;
  amountMinor: string;
  currency: string;
  destination: Record<string, unknown> | null;
  status: string;
  reason: string | null;
  failureReason: string | null;
  createdAt: string;
  processedAt: string | null;
  paidAt: string | null;
  isSample: boolean;
}
