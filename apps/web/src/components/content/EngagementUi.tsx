'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { toast } from 'sonner';
import { apiList, apiRequest, type ListMeta } from '@/lib/api-client';

export type ActionState = {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  method?: 'POST' | 'PATCH' | 'DELETE';
  body?: Record<string, unknown>;
  stepUp?: boolean;
  tone?: 'primary' | 'danger';
};

export function useEngagementList<T>(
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
    queryKey: ['engagement', path, options.page, options.pageSize, options.search ?? '', options.filters ?? {}],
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

export function useEngagementAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { url: string; method?: 'POST' | 'PATCH' | 'DELETE'; body: Record<string, unknown>; stepUpToken?: string }) =>
      apiRequest(payload.url, { method: payload.method ?? 'POST', body: payload.body, stepUpToken: payload.stepUpToken }),
    onSuccess: () => {
      toast.success('Engagement updated');
      void queryClient.invalidateQueries({ queryKey: ['engagement'] });
    },
  });
}

export function totalOf(meta: ListMeta | undefined): number {
  return Number(meta?.total ?? 0);
}

function socketOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall through to local defaults.
    }
  }
  if (typeof window !== 'undefined' && window.location.port === '3000') {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

/** Subscribe to live viewer counts over the admin Socket.IO namespace. */
export function useLivestreamViewers() {
  const [viewers, setViewers] = useState<Record<string, number>>({});
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = io(`${socketOrigin()}/admin`, {
      withCredentials: true,
      auth: { rooms: ['live:events'] },
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10_000,
    });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    socket.on('livestream.viewers', (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return;
      const data = payload as Record<string, unknown>;
      if (typeof data.livestreamId !== 'string' || typeof data.viewerCount !== 'number') return;
      setViewers((previous) => ({ ...previous, [data.livestreamId as string]: data.viewerCount as number }));
    });
    return () => {
      socket.disconnect();
    };
  }, []);

  return { viewers, connected };
}

export interface GiftsOverview {
  kpis: {
    activeGifts: number;
    totalGifts: number;
    categories: number;
    activeCategories: number;
    sent30d: number;
    coinsVolume: string;
    flaggedTransactions: number;
    refundedTransactions: number;
    completedTransactions: number;
  };
}

