'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiList, apiRequest, type ListMeta } from '@/lib/api-client';

export type ActionState = {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  method?: 'POST' | 'PATCH';
  body?: Record<string, unknown>;
  stepUp?: boolean;
  tone?: 'primary' | 'danger';
};

export function useMixhiveList<T>(
  path: string,
  options: {
    page: number;
    pageSize: number;
    search?: string;
    filters?: Record<string, string | undefined>;
    enabled?: boolean;
  },
) {
  return useQuery({
    queryKey: ['content', 'mixhive', path, options.page, options.pageSize, options.search ?? '', options.filters ?? {}],
    queryFn: () =>
      apiList<T>(path, {
        page: options.page,
        pageSize: options.pageSize,
        search: options.search || undefined,
        filters: options.filters,
      }),
    enabled: options.enabled ?? true,
    placeholderData: (previous) => previous,
  });
}

export function useMixhiveAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { url: string; method?: 'POST' | 'PATCH'; body: Record<string, unknown>; stepUpToken?: string }) =>
      apiRequest(payload.url, { method: payload.method ?? 'POST', body: payload.body, stepUpToken: payload.stepUpToken }),
    onSuccess: () => {
      toast.success('Mixhive updated');
      void queryClient.invalidateQueries({ queryKey: ['content', 'mixhive'] });
    },
  });
}

export function totalOf(meta: ListMeta | undefined): number {
  return Number(meta?.total ?? 0);
}

