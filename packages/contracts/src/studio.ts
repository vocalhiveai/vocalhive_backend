import { z } from 'zod';

/** Vocal Studio contracts (build.md section 7.4 / Phase 10). */

export const STUDIO_FEATURE_TYPES = ['lyrics', 'music', 'voice', 'instrumental', 'beat', 'extension', 'mastering'] as const;
export const STUDIO_GENERATION_STATUSES = [
  'validating',
  'queued',
  'generating',
  'processing_audio',
  'preparing_results',
  'completed',
  'failed',
  'cancelled',
  'timed_out',
] as const;
export const STUDIO_PROVIDER_STATUSES = ['active', 'disabled', 'awaiting_access'] as const;
export const STUDIO_MODEL_STATUSES = ['active', 'disabled'] as const;
export const MUSIC_VIDEO_STATUSES = ['queued', 'processing', 'completed', 'published', 'failed', 'rejected'] as const;
export const MUSIC_VIDEO_VIEWS = ['all', 'processing', 'published', 'reported'] as const;
export const VOICE_PROFILE_STATUSES = ['consent_pending', 'processing', 'ready', 'failed', 'deleted'] as const;

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const searchSchema = z.string().trim().max(120).optional();
const uuidSchema = z.string().uuid();
const reasonSchema = z.string().trim().min(2).max(400);
const positiveWholeSchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^[1-9]\d{0,17}$/, 'Enter a positive whole number'));

export const studioGenerationsQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    featureType: z.enum(STUDIO_FEATURE_TYPES).optional(),
    status: z.enum(STUDIO_GENERATION_STATUSES).optional(),
    flagged: z.enum(['true', 'false']).optional(),
  })
  .strict();

export const studioGenerationParamsSchema = z.object({ id: uuidSchema }).strict();
export const studioGenerationReasonSchema = z.object({ reason: reasonSchema }).strict();
export const studioGenerationFlagSchema = z.object({ flagged: z.boolean(), reason: reasonSchema }).strict();

export const studioProviderParamsSchema = z.object({ id: uuidSchema }).strict();
export const studioProviderCreateSchema = z
  .object({
    key: z.string().trim().min(2).max(40).regex(/^[a-z0-9][a-z0-9_-]*$/, 'Use lowercase letters, numbers, dash or underscore'),
    name: z.string().trim().min(2).max(80),
    baseUrl: z.string().trim().max(300).url().optional(),
    routingWeight: z.coerce.number().int().min(0).max(1000).default(100),
    apiKey: z.string().trim().min(4).max(300).optional(),
    reason: reasonSchema,
  })
  .strict();
export const studioProviderUpdateSchema = z
  .object({
    status: z.enum(STUDIO_PROVIDER_STATUSES).optional(),
    routingWeight: z.coerce.number().int().min(0).max(1000).optional(),
    baseUrl: z.string().trim().max(300).url().optional(),
    apiKey: z.string().trim().min(4).max(300).optional(),
    reason: reasonSchema,
  })
  .strict();

export const studioModelParamsSchema = z.object({ id: uuidSchema }).strict();
export const studioModelUpdateSchema = z
  .object({ status: z.enum(STUDIO_MODEL_STATUSES), reason: reasonSchema })
  .strict();

export const studioPricingParamsSchema = z.object({ key: z.string().trim().min(2).max(80) }).strict();
export const studioPricingUpdateSchema = z.object({ coinAmount: positiveWholeSchema, reason: reasonSchema }).strict();

export const studioVoiceProfileParamsSchema = z.object({ id: uuidSchema }).strict();
export const studioVoiceProfileRemoveSchema = z.object({ reason: reasonSchema }).strict();

export const studioQuotaParamsSchema = z.object({ id: uuidSchema }).strict();
export const studioQuotaUpdateSchema = z
  .object({
    dailyLimit: positiveWholeSchema.optional(),
    monthlyLimit: positiveWholeSchema.optional(),
    reason: reasonSchema,
  })
  .strict()
  .refine((value) => value.dailyLimit !== undefined || value.monthlyLimit !== undefined, {
    message: 'Set a daily or monthly limit',
  });