export interface GiftItem {
  id: string;
  name: string;
  description: string | null;
  categoryId: string;
  categoryName: string;
  coinCost: string;
  imageUrl: string | null;
  animationUrl: string | null;
  isFeatured: boolean;
  sentCount: string;
  status: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface GiftCategoryItem {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  giftCount: number;
  activeGiftCount: number;
  totalSent: string;
  minCoinCost: string;
  maxCoinCost: string;
  averageCoinCost: string;
}

export interface GiftTransactionItem {
  id: string;
  giftId: string;
  giftName: string;
  senderUserId: string;
  senderName: string;
  senderHandle: string;
  receiverUserId: string;
  receiverName: string;
  receiverHandle: string;
  quantity: number;
  coinsTotal: string;
  context: string;
  contextId: string | null;
  status: string;
  flaggedReason: string | null;
  transactionId: string | null;
  createdAt: string;
}

export interface LivestreamsOverview {
  kpis: {
    liveStreams: number;
    liveViewers: number;
    scheduledStreams: number;
    ended30d: number;
    hoursStreamed: string;
    giftCoins: string;
    openReports: number;
    featured: number;
  };
}

export interface StreamItem {
  id: string;
  hostUserId: string;
  hostName: string;
  hostHandle: string;
  hostStatus: string;
  title: string;
  description: string | null;
  status: string;
  scheduledAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  viewerCount: number;
  peakViewers: number;
  giftCoins: string;
  playbackUrl: string | null;
  featured: boolean;
  durationSeconds: number;
  createdAt: string;
}

export interface StreamReportItem {
  id: string;
  livestreamId: string;
  streamTitle: string;
  hostName: string;
  reporterUserId: string | null;
  reporterName: string | null;
  reason: string;
  details: string | null;
  status: string;
  resolvedAt: string | null;
  createdAt: string;
}

export interface MessagingOverview {
  kpis: {
    conversations: number;
    activeConversations: number;
    groups: number;
    flaggedComments: number;
    openReports: number;
    blocks: number;
    messages: number;
  };
}

export interface ConversationItem {
  id: string;
  userAId: string;
  userAName: string;
  userAHandle: string;
  userBId: string;
  userBName: string;
  userBHandle: string;
  lastMessageAt: string | null;
  messageCount: number;
  flaggedCount: number;
  status: string;
  createdAt: string;
}

export interface ConversationDetail {
  conversation: ConversationItem;
  note: string;
  excerpts: Array<{ id: string; source: string; excerpt: string; reason: string; status: string; createdAt: string }>;
}

export interface GroupItem {
  id: string;
  name: string;
  description: string | null;
  ownerUserId: string;
  ownerName: string;
  ownerHandle: string;
  memberCount: number;
  status: string;
  createdAt: string;
}

export interface CommentItem {
  id: string;
  userId: string;
  authorName: string;
  authorHandle: string;
  targetType: string;
  targetId: string;
  body: string;
  status: string;
  reportCount: number;
  removedAt: string | null;
  createdAt: string;
}

export interface SocialReportItem {
  id: string;
  reporterUserId: string;
  reporterName: string;
  reporterHandle: string;
  targetType: string;
  targetId: string;
  targetExcerpt: string;
  reason: string;
  details: string | null;
  status: string;
  actionTaken: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface BlockItem {
  id: string;
  blockerUserId: string;
  blockerName: string;
  blockerHandle: string;
  blockedUserId: string;
  blockedName: string;
  blockedHandle: string;
  reason: string | null;
  createdAt: string;
}

export interface ContestItem {
  id: string;
  slug: string;
  title: string;
  season: string | null;
  description: string | null;
  prizePoolMinor: string;
  prizeDescription: string | null;
  currency: string;
  status: string;
  registrationCount: number;
  stages: unknown[];
  rules: string | null;
  entryRules: string[];
  categories: string[];
  startsAt: string | null;
  endsAt: string | null;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ContestsOverview {
  kpis: {
    contests: number;
    openContests: number;
    registrations: number;
    submissions: number;
    votes: number;
    prizes: number;
    judges: number;
    openConflicts: number;
  };
  activeContest: ContestItem | null;
}

export interface RegistrationItem {
  id: string;
  contestId: string;
  contestTitle: string;
  userId: string;
  userName: string;
  userHandle: string | null;
  stage: number;
  status: string;
  displayName: string | null;
  musicalProfile: unknown;
  entryReference: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RoundItem {
  id: string;
  contestId: string;
  contestTitle: string;
  stageNumber: number;
  name: string;
  bracketSize: number | null;
  judgeWeight: number;
  publicWeight: number;
  voteCostCoins: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubmissionItem {
  id: string;
  contestId: string;
  contestTitle: string;
  registrationId: string;
  contestantName: string;
  entryReference: string | null;
  roundId: string | null;
  roundName: string | null;
  title: string;
  mediaUrl: string | null;
  status: string;
  score: string | null;
  qualified: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export interface VoteItem {
  id: string;
  contestId: string;
  contestTitle: string;
  roundId: string;
  roundName: string;
  stageNumber: number;
  registrationId: string;
  contestantName: string;
  entryReference: string | null;
  voterUserId: string;
  voterName: string;
  voterHandle: string;
  voteCostCoins: string;
  weight: number;
  isVerified: boolean;
  createdAt: string;
}

export interface VoteAnomalyData {
  contestId: string;
  contestTitle: string;
  checkedAt: string;
  totalVotes: number;
  voteWindows: Array<{ roundId: string; stageNumber: number; name: string; status: string; startsAt: string | null; endsAt: string | null }>;
  anomalies: {
    duplicates: Array<{ roundId: string; registrationId: string; voterUserId: string; votes: number }>;
    unverified: Array<{ voteId: string; contestantName: string | null }>;
    outsideWindow: Array<{ voteId: string; contestantName: string | null }>;
  };
  ok: boolean;
}

export interface VoteEligibilityData {
  roundId?: string;
  registrationId?: string;
  voterUserId?: string;
  voteCostCoins?: string;
  allowed?: boolean;
  reasonCode?: string;
  message?: string;
  existingVoteId?: string;
}

export interface LeaderboardData {
  contestId: string;
  contestTitle: string;
  contestStatus: string;
  published: boolean;
  stage: number | null;
  items: Array<{
    rank: number;
    registrationId: string;
    contestantName: string;
    entryReference: string | null;
    stage: number;
    registrationStatus: string;
    score: string;
    votes: number;
    voteWeight: number;
  }>;
}

export interface PrizeItem {
  id: string;
  contestId: string;
  contestTitle: string;
  rank: number;
  title: string;
  prizeType: string;
  amountMinor: string | null;
  description: string | null;
  status: string;
  awardedToRegistrationId: string | null;
  awardedToName: string | null;
  payoutId: string | null;
  payoutReference: string | null;
  payoutStatus: string | null;
  createdAt: string;
}

export interface ContestReportsData {
  contestId: string;
  contestTitle: string;
  status: string;
  generatedAt: string;
  kpis: {
    registrations: number;
    approved: number;
    rejected: number;
    qualified: number;
    disqualified: number;
    submissions: number;
    scoredSubmissions: number;
    qualifiedSubmissions: number;
    votes: number;
    verifiedVotes: number;
    rounds: number;
    openRounds: number;
    judges: number;
    assignments: number;
    submittedScores: number;
    openConflicts: number;
    prizes: number;
    prizePoolMinor: string;
    currency: string;
  };
  registrationsByStatus: Array<{ status: string; count: number }>;
  submissionsByStatus: Array<{ status: string; count: number }>;
  votesByRound: Array<{ roundName: string; stageNumber: number; votes: number; verified: number }>;
  prizesByType: Array<{ prizeType: string; count: number; amountMinor: string }>;
}

export interface JudgesOverview {
  kpis: {
    judges: number;
    activeJudges: number;
    invitedJudges: number;
    suspendedJudges: number;
    assignments: number;
    openAssignments: number;
    submittedScores: number;
    lockedScores: number;
    openConflicts: number;
    compensationMinor: string;
  };
}

export interface JudgeItem {
  id: string;
  userId: string | null;
  email: string | null;
  fullName: string;
  expertise: string | null;
  status: string;
  completedAssignments: number;
  compensationMinor: string;
  assignedCount: number;
  openConflicts: number;
  averageScore: string | null;
  isSample: boolean;
  createdAt: string;
}

export interface AssignmentItem {
  id: string;
  judgeId: string;
  judgeName: string;
  judgeEmail: string | null;
  contestId: string;
  contestTitle: string;
  roundId: string | null;
  roundName: string | null;
  stageNumber: number | null;
  category: string | null;
  status: string;
  dueAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ScoreItem {
  id: string;
  judgeId: string;
  judgeName: string;
  assignmentId: string | null;
  contestId: string;
  contestTitle: string;
  registrationId: string;
  contestantName: string;
  entryReference: string | null;
  roundId: string | null;
  roundName: string | null;
  stageNumber: number | null;
  submissionId: string | null;
  submissionTitle: string | null;
  scorecard: unknown;
  totalScore: string | null;
  status: string;
  feedback: string | null;
  isOverdue: boolean;
  submittedAt: string | null;
  lockedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConflictItem {
  id: string;
  judgeId: string;
  judgeName: string;
  contestId: string | null;
  contestTitle: string | null;
  registrationId: string | null;
  contestantName: string | null;
  submissionId: string | null;
  submissionTitle: string | null;
  reason: string;
  status: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JudgeExportData {
  filename: string;
  count: number;
  generatedAt: string;
  csv: string;
}