export function jsonText(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export interface JobItem {
  id: string;
  type: string;
  referenceId: string | null;
  status: string;
  attempts: number;
  error: string | null;
  result: Record<string, unknown> | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface PresetItem {
  id: string;
  key: string;
  name: string;
  description: string | null;
  params: Record<string, unknown> | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface MixItem {
  id: string;
  ownerName: string;
  title: string;
  genre: string | null;
  durationSeconds: number;
  audioUrl: string | null;
  coverUrl: string | null;
  status: string;
  createdAt: string;
}

export interface OverviewData {
  kpis: {
    djs: number;
    pendingApplications: number;
    bookings: number;
    activeBookings: number;
    liveShows: number;
    liveBattles: number;
    publishedCourses: number;
    activeProducts: number;
    openRescue: number;
    queuedJobs: number;
    failedJobs: number;
    bookingValueMinor: string;
    orderValueMinor: string;
    activePresets: number;
    mixes: number;
  };
  recentJobs: JobItem[];
  recentMixes: MixItem[];
}

export interface ReportsData {
  bookingsByStatus: Array<{ status: string; count: number; amountMinor: string }>;
  ordersByStatus: Array<{ status: string; count: number; totalMinor: string }>;
  academy: { enrollments: number; completed: number; certificatesValid: number; quizAttempts: number };
  rescueByStatus: Array<{ status: string; count: number }>;
  topDjs: Array<{ stageName: string; bookings: number; completed: number; valueMinor: string }>;
}

export interface ApplicationItem {
  id: string;
  userId: string;
  applicantName: string;
  applicantHandle: string;
  applicantEmail: string | null;
  status: string;
  stageName: string | null;
  yearsExperience: number | null;
  bio: string | null;
  documentUrls: string[];
  signedDocuments: Array<{ key: string; url: string | null }>;
  selfieUrl: string | null;
  signedSelfie: { key: string; url: string | null } | null;
  reviewNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface DjItem {
  id: string;
  userId: string;
  stageName: string;
  ownerName: string;
  ownerHandle: string;
  ownerEmail: string | null;
  bio: string | null;
  city: string | null;
  country: string | null;
  hourlyRateVirtualMinor: string;
  hourlyRatePhysicalMinor: string;
  hourlyRateHybridMinor: string;
  currency: string;
  verificationStatus: string;
  status: string;
  rating: string | null;
  totalBookings: number;
  followers: number;
}

export interface AvailabilityRule {
  id: string;
  djId: string;
  djName: string;
  ownerName: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isActive: boolean;
}

export interface AvailabilityBlock {
  id: string;
  reference: string;
  djId: string;
  djName: string;
  eventDate: string | null;
  startTime: string | null;
  endTime: string | null;
  status: string;
  venue: string | null;
}

export interface ReviewItem {
  id: string;
  djId: string;
  djName: string;
  bookingId: string | null;
  reviewerName: string;
  reviewerHandle: string;
  rating: number;
  comment: string | null;
  status: string;
  createdAt: string;
}

export interface DjAnalyticsData {
  items: Array<{
    id: string;
    stageName: string;
    ownerName: string;
    status: string;
    verificationStatus: string;
    rating: string;
    totalBookings: number;
    bookingsCount: number;
    completedValueMinor: string;
    reviewsCount: number;
  }>;
  totals: { djs: number; verified: number; bookings: number; completedValueMinor: string };
}

export interface BookingItem {
  id: string;
  reference: string;
  customerUserId: string;
  customerName: string;
  customerHandle: string;
  customerEmail: string | null;
  djId: string;
  djName: string;
  djUserId: string;
  performanceType: string;
  eventCategory: string | null;
  eventDate: string | null;
  startTime: string | null;
  endTime: string | null;
  venue: string | null;
  status: string;
  hourlyRateMinor: string;
  amountMinor: string;
  platformFeeMinor: string;
  depositPercent: number;
  depositMinor: string;
  currency: string;
  createdAt: string;
}

export interface BookingDetail extends BookingItem {
  holdState: string | null;
  quotes: Array<{
    id: string;
    version: number;
    totalMinor: string;
    depositMinor: string;
    status: string;
    expiresAt: string | null;
    createdAt: string;
  }>;
  agreement: { id: string; snapshot: unknown; acceptedByCustomerAt: string | null; acceptedByDjAt: string | null } | null;
  events: Array<{ id: string; fromStatus: string | null; toStatus: string; note: string | null; createdAt: string }>;
}

export interface PricingRule {
  id: string;
  key: string;
  name: string;
  category: string;
  amountMinor: string | null;
  ratePercent: string | null;
  currency: string | null;
  description: string | null;
  isActive: boolean;
}

export interface ShowItem {
  id: string;
  djId: string;
  djName: string;
  title: string;
  description: string | null;
  status: string;
  scheduledAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  viewerCount: number;
  peakViewers: number;
}

export interface ShowReportsData {
  kpis: {
    totalShows: number;
    liveShows: number;
    endedShows: number;
    peakViewers: number;
    totalViewers: number;
    totalRequests: number;
    pendingRequests: number;
    playedRequests: number;
  };
  topShows: ShowItem[];
}

export interface SongRequestItem {
  id: string;
  showId: string;
  showTitle: string;
  requesterName: string;
  songTitle: string;
  dedication: string | null;
  status: string;
  createdAt: string;
}

export interface StageSessionItem {
  id: string;
  bookingReference: string | null;
  djName: string | null;
  receiverName: string | null;
  type: string;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
}

export interface ReceiverItem {
  id: string;
  djName: string | null;
  name: string;
  location: string | null;
  status: string;
  lastSeenAt: string | null;
  tokenSuffix: string | null;
  createdAt: string;
}

export interface PhysicalEventItem {
  id: string;
  bookingReference: string | null;
  title: string;
  venue: string | null;
  address: string | null;
  eventDate: string | null;
  status: string;
  createdAt: string;
}

export interface BattleParticipant {
  id: string;
  djId: string;
  djName: string;
  votes: number;
  giftCoins: string;
}

export interface BattleItem {
  id: string;
  title: string;
  djAId: string;
  djAName: string;
  djBId: string;
  djBName: string;
  scheduledAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  status: string;
  winnerDjId: string | null;
  winnerName: string | null;
  participants: BattleParticipant[];
  totalVotes: number;
  totalGiftCoins: string;
  createdAt: string;
}

export interface LeaderboardItem {
  rank: number;
  id: string;
  stageName: string;
  wins: number;
  votes: number;
  giftCoins: string;
}

export interface VoteItem {
  id: string;
  battleTitle: string;
  voterName: string;
  djName: string | null;
  weight: number;
  createdAt: string;
}

export interface CollaborationItem {
  id: string;
  title: string;
  hostName: string;
  collaboratorDjName: string | null;
  showTitle: string | null;
  status: string;
  scheduledAt: string | null;
  createdAt: string;
}

export interface CourseItem {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  level: string;
  priceMinor: string;
  currency: string;
  status: string;
  lessonsCount: number;
  createdAt: string;
}

export interface EnrollmentItem {
  id: string;
  courseTitle: string;
  userName: string;
  userEmail: string | null;
  status: string;
  progressPercent: number;
  completedAt: string | null;
  createdAt: string;
}

export interface QuizAttemptItem {
  id: string;
  quizTitle: string;
  courseTitle: string;
  userName: string;
  scorePercent: string;
  passed: boolean;
  attemptedAt: string;
}

export interface CertificateItem {
  id: string;
  enrollmentId: string | null;
  courseTitle: string;
  userName: string;
  userEmail: string;
  code: string;
  issuedAt: string;
  status: string;
}

export interface VerifyCertificateResult {
  valid: boolean;
  certificate: CertificateItem | null;
}

export interface ProductItem {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerStatus: string;
  ownerName: string;
  name: string;
  category: string;
  description: string | null;
  priceMinor: string;
  currency: string;
  stock: number;
  imageUrl: string | null;
  status: string;
  createdAt: string;
}

export interface OrderItemLine {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPriceMinor: string;
  totalMinor: string;
}

export interface OrderItem {
  id: string;
  reference: string;
  userId: string;
  customerName: string;
  accountName: string;
  status: string;
  subtotalMinor: string;
  feesMinor: string;
  totalMinor: string;
  currency: string;
  items: OrderItemLine[];
  createdAt: string;
}

export interface SellerItem {
  id: string;
  ownerName: string;
  ownerEmail: string | null;
  businessName: string;
  status: string;
  productCount: number;
  createdAt: string;
}

export interface PayoutPendingItem {
  sellerId: string;
  sellerName: string;
  ownerName: string;
  currency: string;
  orderCount: number;
  grossMinor: string;
  commissionPercent: string;
  commissionMinor: string;
  netMinor: string;
}

export interface PayoutHistoryItem {
  id: string;
  sellerId: string;
  sellerName: string;
  status: string;
  orderCount: number;
  grossMinor: string;
  commissionPercent: string;
  commissionMinor: string;
  netMinor: string;
  currency: string;
  reason: string;
  createdAt: string;
  completedAt: string | null;
}

export interface PayoutData {
  items: PayoutPendingItem[];
  history: PayoutHistoryItem[];
  summary: { pendingCount: number; pendingNetMinor: string; paidCount: number; paidNetMinor: string };
}

export interface BusinessProfileItem {
  id: string;
  ownerName: string;
  ownerEmail: string;
  companyName: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  creditTermsDays: number;
  createdAt: string;
}

export interface CorporateEventItem {
  id: string;
  businessProfileId: string;
  businessName: string;
  title: string;
  description: string | null;
  eventDate: string | null;
  status: string;
  amountMinor: string | null;
  currency: string;
  createdAt: string;
}

export interface InvoiceItem {
  id: string;
  reference: string;
  businessProfileId: string;
  businessName: string;
  issuedTo: string;
  amountMinor: string;
  currency: string;
  status: string;
  dueDate: string | null;
  issuedAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface RescueItem {
  id: string;
  reference: string;
  customerName: string;
  customerHandle: string;
  venue: string | null;
  eventDate: string | null;
  issue: string;
  status: string;
  assignedDjId: string | null;
  assignedDjName: string | null;
  feeMinor: string | null;
  currency: string;
  candidateCount: number;
  createdAt: string;
}

export interface CandidateItem {
  id: string;
  stageName: string;
  ownerName: string;
  city: string | null;
  rating: string | null;
  totalBookings: number;
  hourlyRatePhysicalMinor: string;
  hourlyRateVirtualMinor: string;
  currency: string;
  status: string;
  verificationStatus: string;
}

export interface RescueReviewItem {
  id: string;
  rescueReference: string;
  djName: string;
  reviewerName: string;
  reviewerHandle: string;
  rating: number;
  comment: string | null;
  status: string;
  createdAt: string;
}
