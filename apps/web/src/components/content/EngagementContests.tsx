'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Award, BarChart3, RefreshCw, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentStatusBadge, money, when } from './ContentUi';
import {
  totalOf,
  useEngagementAction,
  useEngagementList,
  type ActionState,
  type ContestItem,
  type ContestReportsData,
  type ContestsOverview,
  type JudgeItem,
  type LeaderboardData,
  type PrizeItem,
  type RegistrationItem,
  type RoundItem,
  type SubmissionItem,
  type VoteAnomalyData,
  type VoteEligibilityData,
  type VoteItem,
} from './EngagementUi';

const TABS = [
  { key: 'contests', label: 'Contests' },
  { key: 'registrations', label: 'Registrations' },
  { key: 'rounds', label: 'Rounds' },
  { key: 'submissions', label: 'Submissions' },
  { key: 'voting', label: 'Voting' },
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'prizes', label: 'Prizes' },
  { key: 'reports', label: 'Reports' },
] as const;

const DEFAULT_STAGES = [
  { name: 'Stage 1', bracketSize: 200, judgeWeight: 100, publicWeight: 0, voteCostCoins: 0 },
  { name: 'Stage 2', bracketSize: 100, judgeWeight: 100, publicWeight: 0, voteCostCoins: 0 },
  { name: 'Stage 3', bracketSize: 50, judgeWeight: 70, publicWeight: 30, voteCostCoins: 10 },
  { name: 'Stage 4', bracketSize: 24, judgeWeight: 60, publicWeight: 40, voteCostCoins: 10 },
  { name: 'Stage 5', bracketSize: 12, judgeWeight: 50, publicWeight: 50, voteCostCoins: 20 },
  { name: 'Stage 6', bracketSize: 6, judgeWeight: 50, publicWeight: 50, voteCostCoins: 20 },
  { name: 'Stage 7', bracketSize: 3, judgeWeight: 40, publicWeight: 60, voteCostCoins: 25 },
  { name: 'Stage 8', bracketSize: 1, judgeWeight: 50, publicWeight: 50, voteCostCoins: 25 },
];

interface StageDraft {
  name: string;
  bracketSize: string;
  judgeWeight: string;
  publicWeight: string;
  voteCostCoins: string;
  startsAt: string;
  endsAt: string;
}

interface PrizeDraft {
  rank: string;
  title: string;
  prizeType: string;
  amountMinor: string;
  description: string;
}

function emptyStages(): StageDraft[] {
  return DEFAULT_STAGES.map((stage) => ({
    name: stage.name,
    bracketSize: String(stage.bracketSize),
    judgeWeight: String(stage.judgeWeight),
    publicWeight: String(stage.publicWeight),
    voteCostCoins: String(stage.voteCostCoins),
    startsAt: '',
    endsAt: '',
  }));
}