export const studioVideosQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: searchSchema,
    view: z.enum(MUSIC_VIDEO_VIEWS).default('all'),
  })
  .strict();
export const studioVideoParamsSchema = z.object({ id: uuidSchema }).strict();
export const studioVideoActionSchema = z.object({ reason: reasonSchema }).strict();

export type StudioGenerationsQuery = z.infer<typeof studioGenerationsQuerySchema>;
export type StudioProviderCreate = z.infer<typeof studioProviderCreateSchema>;
export type StudioProviderUpdate = z.infer<typeof studioProviderUpdateSchema>;
export type StudioModelUpdate = z.infer<typeof studioModelUpdateSchema>;
export type StudioPricingUpdate = z.infer<typeof studioPricingUpdateSchema>;
export type StudioQuotaUpdate = z.infer<typeof studioQuotaUpdateSchema>;
export type StudioVideosQuery = z.infer<typeof studioVideosQuerySchema>;

export interface StudioOverview {
  kpis: {
    generations30d: number;
    activeUsers: number;
    coinsSpent: string;
    aiCostMinor: string;
    estimatedValueMinor: string;
    marginMinor: string;
  };
  generationTrend: Array<{ date: string; count: number; coins: string }>;
  topModels: Array<{ modelKey: string; count: number; coins: string }>;
  featureUsage: Array<{ featureType: string; count: number; coins: string }>;
  queueHealth: { queued: number; processing: number; failed: number; completed: number };
  flaggedOutput: StudioGenerationListItem[];
}

export interface StudioGenerationListItem {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userHandle: string;
  providerId: string | null;
  providerName: string | null;
  modelKey: string | null;
  featureType: string;
  status: string;
  prompt: string | null;
  coinCost: string;
  flagged: boolean;
  durationSeconds: number | null;
  errorMessage: string | null;
  resultUrl: string | null;
  previewUrl: string | null;
  refunded: boolean;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface StudioGenerationDetail extends StudioGenerationListItem {
  params: Record<string, unknown> | null;
  holdId: string | null;
  events: Array<{ id: string; fromStatus: string | null; toStatus: string; message: string | null; createdAt: string }>;
}

export interface StudioProviderModelItem {
  id: string;
  key: string;
  name: string;
  kind: string;
  status: string;
  coinCost: string | null;
  sortOrder: number;
}

export interface StudioProviderItem {
  id: string;
  key: string;
  name: string;
  status: string;
  baseUrl: string | null;
  maskedKey: string | null;
  secretConfigured: boolean;
  routingWeight: number;
  latencyMs: number | null;
  successRate: number | null;
  costPerCallMinor: string | null;
  lastCheckedAt: string | null;
  metadata: Record<string, unknown> | null;
  models: StudioProviderModelItem[];
}

export interface StudioFeeRuleItem {
  id: string;
  key: string;
  name: string;
  category: string;
  coinAmount: string | null;
  amountMinor: string | null;
  ratePercent: string | null;
  currency: string;
  description: string | null;
  isActive: boolean;
}

export interface StudioVoiceProfileItem {
  id: string;
  userId: string;
  userName: string;
  userHandle: string;
  name: string;
  status: string;
  consent: boolean;
  consentAt: string | null;
  sampleUrl: string | null;
  modelRef: string | null;
  createdAt: string;
  deletedAt: string | null;
}

export interface StudioQuotaItem {
  id: string;
  scope: string;
  userId: string | null;
  userName: string | null;
  featureType: string;
  dailyLimit: string | null;
  monthlyLimit: string | null;
  usedToday: string;
  usedThisMonth: string;
  periodStart: string | null;
}

export interface StudioVideoItem {
  id: string;
  reference: string;
  userId: string;
  userName: string;
  userHandle: string;
  generationId: string | null;
  modelKey: string | null;
  style: string | null;
  status: string;
  coinCost: string;
  outputUrl: string | null;
  previewUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  views: string;
  flagged: boolean;
  errorMessage: string | null;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
