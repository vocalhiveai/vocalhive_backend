import { z } from 'zod';

/** Music Library and Distribution contracts (build.md section 7.4 / Phase 10). */

export const LIBRARY_TRACK_STATUSES = ['draft', 'published', 'unpublished', 'takedown_pending', 'taken_down', 'removed'] as const;
export const DISTRIBUTION_RELEASE_STATUSES = [
  'draft',
  'submitted',
  'in_review',
  'approved',
  'delivering',
  'live',
  'rejected',
  'takedown_requested',
  'taken_down',
] as const;
export const DISTRIBUTION_DELIVERY_STATUSES = ['pending', 'processing', 'delivered', 'failed'] as const;
export const ROYALTY_STATUSES = ['pending', 'paid', 'failed'] as const;
export const SPLIT_STATUSES = ['pending', 'approved', 'rejected'] as const;
export const TAKEDOWN_STATUSES = ['pending', 'approved', 'rejected'] as const;

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const searchSchema = z.string().trim().max(120).optional();
const uuidSchema = z.string().uuid();
const reasonSchema = z.string().trim().min(2).max(400);

export const libraryTracksQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(LIBRARY_TRACK_STATUSES).optional(),
    sort: z.enum(['newest', 'title', 'streams']).default('newest'),
  })
  .strict();
export const libraryTrackParamsSchema = z.object({ id: uuidSchema }).strict();
export const libraryTrackUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    artistName: z.string().trim().min(1).max(120).optional(),
    status: z.enum(LIBRARY_TRACK_STATUSES).optional(),
    featured: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) => value.title !== undefined || value.artistName !== undefined || value.status !== undefined || value.featured !== undefined,
    { message: 'Provide at least one change' },
  );

export const libraryAlbumsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(['draft', 'published', 'unpublished']).optional(),
  })
  .strict();
export const libraryAlbumParamsSchema = z.object({ id: uuidSchema }).strict();
export const libraryAlbumUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(160).optional(),
    artistName: z.string().trim().min(1).max(120).optional(),
    status: z.enum(['draft', 'published', 'unpublished']).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.title !== undefined || value.artistName !== undefined || value.status !== undefined, {
    message: 'Provide at least one change',
  });

export const libraryGenresQuerySchema = z
  .object({ search: searchSchema })
  .strict();
export const libraryGenreParamsSchema = z.object({ id: uuidSchema }).strict();
export const libraryGenreCreateSchema = z
  .object({ name: z.string().trim().min(2).max(60), reason: reasonSchema })
  .strict();
export const libraryGenreUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    isActive: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.name !== undefined || value.isActive !== undefined, { message: 'Provide at least one change' });

export const libraryRightsQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, search: searchSchema })
  .strict();
export const libraryRightParamsSchema = z.object({ id: uuidSchema }).strict();
export const libraryRightUpdateSchema = z
  .object({
    verified: z.boolean().optional(),
    ownershipPercent: z
      .union([z.string(), z.number()])
      .transform((value) => String(value).trim())
      .pipe(z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage from 0 to 100'))
      .optional(),
    rightsType: z.string().trim().min(2).max(60).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine(
    (value) =>
      value.verified !== undefined || value.ownershipPercent !== undefined || value.rightsType !== undefined,
    { message: 'Provide at least one change' },
  );

export const libraryPlaylistsQuerySchema = z
  .object({ page: pageSchema, pageSize: pageSizeSchema, search: searchSchema })
  .strict();
export const libraryPlaylistParamsSchema = z.object({ id: uuidSchema }).strict();
export const libraryPlaylistUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    isPublic: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.name !== undefined || value.isPublic !== undefined, { message: 'Provide at least one change' });

export const distributionReleasesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(DISTRIBUTION_RELEASE_STATUSES).optional(),
  })
  .strict();
export const distributionReleaseParamsSchema = z.object({ id: uuidSchema }).strict();
export const distributionReleaseActionSchema = z.object({ reason: reasonSchema }).strict();

export const distributionDeliveriesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(DISTRIBUTION_DELIVERY_STATUSES).optional(),
  })
  .strict();
export const distributionDeliveryParamsSchema = z.object({ id: uuidSchema }).strict();

export const distributionStoreParamsSchema = z.object({ id: uuidSchema }).strict();
export const distributionStoreUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    leadTimeDays: z.coerce.number().int().min(1).max(90).optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.enabled !== undefined || value.leadTimeDays !== undefined, { message: 'Provide at least one change' });

export const distributionRoyaltiesQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(ROYALTY_STATUSES).optional(),
  })
  .strict();
export const distributionRoyaltyParamsSchema = z.object({ id: uuidSchema }).strict();

export const distributionSplitsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(SPLIT_STATUSES).optional(),
  })
  .strict();
export const distributionSplitParamsSchema = z.object({ id: uuidSchema }).strict();

export const distributionTakedownsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    status: z.enum(TAKEDOWN_STATUSES).optional(),
  })
  .strict();
export const distributionTakedownParamsSchema = z.object({ id: uuidSchema }).strict();