function toLocalInput(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export default function EngagementContests() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('engagement.contests.manage');
  const actionMutation = useEngagementAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedContestId, setSelectedContestId] = useState('');
  const [contestChosen, setContestChosen] = useState(false);
  const [action, setAction] = useState<ActionState | null>(null);
  const [contestOpen, setContestOpen] = useState(false);
  const [contestEdit, setContestEdit] = useState<ContestItem | null>(null);
  const [stageDraft, setStageDraft] = useState<StageDraft[]>(emptyStages);
  const [prizeDraft, setPrizeDraft] = useState<PrizeDraft[]>([
    { rank: '1', title: 'Grand Prize', prizeType: 'cash', amountMinor: '', description: '' },
    { rank: '1', title: 'Recording Deal', prizeType: 'recording_deal', amountMinor: '', description: '' },
  ]);
  const [categoriesDraft, setCategoriesDraft] = useState('');
  const [entryRulesDraft, setEntryRulesDraft] = useState('');
  const [judgeDraft, setJudgeDraft] = useState<string[]>([]);
  const [roundEdit, setRoundEdit] = useState<RoundItem | null>(null);
  const [scoreEdit, setScoreEdit] = useState<SubmissionItem | null>(null);
  const [payoutPrize, setPayoutPrize] = useState<PrizeItem | null>(null);
  const [anomaly, setAnomaly] = useState<VoteAnomalyData | null>(null);
  const [anomalyError, setAnomalyError] = useState<string | null>(null);
  const [anomalyBusy, setAnomalyBusy] = useState(false);
  const [eligibility, setEligibility] = useState<VoteEligibilityData | null>(null);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['engagement', 'vr-contests', 'overview'],
    queryFn: () => apiRequest<ContestsOverview>('/engagement/vr-contests/overview'),
  });
  const contestsListQuery = useEngagementList<ContestItem>('/engagement/vr-contests', {
    page: 1,
    pageSize: 100,
    search: activeTab === 'contests' ? search : '',
    filters: { status: activeTab === 'contests' ? statusFilter || undefined : undefined },
  });
  const judgesQuery = useEngagementList<JudgeItem>('/engagement/judges', {
    page: 1,
    pageSize: 100,
    enabled: contestOpen && canManage,
  });

  useEffect(() => {
    const first = contestsListQuery.data?.items[0];
    if (!contestChosen && !selectedContestId && first) setSelectedContestId(first.id);
  }, [contestsListQuery.data, contestChosen, selectedContestId]);

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setStatusFilter('');
  }, [activeTab]);

  const registrationsQuery = useEngagementList<RegistrationItem>('/engagement/vr-contests/registrations', {
    page,
    pageSize,
    search,
    filters: { contestId: selectedContestId || undefined, status: statusFilter || undefined },
    enabled: activeTab === 'registrations',
  });
  const roundsQuery = useEngagementList<RoundItem>('/engagement/vr-contests/rounds', {
    page,
    pageSize,
    search,
    filters: { contestId: selectedContestId || undefined, status: statusFilter || undefined },
    enabled: activeTab === 'rounds' || activeTab === 'voting',
  });
  const submissionsQuery = useEngagementList<SubmissionItem>('/engagement/vr-contests/submissions', {
    page,
    pageSize,
    search,
    filters: { contestId: selectedContestId || undefined, status: statusFilter || undefined },
    enabled: activeTab === 'submissions',
  });
  const votesQuery = useEngagementList<VoteItem>('/engagement/vr-contests/votes', {
    page,
    pageSize,
    search,
    filters: { contestId: selectedContestId || undefined },
    enabled: activeTab === 'voting',
  });
  const leaderboardQuery = useQuery({
    queryKey: ['engagement', 'vr-contests', 'leaderboard', selectedContestId],
    queryFn: () => apiRequest<LeaderboardData>(`/engagement/vr-contests/leaderboard?contestId=${selectedContestId}`),
    enabled: activeTab === 'leaderboard' && Boolean(selectedContestId),
  });
  const prizesQuery = useEngagementList<PrizeItem>('/engagement/vr-contests/prizes', {
    page,
    pageSize,
    search,
    filters: { contestId: selectedContestId || undefined, status: statusFilter || undefined },
    enabled: activeTab === 'prizes',
  });
  const reportsQuery = useQuery({
    queryKey: ['engagement', 'vr-contests', 'reports', selectedContestId],
    queryFn: () => apiRequest<ContestReportsData>(`/engagement/vr-contests/reports?contestId=${selectedContestId}`),
    enabled: activeTab === 'reports' && Boolean(selectedContestId),
  });

  function changeContest(id: string) {
    setContestChosen(true);
    setSelectedContestId(id);
    setPage(1);
    setAnomaly(null);
    setAnomalyError(null);
    setEligibility(null);
    setEligibilityError(null);
  }

  function openNewContest() {
    setContestEdit(null);
    setStageDraft(emptyStages());
    setPrizeDraft([
      { rank: '1', title: 'Grand Prize', prizeType: 'cash', amountMinor: '', description: '' },
      { rank: '1', title: 'Recording Deal', prizeType: 'recording_deal', amountMinor: '', description: '' },
    ]);
    setCategoriesDraft('');
    setEntryRulesDraft('');
    setJudgeDraft([]);
    setContestOpen(true);
  }

  async function openEditContest(row: ContestItem) {
    try {
      const detail = await apiRequest<{
        contest: ContestItem;
        rounds: RoundItem[];
        prizes: PrizeItem[];
        judges: Array<{ judgeId: string }>;
      }>(`/engagement/vr-contests/${row.id}`);
      setContestEdit(detail.contest);
      const rounds = [...detail.rounds].sort((a, b) => a.stageNumber - b.stageNumber);
      setStageDraft(
        (rounds.length ? rounds : DEFAULT_STAGES.map((stage, index) => ({ ...stage, stageNumber: index + 1, startsAt: null, endsAt: null }) as unknown as RoundItem)).map((round) => ({
          name: round.name,
          bracketSize: round.bracketSize ? String(round.bracketSize) : '',
          judgeWeight: String(round.judgeWeight),
          publicWeight: String(round.publicWeight),
          voteCostCoins: round.voteCostCoins,
          startsAt: toLocalInput(round.startsAt),
          endsAt: toLocalInput(round.endsAt),
        })),
      );
      setPrizeDraft(
        detail.prizes.map((prize) => ({
          rank: String(prize.rank),
          title: prize.title,
          prizeType: prize.prizeType,
          amountMinor: prize.amountMinor ?? '',
          description: prize.description ?? '',
        })),
      );
      setCategoriesDraft(detail.contest.categories.join(', '));
      setEntryRulesDraft(detail.contest.entryRules.join('\n'));
      setJudgeDraft(detail.judges.map((item) => item.judgeId));
      setContestOpen(true);
    } catch (error) {
      toast.error(describeApiError(error));
    }
  }

  function updateStage(index: number, patch: Partial<StageDraft>) {
    setStageDraft((previous) => previous.map((stage, i) => (i === index ? { ...stage, ...patch } : stage)));
  }

  function updatePrize(index: number, patch: Partial<PrizeDraft>) {
    setPrizeDraft((previous) => previous.map((prize, i) => (i === index ? { ...prize, ...patch } : prize)));
  }

  async function runAnomalyCheck() {
    if (!selectedContestId) return;
    setAnomalyBusy(true);
    setAnomalyError(null);
    try {
      setAnomaly(await apiRequest<VoteAnomalyData>(`/engagement/vr-contests/${selectedContestId}/voting/check`, { method: 'POST', body: {} }));
    } catch (error) {
      setAnomalyError(describeApiError(error));
    } finally {
      setAnomalyBusy(false);
    }
  }

  async function checkEligibility(form: FormData) {
    if (!selectedContestId) return;
    setEligibility(null);
    setEligibilityError(null);
    try {
      setEligibility(
        await apiRequest<VoteEligibilityData>(`/engagement/vr-contests/${selectedContestId}/votes/eligibility`, {
          method: 'POST',
          body: {
            roundId: String(form.get('roundId') ?? ''),
            registrationId: String(form.get('registrationId') ?? ''),
            voterUserId: String(form.get('voterUserId') ?? ''),
            reason: 'Voting eligibility check from console',
          },
        }),
      );
    } catch (error) {
      setEligibilityError(describeApiError(error));
    }
  }

  const registrationColumns: DataTableColumn<RegistrationItem>[] = [
    {
      key: 'userName',
      header: 'Contestant',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>{row.entryReference ?? 'No entry reference'} · Stage {row.stage}</small>
        </span>
      ),
    },
    { key: 'contestTitle', header: 'Contest' },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'rejectionReason', header: 'Review note', render: (row) => row.rejectionReason ?? '—' },
    { key: 'createdAt', header: 'Registered', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: RegistrationItem) => (
              <span className="ct-row-actions">
                {['submitted', 'under_review'].includes(row.status) ? (
                  <>
                    <button
                      type="button"
                      className="console-btn console-btn-primary"
                      onClick={() =>
                        setAction({
                          url: `/engagement/vr-contests/registrations/${row.id}/action`,
                          title: `Approve ${row.userName}`,
                          description: 'The entry meets the contest rules and moves to the approved list.',
                          confirmLabel: 'Approve registration',
                          body: { action: 'approve' },
                        })
                      }
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-danger"
                      onClick={() =>
                        setAction({
                          url: `/engagement/vr-contests/registrations/${row.id}/action`,
                          title: `Reject ${row.userName}`,
                          description: 'The entry is rejected with the reason on record.',
                          confirmLabel: 'Reject registration',
                          tone: 'danger',
                          body: { action: 'reject' },
                        })
                      }
                    >
                      Reject
                    </button>
                  </>
                ) : null}
                {['submitted', 'approved'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/vr-contests/registrations/${row.id}/action`,
                        title: `Qualify ${row.userName}`,
                        description: 'The contestant advances to the next stage.',
                        confirmLabel: 'Qualify registration',
                        body: { action: 'qualify' },
                      })
                    }
                  >
                    Qualify
                  </button>
                ) : null}
                {row.status !== 'disqualified' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-danger"
                    onClick={() =>
                      setAction({
                        url: `/engagement/vr-contests/registrations/${row.id}/action`,
                        title: `Disqualify ${row.userName}`,
                        description: 'The contestant leaves the contest with the reason on record.',
                        confirmLabel: 'Disqualify registration',
                        tone: 'danger',
                        body: { action: 'disqualify' },
                      })
                    }
                  >
                    Disqualify
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const roundColumns: DataTableColumn<RoundItem>[] = [
    {
      key: 'name',
      header: 'Round',
      render: (row) => (
        <span className="ov-table-main">
          <strong>Stage {row.stageNumber} · {row.name}</strong>
          <small>{row.contestTitle}{row.bracketSize ? ` · bracket ${row.bracketSize}` : ''}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'weights', header: 'Weights', render: (row) => `Judge ${row.judgeWeight}% / Public ${row.publicWeight}%` },
    { key: 'voteCostCoins', header: 'Vote cost', align: 'right', render: (row) => `${formatNumber(Number(row.voteCostCoins))} V-Coins` },
    { key: 'window', header: 'Vote window', render: (row) => (row.startsAt || row.endsAt ? `${when(row.startsAt)} → ${when(row.endsAt)}` : 'Not set') },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: RoundItem) => (
              <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit round ${row.name}`} onClick={() => setRoundEdit(row)}>Edit round</button>
            ),
          },
        ]
      : []),
  ];

  const submissionColumns: DataTableColumn<SubmissionItem>[] = [
    {
      key: 'title',
      header: 'Submission',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.contestantName} · {row.entryReference ?? 'No reference'} · {row.roundName ?? 'No round'}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'score', header: 'Score', align: 'right', render: (row) => row.score ?? '—' },
    { key: 'qualified', header: 'Qualified', render: (row) => (row.qualified === true ? 'Yes' : row.qualified === false ? 'No' : '—') },
    { key: 'mediaUrl', header: 'Media', render: (row) => row.mediaUrl ?? '—' },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: SubmissionItem) => (
              <span className="ct-row-actions">
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/engagement/vr-contests/submissions/${row.id}/action`,
                      title: `Play ${row.title}`,
                      description: row.mediaUrl ? `Playback source: ${row.mediaUrl}` : 'No media URL is set for this entry.',
                      confirmLabel: 'Load playback',
                      body: { action: 'play' },
                    })
                  }
                >
                  Play
                </button>
                <button type="button" className="console-btn console-btn-secondary" onClick={() => setScoreEdit(row)}>Score</button>
                {row.status !== 'qualified' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/vr-contests/submissions/${row.id}/action`,
                        title: `Qualify ${row.title}`,
                        description: 'The submission qualifies for the next stage.',
                        confirmLabel: 'Qualify submission',
                        body: { action: 'qualify' },
                      })
                    }
                  >
                    Qualify
                  </button>
                ) : null}
                {row.status !== 'disqualified' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-danger"
                    onClick={() =>
                      setAction({
                        url: `/engagement/vr-contests/submissions/${row.id}/action`,
                        title: `Disqualify ${row.title}`,
                        description: 'The submission leaves the contest.',
                        confirmLabel: 'Disqualify submission',
                        tone: 'danger',
                        body: { action: 'disqualify' },
                      })
                    }
                  >
                    Disqualify
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const voteColumns: DataTableColumn<VoteItem>[] = [
    {
      key: 'contestantName',
      header: 'Vote',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.contestantName}</strong>
          <small>{row.roundName} · Stage {row.stageNumber} · by {row.voterName} (@{row.voterHandle})</small>
        </span>
      ),
    },
    { key: 'voteCostCoins', header: 'Coins', align: 'right', render: (row) => `${formatNumber(Number(row.voteCostCoins))} V-Coins` },
    { key: 'weight', header: 'Weight', align: 'right', render: (row) => formatNumber(row.weight) },
    { key: 'isVerified', header: 'Verified voter', render: (row) => (row.isVerified ? 'Yes' : 'No') },
    { key: 'createdAt', header: 'Cast', render: (row) => when(row.createdAt) },
  ];

  const prizeColumns: DataTableColumn<PrizeItem>[] = [
    {
      key: 'title',
      header: 'Prize',
      render: (row) => (
        <span className="ov-table-main">
          <strong>#{row.rank} · {row.title}</strong>
          <small>{row.contestTitle} · {row.prizeType.replace(/_/g, ' ')}</small>
        </span>
      ),
    },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => (row.amountMinor ? money(row.amountMinor) : 'Non-cash') },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'awardedToName', header: 'Winner', render: (row) => row.awardedToName ?? 'Not awarded' },
    { key: 'payout', header: 'Payout', render: (row) => (row.payoutReference ? `${row.payoutReference} · ${row.payoutStatus ?? 'pending'}` : '—') },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: PrizeItem) =>
              row.prizeType === 'cash' && !row.payoutId && row.status !== 'cancelled' ? (
                <button type="button" className="console-btn console-btn-primary" onClick={() => setPayoutPrize(row)}>Create payout</button>
              ) : (
                <span>—</span>
              ),
          },
        ]
      : []),
  ];

  const contestColumns: DataTableColumn<ContestItem>[] = [
    {
      key: 'title',
      header: 'Contest',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.slug}{row.season ? ` · ${row.season}` : ''}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'prizePoolMinor', header: 'Prize pool', align: 'right', render: (row) => money(row.prizePoolMinor, row.currency) },
    { key: 'registrationCount', header: 'Registrations', align: 'right', render: (row) => formatNumber(row.registrationCount) },
    { key: 'stages', header: 'Stages', align: 'right', render: (row) => formatNumber(row.stages.length) },
    { key: 'startsAt', header: 'Starts', render: (row) => when(row.startsAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: ContestItem) => (
              <span className="ct-row-actions">
                <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit ${row.title}`} onClick={() => void openEditContest(row)}>Edit wizard</button>
                {row.status === 'draft' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/vr-contests/${row.id}/action`,
                        title: `Open ${row.title}`,
                        description: 'Registration opens and the contest becomes visible.',
                        confirmLabel: 'Open contest',
                        body: { action: 'open' },
                      })
                    }
                  >
                    Open
                  </button>
                ) : null}
                {row.status === 'open' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/vr-contests/${row.id}/action`,
                        title: `Close registration: ${row.title}`,
                        description: 'Registration closes and judging can start.',
                        confirmLabel: 'Close registration',
                        body: { action: 'close_registration' },
                      })
                    }
                  >
                    Close registration
                  </button>
                ) : null}
                {!['published', 'completed', 'cancelled'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-danger"
                    onClick={() =>
                      setAction({
                        url: `/engagement/vr-contests/${row.id}/action`,
                        title: `Cancel ${row.title}`,
                        description: 'The contest is cancelled and cannot publish a leaderboard.',
                        confirmLabel: 'Cancel contest',
                        tone: 'danger',
                        body: { action: 'cancel' },
                      })
                    }
                  >
                    Cancel
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const leaderboardColumns: DataTableColumn<LeaderboardData['items'][number]>[] = [
    { key: 'rank', header: 'Rank', align: 'right', render: (row) => `#${row.rank}` },
    {
      key: 'contestantName',
      header: 'Contestant',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.contestantName}</strong>
          <small>{row.entryReference ?? 'No reference'} · Stage {row.stage}</small>
        </span>
      ),
    },
    { key: 'score', header: 'Score', align: 'right' },
    { key: 'votes', header: 'Public votes', align: 'right', render: (row) => formatNumber(row.votes) },
    { key: 'voteWeight', header: 'Vote weight', align: 'right', render: (row) => formatNumber(row.voteWeight) },
    { key: 'registrationStatus', header: 'Status', render: (row) => <ContentStatusBadge status={row.registrationStatus} /> },
  ];

  function refreshActive() {
    if (activeTab === 'leaderboard') void leaderboardQuery.refetch();
    else if (activeTab === 'reports') void reportsQuery.refetch();
    else if (activeTab === 'registrations') void registrationsQuery.refetch();
    else if (activeTab === 'rounds') void roundsQuery.refetch();
    else if (activeTab === 'submissions') void submissionsQuery.refetch();
    else if (activeTab === 'voting') void votesQuery.refetch();
    else if (activeTab === 'prizes') void prizesQuery.refetch();
    else void contestsListQuery.refetch();
  }
  const overview = overviewQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#ec4899' } as CSSProperties}>
      <PageHead
        eyebrow="Engagement · VR Contests"
        title="VR Contests"
        subtitle="Contests, registrations, rounds, submissions, voting, leaderboard, prizes and reports."
        actions={
          <>
            {canManage && activeTab === 'contests' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={openNewContest}>
                New contest
              </button>
            ) : null}
            <button type="button" className="console-btn console-btn-secondary" onClick={refreshActive}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />
      <PeopleTabs basePath="/engagement/vr-contests" tabs={TABS} />

      {overviewQuery.isLoading ? (
        <OverviewLoading label="Loading contest overview…" />
      ) : overviewQuery.isError ? (
        <OverviewError message={describeApiError(overviewQuery.error)} onRetry={() => void overviewQuery.refetch()} />
      ) : overview ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="Contests" value={formatNumber(overview.kpis.contests)} hint={`${overview.kpis.openContests} open`} icon={Trophy} color="#ec4899" />
          <PeopleKpi label="Registrations" value={formatNumber(overview.kpis.registrations)} icon={Trophy} color="#8b5cf6" />
          <PeopleKpi label="Submissions" value={formatNumber(overview.kpis.submissions)} hint={`${formatNumber(overview.kpis.votes)} public votes`} icon={BarChart3} color="#0ea5e9" />
          <PeopleKpi label="Prizes" value={formatNumber(overview.kpis.prizes)} hint={`${overview.kpis.judges} judges · ${overview.kpis.openConflicts} open conflicts`} icon={Award} color="#f59e0b" />
        </div>
      ) : null}

      {activeTab !== 'contests' ? (
        <FilterBar
          onSubmit={() => { setSearch(searchDraft); setPage(1); }}
          onReset={() => { setSearchDraft(''); setSearch(''); setStatusFilter(''); setPage(1); }}
        >
          <label className="ct-field">
            <span>Contest</span>
            <select value={selectedContestId} onChange={(event) => changeContest(event.target.value)}>
              <option value="">All contests</option>
              {(contestsListQuery.data?.items ?? []).map((contest) => <option key={contest.id} value={contest.id}>{contest.title}</option>)}
            </select>
          </label>
          {activeTab !== 'reports' ? (
            <>
              <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Contestant, round, title or reference" /></label>
              {['registrations', 'rounds', 'submissions', 'prizes'].includes(activeTab) ? (
                <label className="ct-field">
                  <span>Status</span>
                  <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                    <option value="">All statuses</option>
                    {(activeTab === 'registrations'
                      ? ['submitted', 'under_review', 'approved', 'rejected', 'qualified', 'disqualified']
                      : activeTab === 'rounds'
                        ? ['upcoming', 'open', 'voting', 'judging', 'closed', 'published']
                        : activeTab === 'submissions'
                          ? ['submitted', 'in_review', 'scored', 'qualified', 'disqualified']
                          : ['planned', 'awarded', 'paid', 'cancelled']
                    ).map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
                  </select>
                </label>
              ) : null}
            </>
          ) : null}
        </FilterBar>
      ) : null}

      {activeTab === 'contests' ? (
        <>
          <FilterBar
            onSubmit={() => { setSearch(searchDraft); setPage(1); }}
            onReset={() => { setSearchDraft(''); setSearch(''); setStatusFilter(''); setPage(1); }}
          >
            <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Contest title, slug or season" /></label>
            <label className="ct-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                <option value="">All statuses</option>
                {['draft', 'open', 'voting', 'judging', 'published', 'completed', 'cancelled'].map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </label>
          </FilterBar>
          <DataTable
            columns={contestColumns}
            rows={contestsListQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={contestsListQuery.isLoading || contestsListQuery.isFetching}
            error={contestsListQuery.isError ? describeApiError(contestsListQuery.error) : null}
            onRetry={() => void contestsListQuery.refetch()}
            emptyTitle="No contests"
            caption="VR contests"
          />
        </>
      ) : null}

      {activeTab === 'registrations' ? (
        <>
          <DataTable
            columns={registrationColumns}
            rows={registrationsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={registrationsQuery.isLoading || registrationsQuery.isFetching}
            error={registrationsQuery.isError ? describeApiError(registrationsQuery.error) : null}
            onRetry={() => void registrationsQuery.refetch()}
            emptyTitle="No registrations"
            caption="Contest registrations"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(registrationsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="registrations" />
        </>
      ) : null}

      {activeTab === 'rounds' ? (
        <>
          <DataTable
            columns={roundColumns}
            rows={roundsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={roundsQuery.isLoading || roundsQuery.isFetching}
            error={roundsQuery.isError ? describeApiError(roundsQuery.error) : null}
            onRetry={() => void roundsQuery.refetch()}
            emptyTitle="No rounds"
            caption="Contest rounds"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(roundsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="rounds" />
        </>
      ) : null}

      {activeTab === 'submissions' ? (
        <>
          <DataTable
            columns={submissionColumns}
            rows={submissionsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={submissionsQuery.isLoading || submissionsQuery.isFetching}
            error={submissionsQuery.isError ? describeApiError(submissionsQuery.error) : null}
            onRetry={() => void submissionsQuery.refetch()}
            emptyTitle="No submissions"
            caption="Contest submissions"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(submissionsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="submissions" />
        </>
      ) : null}

      {activeTab === 'voting' ? (
        <>
          <ContentCard
            title="Voting anomaly check"
            subtitle="Checks duplicate votes, unverified voters and votes cast outside a round vote window."
            actions={
              <button type="button" className="console-btn console-btn-primary" onClick={() => void runAnomalyCheck()} disabled={!selectedContestId || anomalyBusy}>
                {anomalyBusy ? 'Checking…' : 'Run anomaly check'}
              </button>
            }
          >
            {anomalyError ? <p className="ov-inline-error" role="alert">{anomalyError}</p> : null}
            {anomaly ? (
              <div className="ov-kpi-grid">
                <PeopleKpi label="Total votes" value={formatNumber(anomaly.totalVotes)} hint={`Checked ${when(anomaly.checkedAt)}`} color={anomaly.ok ? '#0b815a' : '#dc2626'} />
                <PeopleKpi label="Duplicate votes" value={formatNumber(anomaly.anomalies.duplicates.length)} color="#dc2626" />
                <PeopleKpi label="Unverified voters" value={formatNumber(anomaly.anomalies.unverified.length)} color="#f59e0b" />
                <PeopleKpi label="Outside vote window" value={formatNumber(anomaly.anomalies.outsideWindow.length)} color="#8b5cf6" />
              </div>
            ) : (
              <p className="ct-empty">Select a contest and run the check to review voting anomalies and vote windows.</p>
            )}
            {anomaly ? (
              <DataTable
                columns={[
                  { key: 'stageNumber', header: 'Stage', align: 'right' },
                  { key: 'name', header: 'Round' },
                  { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                  { key: 'startsAt', header: 'Vote opens', render: (row) => when(row.startsAt) },
                  { key: 'endsAt', header: 'Vote closes', render: (row) => when(row.endsAt) },
                ]}
                rows={anomaly.voteWindows}
                rowKey={(row) => row.roundId}
                density="compact"
                emptyTitle="No vote windows"
                caption="Vote windows"
              />
            ) : null}
          </ContentCard>

          <ContentCard title="Vote eligibility check" subtitle="Test the one-vote-per-contestant-per-stage rule, account verification, vote window and V-Coin balance.">
            <form
              className="ct-form-grid"
              onSubmit={(event) => {
                event.preventDefault();
                void checkEligibility(new FormData(event.currentTarget));
              }}
            >
              <label className="ct-field"><span>Round ID</span><input name="roundId" required placeholder="Round UUID" /></label>
              <label className="ct-field"><span>Registration ID</span><input name="registrationId" required placeholder="Registration UUID" /></label>
              <label className="ct-field"><span>Voter user ID</span><input name="voterUserId" required placeholder="User UUID" /></label>
              <div className="ct-field"><span>&nbsp;</span><button type="submit" className="console-btn console-btn-secondary" disabled={!selectedContestId}>Check eligibility</button></div>
            </form>
            {eligibilityError ? <p className="ov-inline-error" role="alert">{eligibilityError}</p> : null}
            {eligibility ? (
              <p className={eligibility.allowed ? 'pp-dialog-copy' : 'ov-inline-error'} role="status">
                {eligibility.allowed ? 'Allowed' : 'Blocked'} · {eligibility.message} {eligibility.voteCostCoins ? `Vote cost: ${formatNumber(Number(eligibility.voteCostCoins))} V-Coins.` : ''}
              </p>
            ) : null}
          </ContentCard>

          <DataTable
            columns={voteColumns}
            rows={votesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={votesQuery.isLoading || votesQuery.isFetching}
            error={votesQuery.isError ? describeApiError(votesQuery.error) : null}
            onRetry={() => void votesQuery.refetch()}
            emptyTitle="No votes"
            caption="Contest votes"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(votesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="votes" />
        </>
      ) : null}

      {activeTab === 'leaderboard' ? (
        leaderboardQuery.isLoading ? (
          <OverviewLoading label="Loading leaderboard…" />
        ) : leaderboardQuery.isError ? (
          <OverviewError message={describeApiError(leaderboardQuery.error)} onRetry={() => void leaderboardQuery.refetch()} />
        ) : leaderboardQuery.data ? (
          <ContentCard
            title={`Leaderboard · ${leaderboardQuery.data.contestTitle}`}
            subtitle={leaderboardQuery.data.published ? 'Published to the mobile app' : 'Draft leaderboard. Publish after score checks.'}
            actions={
              <span className="ct-row-actions">
                <ContentStatusBadge status={leaderboardQuery.data.published ? 'published' : 'draft'} />
                {canManage && !leaderboardQuery.data.published ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/vr-contests/${leaderboardQuery.data?.contestId}/leaderboard/publish`,
                        title: 'Publish leaderboard',
                        description: 'The contest status becomes published and the leaderboard shows in the mobile app.',
                        confirmLabel: 'Publish leaderboard',
                        body: {},
                      })
                    }
                  >
                    Publish leaderboard
                  </button>
                ) : null}
              </span>
            }
          >
            <DataTable
              columns={leaderboardColumns}
              rows={leaderboardQuery.data.items}
              rowKey={(row) => row.registrationId}
              density="compact"
              emptyTitle="No ranked entries"
              caption="Contest leaderboard"
            />
          </ContentCard>
        ) : (
          <p className="ct-empty">Select a contest to view the leaderboard.</p>
        )
      ) : null}

      {activeTab === 'prizes' ? (
        <>
          <DataTable
            columns={prizeColumns}
            rows={prizesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={prizesQuery.isLoading || prizesQuery.isFetching}
            error={prizesQuery.isError ? describeApiError(prizesQuery.error) : null}
            onRetry={() => void prizesQuery.refetch()}
            emptyTitle="No prizes"
            caption="Contest prizes"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(prizesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="prizes" />
        </>
      ) : null}

      {activeTab === 'reports' ? (
        reportsQuery.isLoading ? (
          <OverviewLoading label="Loading contest report…" />
        ) : reportsQuery.isError ? (
          <OverviewError message={describeApiError(reportsQuery.error)} onRetry={() => void reportsQuery.refetch()} />
        ) : reportsQuery.data ? (
          <>
            <div className="ov-kpi-grid">
              <PeopleKpi label="Registrations" value={formatNumber(reportsQuery.data.kpis.registrations)} hint={`${reportsQuery.data.kpis.approved} approved · ${reportsQuery.data.kpis.qualified} qualified`} color="#ec4899" />
              <PeopleKpi label="Submissions" value={formatNumber(reportsQuery.data.kpis.submissions)} hint={`${reportsQuery.data.kpis.scoredSubmissions} scored · ${reportsQuery.data.kpis.qualifiedSubmissions} qualified`} color="#0ea5e9" />
              <PeopleKpi label="Public votes" value={formatNumber(reportsQuery.data.kpis.votes)} hint={`${reportsQuery.data.kpis.verifiedVotes} verified`} color="#8b5cf6" />
              <PeopleKpi label="Prize pool" value={money(reportsQuery.data.kpis.prizePoolMinor, reportsQuery.data.kpis.currency)} hint={`${reportsQuery.data.kpis.prizes} prizes`} color="#f59e0b" />
            </div>
            <ContentCard title={`Contest report · ${reportsQuery.data.contestTitle}`} subtitle={`Status ${reportsQuery.data.status} · generated ${when(reportsQuery.data.generatedAt)}`}>
              <div className="ov-kpi-grid">
                <PeopleKpi label="Rounds" value={`${reportsQuery.data.kpis.openRounds} / ${reportsQuery.data.kpis.rounds}`} hint="Open / total" color="#0ea5e9" />
                <PeopleKpi label="Judges" value={formatNumber(reportsQuery.data.kpis.judges)} hint={`${reportsQuery.data.kpis.assignments} assignments`} color="#8b5cf6" />
                <PeopleKpi label="Submitted scores" value={formatNumber(reportsQuery.data.kpis.submittedScores)} hint={`${reportsQuery.data.kpis.openConflicts} open conflicts`} color="#f59e0b" />
                <PeopleKpi label="Rejected / disqualified" value={`${reportsQuery.data.kpis.rejected} / ${reportsQuery.data.kpis.disqualified}`} color="#dc2626" />
              </div>
              <DataTable
                columns={[
                  { key: 'stageNumber', header: 'Stage', align: 'right' },
                  { key: 'roundName', header: 'Round' },
                  { key: 'votes', header: 'Votes', align: 'right', render: (row) => formatNumber(row.votes) },
                  { key: 'verified', header: 'Verified', align: 'right', render: (row) => formatNumber(row.verified) },
                ]}
                rows={reportsQuery.data.votesByRound}
                rowKey={(row) => String(row.stageNumber)}
                density="compact"
                emptyTitle="No round vote data"
                caption="Votes by round"
              />
              <DataTable
                columns={[
                  { key: 'prizeType', header: 'Prize type', render: (row) => row.prizeType.replace(/_/g, ' ') },
                  { key: 'count', header: 'Count', align: 'right', render: (row) => formatNumber(row.count) },
                  { key: 'amountMinor', header: 'Cash value', align: 'right', render: (row) => money(row.amountMinor, reportsQuery.data?.kpis.currency) },
                ]}
                rows={reportsQuery.data.prizesByType}
                rowKey={(row) => row.prizeType}
                density="compact"
                emptyTitle="No prize data"
                caption="Prizes by type"
              />
            </ContentCard>
          </>
        ) : (
          <p className="ct-empty">Select a contest to view its report.</p>
        )
      ) : null}

      <ActionDialog
        open={Boolean(action)}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.tone}
        requireStepUp={Boolean(action?.stepUp)}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!action) return;
          await actionMutation.mutateAsync({
            url: action.url,
            method: action.method ?? 'POST',
            body: { ...(action.body ?? {}), reason: reason ?? 'Action from console' },
            stepUpToken,
          });
          setAction(null);
        }}
      />

      <FormDialog
        open={contestOpen}
        wide
        title={contestEdit ? `Edit ${contestEdit.title}` : 'New contest wizard'}
        description="Basic info, eight stages with dates, brackets, weights, categories, entry rules, prizes and judges."
        onClose={() => setContestOpen(false)}
        onSubmit={async (form) => {
          const stages = stageDraft.map((stage, index) => ({
            stageNumber: index + 1,
            name: stage.name,
            bracketSize: stage.bracketSize ? Number(stage.bracketSize) : undefined,
            judgeWeight: Number(stage.judgeWeight),
            publicWeight: Number(stage.publicWeight),
            voteCostCoins: stage.voteCostCoins || '0',
            startsAt: toIso(stage.startsAt),
            endsAt: toIso(stage.endsAt),
          }));
          const prizes = prizeDraft
            .filter((prize) => prize.title.trim().length >= 2)
            .map((prize) => ({
              rank: Number(prize.rank || '1'),
              title: prize.title.trim(),
              prizeType: prize.prizeType,
              amountMinor: prize.amountMinor ? String(prize.amountMinor) : undefined,
              description: prize.description.trim() || undefined,
            }));
          const body: Record<string, unknown> = {
            title: String(form.get('title') ?? ''),
            season: String(form.get('season') ?? '') || undefined,
            description: String(form.get('description') ?? '') || undefined,
            prizePoolMinor: String(form.get('prizePoolMinor') ?? '0'),
            prizeDescription: String(form.get('prizeDescription') ?? '') || undefined,
            currency: String(form.get('currency') ?? 'NGN').toUpperCase(),
            status: String(form.get('status') ?? 'draft'),
            rules: String(form.get('rules') ?? '') || undefined,
            categories: categoriesDraft.split(',').map((item) => item.trim()).filter(Boolean),
            entryRules: entryRulesDraft.split('\n').map((item) => item.trim()).filter(Boolean),
            stages,
            prizes,
            judgeIds: judgeDraft,
            reason: String(form.get('reason') ?? ''),
          };
          const startsAt = toIso(String(form.get('startsAt') ?? ''));
          const endsAt = toIso(String(form.get('endsAt') ?? ''));
          if (startsAt) body.startsAt = startsAt;
          if (endsAt) body.endsAt = endsAt;
          if (contestEdit) {
            await actionMutation.mutateAsync({ url: `/engagement/vr-contests/${contestEdit.id}`, method: 'PATCH', body });
          } else {
            const slug = String(form.get('slug') ?? '').trim();
            if (slug) body.slug = slug;
            await actionMutation.mutateAsync({ url: '/engagement/vr-contests', body });
          }
          setContestOpen(false);
        }}
      >
        <label className="ct-field"><span>Title</span><input name="title" defaultValue={contestEdit?.title ?? ''} required minLength={3} /></label>
        {!contestEdit ? <label className="ct-field"><span>Slug (optional)</span><input name="slug" placeholder="vr-music-contest-season-2" /></label> : null}
        <label className="ct-field"><span>Season</span><input name="season" defaultValue={contestEdit?.season ?? ''} placeholder="Season 2" /></label>
        <label className="ct-field"><span>Description</span><textarea name="description" rows={2} defaultValue={contestEdit?.description ?? ''} /></label>
        <label className="ct-field"><span>Prize pool (minor units, e.g. kobo)</span><input name="prizePoolMinor" type="number" min={0} defaultValue={contestEdit?.prizePoolMinor ?? '0'} required /></label>
        <label className="ct-field"><span>Prize description</span><input name="prizeDescription" defaultValue={contestEdit?.prizeDescription ?? ''} placeholder="₦10,000,000 plus a recording deal" /></label>
        <label className="ct-field"><span>Currency</span><input name="currency" defaultValue={contestEdit?.currency ?? 'NGN'} maxLength={3} /></label>
        <label className="ct-field"><span>Status</span><select name="status" defaultValue={contestEdit?.status ?? 'draft'}>{['draft', 'open', 'voting', 'judging', 'published', 'completed', 'cancelled'].map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="ct-field"><span>Starts at</span><input name="startsAt" type="datetime-local" defaultValue={toLocalInput(contestEdit?.startsAt ?? null)} /></label>
        <label className="ct-field"><span>Ends at</span><input name="endsAt" type="datetime-local" defaultValue={toLocalInput(contestEdit?.endsAt ?? null)} /></label>
        <label className="ct-field"><span>Categories (comma separated)</span><input value={categoriesDraft} onChange={(event) => setCategoriesDraft(event.target.value)} placeholder="Afrobeats, Gospel, R&B" /></label>
        <label className="ct-field"><span>Entry rules (one per line)</span><textarea rows={3} value={entryRulesDraft} onChange={(event) => setEntryRulesDraft(event.target.value)} placeholder="Original song only&#10;One entry per artist" /></label>
        <label className="ct-field"><span>Additional rules</span><textarea name="rules" rows={2} defaultValue={contestEdit?.rules ?? ''} /></label>

        <div className="ct-field">
          <span>Stages, brackets, weights and dates</span>
          {stageDraft.map((stage, index) => (
            <div key={index} style={{ display: 'grid', gridTemplateColumns: '1.4fr 0.8fr 0.7fr 0.7fr 0.8fr 1fr 1fr', gap: 6, alignItems: 'center', marginBottom: 6 }}>
              <input aria-label={`Stage ${index + 1} name`} value={stage.name} onChange={(event) => updateStage(index, { name: event.target.value })} placeholder={`Stage ${index + 1}`} required />
              <input aria-label={`Stage ${index + 1} bracket`} type="number" min={1} value={stage.bracketSize} onChange={(event) => updateStage(index, { bracketSize: event.target.value })} placeholder="Bracket" />
              <input aria-label={`Stage ${index + 1} judge weight`} type="number" min={0} max={100} value={stage.judgeWeight} onChange={(event) => updateStage(index, { judgeWeight: event.target.value })} placeholder="Judge %" required />
              <input aria-label={`Stage ${index + 1} public weight`} type="number" min={0} max={100} value={stage.publicWeight} onChange={(event) => updateStage(index, { publicWeight: event.target.value })} placeholder="Public %" required />
              <input aria-label={`Stage ${index + 1} vote cost`} type="number" min={0} value={stage.voteCostCoins} onChange={(event) => updateStage(index, { voteCostCoins: event.target.value })} placeholder="Votes" />
              <input aria-label={`Stage ${index + 1} starts at`} type="datetime-local" value={stage.startsAt} onChange={(event) => updateStage(index, { startsAt: event.target.value })} />
              <input aria-label={`Stage ${index + 1} ends at`} type="datetime-local" value={stage.endsAt} onChange={(event) => updateStage(index, { endsAt: event.target.value })} />
            </div>
          ))}
        </div>

        <div className="ct-field">
          <span>Prizes</span>
          {prizeDraft.map((prize, index) => (
            <div key={index} style={{ display: 'grid', gridTemplateColumns: '0.6fr 1.4fr 1fr 1fr 1.4fr auto', gap: 6, alignItems: 'center', marginBottom: 6 }}>
              <input aria-label={`Prize ${index + 1} rank`} type="number" min={1} value={prize.rank} onChange={(event) => updatePrize(index, { rank: event.target.value })} placeholder="Rank" />
              <input aria-label={`Prize ${index + 1} title`} value={prize.title} onChange={(event) => updatePrize(index, { title: event.target.value })} placeholder="Prize title" />
              <select aria-label={`Prize ${index + 1} type`} value={prize.prizeType} onChange={(event) => updatePrize(index, { prizeType: event.target.value })}>
                <option value="cash">Cash</option>
                <option value="recording_deal">Recording deal</option>
                <option value="other">Other</option>
              </select>
              <input aria-label={`Prize ${index + 1} amount`} type="number" min={0} value={prize.amountMinor} onChange={(event) => updatePrize(index, { amountMinor: event.target.value })} placeholder="Minor units" disabled={prize.prizeType !== 'cash'} />
              <input aria-label={`Prize ${index + 1} description`} value={prize.description} onChange={(event) => updatePrize(index, { description: event.target.value })} placeholder="Description" />
              <button type="button" className="console-btn console-btn-secondary" aria-label={`Remove prize ${index + 1}`} onClick={() => setPrizeDraft((previous) => previous.filter((_, i) => i !== index))}>Remove</button>
            </div>
          ))}
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setPrizeDraft((previous) => [...previous, { rank: String(previous.length + 1), title: '', prizeType: 'cash', amountMinor: '', description: '' }])}>Add prize</button>
        </div>

        <div className="ct-field">
          <span>Judges</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {(judgesQuery.data?.items ?? []).map((judge) => (
              <label key={judge.id} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  value={judge.id}
                  checked={judgeDraft.includes(judge.id)}
                  onChange={(event) =>
                    setJudgeDraft((previous) =>
                      event.target.checked ? [...previous, judge.id] : previous.filter((id) => id !== judge.id),
                    )
                  }
                />
                {judge.fullName}
              </label>
            ))}
          </div>
          <small>Judges with an open conflict for this contest are blocked by the API.</small>
        </div>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={Boolean(roundEdit)}
        title={roundEdit ? `Edit ${roundEdit.name}` : 'Edit round'}
        description="Change round status, weights, vote cost and vote window. Weights must add up to 100."
        onClose={() => setRoundEdit(null)}
        onSubmit={async (form) => {
          if (!roundEdit) return;
          const body: Record<string, unknown> = {
            status: String(form.get('status') ?? roundEdit.status),
            judgeWeight: Number(form.get('judgeWeight') ?? roundEdit.judgeWeight),
            publicWeight: Number(form.get('publicWeight') ?? roundEdit.publicWeight),
            voteCostCoins: String(form.get('voteCostCoins') ?? roundEdit.voteCostCoins),
            reason: String(form.get('reason') ?? ''),
          };
          const startsAt = toIso(String(form.get('startsAt') ?? ''));
          const endsAt = toIso(String(form.get('endsAt') ?? ''));
          if (startsAt) body.startsAt = startsAt;
          if (endsAt) body.endsAt = endsAt;
          await actionMutation.mutateAsync({ url: `/engagement/vr-contests/rounds/${roundEdit.id}`, method: 'PATCH', body });
          setRoundEdit(null);
        }}
      >
        <label className="ct-field"><span>Status</span><select name="status" defaultValue={roundEdit?.status ?? 'upcoming'}>{['upcoming', 'open', 'voting', 'judging', 'closed', 'published'].map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="ct-field"><span>Judge weight (%)</span><input name="judgeWeight" type="number" min={0} max={100} defaultValue={roundEdit?.judgeWeight ?? 100} required /></label>
        <label className="ct-field"><span>Public weight (%)</span><input name="publicWeight" type="number" min={0} max={100} defaultValue={roundEdit?.publicWeight ?? 0} required /></label>
        <label className="ct-field"><span>Vote cost (V-Coins)</span><input name="voteCostCoins" type="number" min={0} defaultValue={roundEdit?.voteCostCoins ?? '0'} required /></label>
        <label className="ct-field"><span>Vote opens</span><input name="startsAt" type="datetime-local" defaultValue={toLocalInput(roundEdit?.startsAt ?? null)} /></label>
        <label className="ct-field"><span>Vote closes</span><input name="endsAt" type="datetime-local" defaultValue={toLocalInput(roundEdit?.endsAt ?? null)} /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={Boolean(scoreEdit)}
        title={scoreEdit ? `Score ${scoreEdit.title}` : 'Score submission'}
        description="Enter a score from 0 to 100. The submission moves to scored."
        onClose={() => setScoreEdit(null)}
        onSubmit={async (form) => {
          if (!scoreEdit) return;
          await actionMutation.mutateAsync({
            url: `/engagement/vr-contests/submissions/${scoreEdit.id}/action`,
            body: { action: 'score', score: Number(form.get('score') ?? 0), reason: String(form.get('reason') ?? '') },
          });
          setScoreEdit(null);
        }}
      >
        <label className="ct-field"><span>Score (0–100)</span><input name="score" type="number" min={0} max={100} step="0.01" defaultValue={scoreEdit?.score ?? '80'} required /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={Boolean(payoutPrize)}
        requireStepUp
        title={payoutPrize ? `Create payout: ${payoutPrize.title}` : 'Create prize payout'}
        description="Creates a pending creator payout for a cash prize. The People team can then approve and pay it."
        confirmLabel="Create prize payout"
        onClose={() => setPayoutPrize(null)}
        onSubmit={async (form, options) => {
          if (!payoutPrize) return;
          const registrationId = String(form.get('registrationId') ?? '').trim();
          await actionMutation.mutateAsync({
            url: `/engagement/vr-contests/prizes/${payoutPrize.id}/payout`,
            body: {
              ...(registrationId ? { registrationId } : {}),
              reason: String(form.get('reason') ?? ''),
            },
            stepUpToken: options.stepUpToken,
          });
          setPayoutPrize(null);
        }}
      >
        <label className="ct-field">
          <span>Winning registration ID (optional if already awarded)</span>
          <input name="registrationId" defaultValue={payoutPrize?.awardedToRegistrationId ?? ''} placeholder="Registration UUID" />
        </label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