export type LibraryTracksQuery = z.infer<typeof libraryTracksQuerySchema>;
export type LibraryAlbumsQuery = z.infer<typeof libraryAlbumsQuerySchema>;
export type LibraryRightsQuery = z.infer<typeof libraryRightsQuerySchema>;
export type LibraryPlaylistsQuery = z.infer<typeof libraryPlaylistsQuerySchema>;
export type DistributionReleasesQuery = z.infer<typeof distributionReleasesQuerySchema>;
export type DistributionDeliveriesQuery = z.infer<typeof distributionDeliveriesQuerySchema>;
export type DistributionRoyaltiesQuery = z.infer<typeof distributionRoyaltiesQuerySchema>;
export type DistributionSplitsQuery = z.infer<typeof distributionSplitsQuerySchema>;
export type DistributionTakedownsQuery = z.infer<typeof distributionTakedownsQuerySchema>;

export interface LibraryStats {
  tracks: number;
  albums: number;
  streams30d: string;
  pendingTakedowns: number;
}

export interface LibraryTrackItem {
  id: string;
  ownerUserId: string;
  ownerName: string;
  ownerHandle: string;
  albumId: string | null;
  albumTitle: string | null;
  genreId: string | null;
  genreName: string | null;
  title: string;
  artistName: string;
  durationSeconds: number;
  audioUrl: string | null;
  coverUrl: string | null;
  isrc: string | null;
  status: string;
  streamCount: string;
  featured: boolean;
  createdAt: string;
}

export interface LibraryAlbumItem {
  id: string;
  ownerUserId: string;
  ownerName: string;
  title: string;
  artistName: string;
  releaseType: string;
  status: string;
  releasedAt: string | null;
  trackCount: number;
  createdAt: string;
}

export interface LibraryGenreItem {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  sortOrder: number;
  trackCount: number;
}

export interface LibraryRightItem {
  id: string;
  trackId: string;
  trackTitle: string;
  ownerUserId: string;
  ownerName: string;
  ownershipPercent: string;
  rightsType: string;
  territories: Record<string, unknown> | null;
  agreementRef: string | null;
  verified: boolean;
  updatedAt: string;
}

export interface LibraryPlaylistItem {
  id: string;
  ownerUserId: string;
  ownerName: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  trackCount: number;
  createdAt: string;
}

export interface DistributionStats {
  activeReleases: number;
  deliveredPlatforms: number;
  pendingDeliveries: number;
  royalties30dMinor: string;
  pendingTakedowns: number;
}

export interface DistributionReleaseItem {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userHandle: string;
  title: string;
  artistName: string;
  releaseType: string;
  genreName: string | null;
  language: string | null;
  releaseDate: string | null;
  status: string;
  upc: string | null;
  copyright: string | null;
  rightsConfirmed: boolean;
  feeCoins: string;
  rejectionReason: string | null;
  submittedAt: string | null;
  liveAt: string | null;
  trackCount: number;
  storeCount: number;
  deliveredCount: number;
  feeRefunded: boolean;
  createdAt: string;
}

export interface DistributionReleaseDetail extends DistributionReleaseItem {
  profile: { id: string; artistName: string; labelName: string | null; email: string | null; completed: boolean } | null;
  tracks: Array<{ id: string; trackId: string; title: string; artistName: string; isrc: string | null; position: number }>;
  platforms: Array<{ id: string; storeId: string; storeName: string; status: string; storeUrl: string | null; deliveredAt: string | null; error: string | null }>;
  deliveries: DistributionDeliveryItem[];
  events: Array<{ id: string; fromStatus: string | null; toStatus: string; note: string | null; actorType: string; createdAt: string }>;
  feeQuotes: Array<{ id: string; coins: string; status: string; transactionId: string | null; createdAt: string }>;
  royalties: Array<{ id: string; periodStart: string; periodEnd: string; platform: string | null; streams: string; netMinor: string; currency: string; status: string }>;
  takedowns: Array<{ id: string; reason: string; status: string; createdAt: string; decidedAt: string | null }>;
}

export interface DistributionDeliveryItem {
  id: string;
  releaseId: string;
  releaseReference: string;
  releaseTitle: string;
  storeId: string;
  storeName: string;
  attempt: number;
  status: string;
  providerRef: string | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface DistributionStoreItem {
  id: string;
  key: string;
  name: string;
  enabled: boolean;
  leadTimeDays: number;
  logoUrl: string | null;
  sortOrder: number;
  deliveryCount: number;
}

export interface DistributionRoyaltyItem {
  id: string;
  userId: string;
  userName: string;
  releaseId: string | null;
  releaseTitle: string | null;
  periodStart: string;
  periodEnd: string;
  platform: string | null;
  streams: string;
  grossMinor: string;
  deductionsMinor: string;
  netMinor: string;
  currency: string;
  status: string;
  paidAt: string | null;
  createdAt: string;
}

export interface DistributionSplitItem {
  id: string;
  trackId: string | null;
  trackTitle: string | null;
  releaseId: string | null;
  releaseTitle: string | null;
  payeeUserId: string | null;
  payeeName: string;
  percent: string;
  role: string | null;
  status: string;
  approvedAt: string | null;
  createdAt: string;
}

export interface DistributionTakedownItem {
  id: string;
  releaseId: string | null;
  releaseTitle: string | null;
  trackId: string | null;
  trackTitle: string | null;
  reason: string;
  status: string;
  note: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface DistributionHistory {
  events: Array<{
    id: string;
    releaseId: string;
    releaseReference: string;
    releaseTitle: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    actorType: string;
    createdAt: string;
  }>;
  fees: Array<{
    id: string;
    releaseId: string;
    releaseReference: string;
    releaseTitle: string;
    coins: string;
    status: string;
    transactionId: string | null;
    createdAt: string;
  }>;
}
