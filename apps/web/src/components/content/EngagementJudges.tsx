'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Download, Gavel, RefreshCw, Scale, ShieldAlert, Star } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentStatusBadge, money, when } from './ContentUi';
import {
  totalOf,
  useEngagementAction,
  useEngagementList,
  type ActionState,
  type AssignmentItem,
  type ConflictItem,
  type ContestItem,
  type JudgeExportData,
  type JudgeItem,
  type JudgesOverview,
  type RoundItem,
  type ScoreItem,
} from './EngagementUi';

const TABS = [
  { key: 'judges', label: 'Judges' },
  { key: 'assignments', label: 'Assignments' },
  { key: 'scores', label: 'Scores' },
  { key: 'conflicts', label: 'Conflicts' },
] as const;

const JUDGE_STATUSES = ['invited', 'active', 'suspended', 'removed'];
const ASSIGNMENT_STATUSES = ['assigned', 'in_progress', 'completed', 'removed'];
const SCORE_STATUSES = ['draft', 'submitted', 'locked'];
const CONFLICT_STATUSES = ['open', 'resolved', 'dismissed'];

export default function EngagementJudges() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('engagement.judges.manage');
  const actionMutation = useEngagementAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [judgeEdit, setJudgeEdit] = useState<JudgeItem | null>(null);
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [assignmentContestId, setAssignmentContestId] = useState('');
  const [assignmentRoundId, setAssignmentRoundId] = useState('');
  const [exportBusy, setExportBusy] = useState(false);

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setStatusFilter('');
  }, [activeTab]);

  const overviewQuery = useQuery({
    queryKey: ['engagement', 'judges', 'overview'],
    queryFn: () => apiRequest<JudgesOverview>('/engagement/judges/overview'),
  });
  const judgesQuery = useEngagementList<JudgeItem>('/engagement/judges', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'judges' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'judges' || assignmentOpen || conflictOpen || Boolean(judgeEdit),
  });
  const assignmentsQuery = useEngagementList<AssignmentItem>('/engagement/judges/assignments', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'assignments' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'assignments',
  });
  const scoresQuery = useEngagementList<ScoreItem>('/engagement/judges/scores', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'scores' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'scores',
  });
  const conflictsQuery = useEngagementList<ConflictItem>('/engagement/judges/conflicts', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'conflicts' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'conflicts',
  });
  const contestsQuery = useEngagementList<ContestItem>('/engagement/vr-contests', {
    page: 1,
    pageSize: 100,
    enabled: assignmentOpen || conflictOpen,
  });
  const roundsQuery = useEngagementList<RoundItem>('/engagement/vr-contests/rounds', {
    page: 1,
    pageSize: 100,
    filters: { contestId: assignmentContestId || undefined },
    enabled: assignmentOpen && Boolean(assignmentContestId),
  });

  function openAssignment() {
    setAssignmentContestId('');
    setAssignmentRoundId('');
    setAssignmentOpen(true);
  }

  function closeAssignment() {
    setAssignmentOpen(false);
    setAssignmentContestId('');
    setAssignmentRoundId('');
  }

  async function downloadExport() {
    setExportBusy(true);
    try {
      const data = await apiRequest<JudgeExportData>('/engagement/judges/export');
      const blob = new Blob([data.csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = data.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${data.count} judges`);
    } catch (error) {
      toast.error(describeApiError(error));
    } finally {
      setExportBusy(false);
    }
  }

  const judgeColumns: DataTableColumn<JudgeItem>[] = [
    {
      key: 'fullName',
      header: 'Judge',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.fullName}</strong>
          <small>{row.email ?? 'No email'} · {row.expertise ?? 'No expertise listed'}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'assignedCount', header: 'Assignments', align: 'right', render: (row) => formatNumber(row.assignedCount) },
    { key: 'completedAssignments', header: 'Completed', align: 'right', render: (row) => formatNumber(row.completedAssignments) },
    { key: 'averageScore', header: 'Average score', align: 'right', render: (row) => row.averageScore ?? '—' },
    { key: 'openConflicts', header: 'Open conflicts', align: 'right', render: (row) => formatNumber(row.openConflicts) },
    { key: 'compensationMinor', header: 'Compensation', align: 'right', render: (row) => money(row.compensationMinor) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <span className="ct-row-actions">
          <Link href={`/finance/withdrawals?search=${encodeURIComponent(row.fullName)}`} className="console-btn console-btn-secondary">
            Withdrawals
          </Link>
          {canManage ? (
            <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit ${row.fullName}`} onClick={() => setJudgeEdit(row)}>Edit</button>
          ) : null}
        </span>
      ),
    },
  ];

  const assignmentColumns: DataTableColumn<AssignmentItem>[] = [
    {
      key: 'judgeName',
      header: 'Assignment',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.judgeName} · {row.contestTitle}</strong>
          <small>{row.roundName ?? 'Whole contest'} · {row.category ?? 'general'}{row.judgeEmail ? ` · ${row.judgeEmail}` : ''}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'dueAt', header: 'Due', render: (row) => when(row.dueAt) },
    { key: 'completedAt', header: 'Completed', render: (row) => when(row.completedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: AssignmentItem) =>
              row.status !== 'removed' ? (
                <button
                  type="button"
                  className="console-btn console-btn-danger"
                  onClick={() =>
                    setAction({
                      url: `/engagement/judges/assignments/${row.id}/remove`,
                      title: `Remove ${row.judgeName} from ${row.contestTitle}`,
                      description: 'The assignment is removed and the judge can no longer score it.',
                      confirmLabel: 'Remove assignment',
                      tone: 'danger',
                      body: {},
                    })
                  }
                >
                  Remove
                </button>
              ) : (
                <span>—</span>
              ),
          },
        ]
      : []),
  ];

  const scoreColumns: DataTableColumn<ScoreItem>[] = [
    {
      key: 'judgeName',
      header: 'Score',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.judgeName} → {row.contestantName}</strong>
          <small>{row.contestTitle} · {row.roundName ?? 'No round'}{row.submissionTitle ? ` · ${row.submissionTitle}` : ''}</small>
        </span>
      ),
    },
    { key: 'totalScore', header: 'Total score', align: 'right', render: (row) => row.totalScore ?? '—' },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'isOverdue', header: 'Overdue', render: (row) => (row.isOverdue ? 'Yes' : 'No') },
    { key: 'submittedAt', header: 'Submitted', render: (row) => when(row.submittedAt) },
    { key: 'lockedAt', header: 'Locked', render: (row) => when(row.lockedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: ScoreItem) => (
              <span className="ct-row-actions">
                {row.status === 'submitted' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/judges/scores/${row.id}/audit`,
                        title: `Lock score: ${row.judgeName} → ${row.contestantName}`,
                        description: 'The submitted score is locked against further edits.',
                        confirmLabel: 'Lock score',
                        body: { action: 'lock' },
                      })
                    }
                  >
                    Lock
                  </button>
                ) : null}
                {row.status === 'locked' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/judges/scores/${row.id}/audit`,
                        title: `Unlock score: ${row.judgeName} → ${row.contestantName}`,
                        description: 'The score returns to submitted for correction.',
                        confirmLabel: 'Unlock score',
                        body: { action: 'unlock' },
                      })
                    }
                  >
                    Unlock
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const conflictColumns: DataTableColumn<ConflictItem>[] = [
    {
      key: 'judgeName',
      header: 'Conflict',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.judgeName} · {row.contestTitle ?? 'General conflict'}</strong>
          <small>{row.contestantName ? `Contestant ${row.contestantName}` : 'Contest level'}{row.submissionTitle ? ` · ${row.submissionTitle}` : ''} · {row.reason}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Flagged', render: (row) => when(row.createdAt) },
    { key: 'resolvedAt', header: 'Resolved', render: (row) => when(row.resolvedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: ConflictItem) =>
              row.status === 'open' ? (
                <span className="ct-row-actions">
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/judges/conflicts/${row.id}/resolve`,
                        title: `Resolve conflict: ${row.judgeName}`,
                        description: 'The conflict is resolved and the judge can be assigned after this.',
                        confirmLabel: 'Resolve conflict',
                        body: { action: 'resolve' },
                      })
                    }
                  >
                    Resolve
                  </button>
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/judges/conflicts/${row.id}/resolve`,
                        title: `Dismiss conflict: ${row.judgeName}`,
                        description: 'The conflict is dismissed as not valid.',
                        confirmLabel: 'Dismiss conflict',
                        body: { action: 'dismiss' },
                      })
                    }
                  >
                    Dismiss
                  </button>
                </span>
              ) : (
                <span>—</span>
              ),
          },
        ]
      : []),
  ];

  const overview = overviewQuery.data;
  const activeList =
    activeTab === 'judges'
      ? judgesQuery
      : activeTab === 'assignments'
        ? assignmentsQuery
        : activeTab === 'scores'
          ? scoresQuery
          : conflictsQuery;
  const statusOptions =
    activeTab === 'judges'
      ? JUDGE_STATUSES
      : activeTab === 'assignments'
        ? ASSIGNMENT_STATUSES
        : activeTab === 'scores'
          ? SCORE_STATUSES
          : CONFLICT_STATUSES;

  return (
    <div className="console-page" style={{ '--module-accent': '#ec4899' } as CSSProperties}>
      <PageHead
        eyebrow="Engagement · Judges"
        title="Judges"
        subtitle="Invite judges, assign contests and rounds, audit scores, resolve conflicts and review compensation."
        actions={
          <>
            {canManage && activeTab === 'judges' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setInviteOpen(true)}>Invite judge</button>
            ) : null}
            {canManage && activeTab === 'assignments' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={openAssignment}>New assignment</button>
            ) : null}
            {canManage && activeTab === 'conflicts' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setConflictOpen(true)}>Flag conflict</button>
            ) : null}
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void downloadExport()} disabled={exportBusy}>
              <Download size={14} aria-hidden="true" /> {exportBusy ? 'Exporting…' : 'Export CSV'}
            </button>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void activeList.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />
      <PeopleTabs basePath="/engagement/judges" tabs={TABS} />

      {overviewQuery.isLoading ? (
        <OverviewLoading label="Loading judge overview…" />
      ) : overviewQuery.isError ? (
        <OverviewError message={describeApiError(overviewQuery.error)} onRetry={() => void overviewQuery.refetch()} />
      ) : overview ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="Judges" value={formatNumber(overview.kpis.judges)} hint={`${overview.kpis.activeJudges} active · ${overview.kpis.invitedJudges} invited`} icon={Gavel} color="#ec4899" />
          <PeopleKpi label="Open assignments" value={formatNumber(overview.kpis.openAssignments)} hint={`${formatNumber(overview.kpis.assignments)} total`} icon={Star} color="#8b5cf6" />
          <PeopleKpi label="Submitted scores" value={formatNumber(overview.kpis.submittedScores)} hint={`${overview.kpis.lockedScores} locked`} icon={Scale} color="#0ea5e9" />
          <PeopleKpi label="Compensation pool" value={money(overview.kpis.compensationMinor)} hint={`${overview.kpis.openConflicts} open conflicts`} icon={ShieldAlert} color="#f59e0b" />
        </div>
      ) : null}

      <FilterBar
        onSubmit={() => { setSearch(searchDraft); setPage(1); }}
        onReset={() => { setSearchDraft(''); setSearch(''); setStatusFilter(''); setPage(1); }}
      >
        <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Judge, contest, round, contestant or reason" /></label>
        <label className="ct-field">
          <span>Status</span>
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {statusOptions.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
          </select>
        </label>
      </FilterBar>

      {activeTab === 'judges' ? (
        <>
          <DataTable
            columns={judgeColumns}
            rows={judgesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={judgesQuery.isLoading || judgesQuery.isFetching}
            error={judgesQuery.isError ? describeApiError(judgesQuery.error) : null}
            onRetry={() => void judgesQuery.refetch()}
            emptyTitle="No judges"
            caption="Judges"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(judgesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="judges" />
        </>
      ) : null}
      {activeTab === 'assignments' ? (
        <>
          <DataTable
            columns={assignmentColumns}
            rows={assignmentsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={assignmentsQuery.isLoading || assignmentsQuery.isFetching}
            error={assignmentsQuery.isError ? describeApiError(assignmentsQuery.error) : null}
            onRetry={() => void assignmentsQuery.refetch()}
            emptyTitle="No assignments"
            caption="Judge assignments"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(assignmentsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="assignments" />
        </>
      ) : null}
      {activeTab === 'scores' ? (
        <>
          <DataTable
            columns={scoreColumns}
            rows={scoresQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={scoresQuery.isLoading || scoresQuery.isFetching}
            error={scoresQuery.isError ? describeApiError(scoresQuery.error) : null}
            onRetry={() => void scoresQuery.refetch()}
            emptyTitle="No scores"
            caption="Judge scores"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(scoresQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="scores" />
        </>
      ) : null}
      {activeTab === 'conflicts' ? (
        <>
          <DataTable
            columns={conflictColumns}
            rows={conflictsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={conflictsQuery.isLoading || conflictsQuery.isFetching}
            error={conflictsQuery.isError ? describeApiError(conflictsQuery.error) : null}
            onRetry={() => void conflictsQuery.refetch()}
            emptyTitle="No conflicts"
            caption="Judge conflicts"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(conflictsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="conflicts" />
        </>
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
        open={inviteOpen}
        title="Invite judge"
        description="Send a judge invitation. The judge starts with invited status."
        onClose={() => setInviteOpen(false)}
        onSubmit={async (form) => {
          await actionMutation.mutateAsync({
            url: '/engagement/judges',
            body: {
              fullName: String(form.get('fullName') ?? ''),
              email: String(form.get('email') ?? ''),
              expertise: String(form.get('expertise') ?? '') || undefined,
              compensationMinor: String(form.get('compensationMinor') ?? '0'),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setInviteOpen(false);
        }}
      >
        <label className="ct-field"><span>Full name</span><input name="fullName" required minLength={2} /></label>
        <label className="ct-field"><span>Email</span><input name="email" type="email" required /></label>
        <label className="ct-field"><span>Expertise</span><input name="expertise" placeholder="Vocal performance" /></label>
        <label className="ct-field"><span>Compensation (minor units)</span><input name="compensationMinor" type="number" min={0} defaultValue={500000} required /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={Boolean(judgeEdit)}
        title={judgeEdit ? `Edit ${judgeEdit.fullName}` : 'Edit judge'}
        description="Update status, expertise or compensation. Suspended judges cannot receive assignments."
        onClose={() => setJudgeEdit(null)}
        onSubmit={async (form) => {
          if (!judgeEdit) return;
          await actionMutation.mutateAsync({
            url: `/engagement/judges/${judgeEdit.id}`,
            method: 'PATCH',
            body: {
              fullName: String(form.get('fullName') ?? ''),
              email: String(form.get('email') ?? ''),
              expertise: String(form.get('expertise') ?? ''),
              status: String(form.get('status') ?? 'active'),
              compensationMinor: String(form.get('compensationMinor') ?? '0'),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setJudgeEdit(null);
        }}
      >
        <label className="ct-field"><span>Full name</span><input name="fullName" defaultValue={judgeEdit?.fullName ?? ''} required minLength={2} /></label>
        <label className="ct-field"><span>Email</span><input name="email" type="email" defaultValue={judgeEdit?.email ?? ''} required /></label>
        <label className="ct-field"><span>Expertise</span><input name="expertise" defaultValue={judgeEdit?.expertise ?? ''} /></label>
        <label className="ct-field"><span>Status</span><select name="status" defaultValue={judgeEdit?.status ?? 'invited'}>{JUDGE_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="ct-field"><span>Compensation (minor units)</span><input name="compensationMinor" type="number" min={0} defaultValue={judgeEdit?.compensationMinor ?? '0'} required /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={assignmentOpen}
        title="New judge assignment"
        description="Assign a judge to a contest, an optional round and a category. Open conflicts block the assignment."
        onClose={closeAssignment}
        onSubmit={async (form) => {
          const dueAt = String(form.get('dueAt') ?? '');
          await actionMutation.mutateAsync({
            url: '/engagement/judges/assignments',
            body: {
              judgeId: String(form.get('judgeId') ?? ''),
              contestId: assignmentContestId,
              ...(assignmentRoundId ? { roundId: assignmentRoundId } : {}),
              category: String(form.get('category') ?? '') || 'general',
              ...(dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}),
              reason: String(form.get('reason') ?? ''),
            },
          });
          closeAssignment();
        }}
      >
        <label className="ct-field">
          <span>Judge</span>
          <select name="judgeId" required defaultValue="">
            <option value="" disabled>Select judge</option>
            {(judgesQuery.data?.items ?? []).map((judge) => (
              <option key={judge.id} value={judge.id}>{judge.fullName}{judge.openConflicts > 0 ? ' · open conflict' : ''}</option>
            ))}
          </select>
        </label>
        <label className="ct-field">
          <span>Contest</span>
          <select
            name="contestId"
            required
            value={assignmentContestId}
            onChange={(event) => {
              setAssignmentContestId(event.target.value);
              setAssignmentRoundId('');
            }}
          >
            <option value="" disabled>Select contest</option>
            {(contestsQuery.data?.items ?? []).map((contest) => <option key={contest.id} value={contest.id}>{contest.title}</option>)}
          </select>
        </label>
        <label className="ct-field">
          <span>Round (optional)</span>
          <select name="roundId" value={assignmentRoundId} disabled={!assignmentContestId} onChange={(event) => setAssignmentRoundId(event.target.value)}>
            <option value="">Whole contest</option>
            {(roundsQuery.data?.items ?? []).map((round) => (
              <option key={round.id} value={round.id}>Stage {round.stageNumber} · {round.name}</option>
            ))}
          </select>
        </label>
        <label className="ct-field"><span>Category</span><input name="category" defaultValue="general" placeholder="general" /></label>
        <label className="ct-field"><span>Due at (optional)</span><input name="dueAt" type="datetime-local" /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={conflictOpen}
        title="Flag judge conflict"
        description="Declare a conflict of interest for a judge. Open conflicts block new assignments for that contest."
        onClose={() => setConflictOpen(false)}
        onSubmit={async (form) => {
          const contestId = String(form.get('contestId') ?? '');
          const registrationId = String(form.get('registrationId') ?? '').trim();
          await actionMutation.mutateAsync({
            url: '/engagement/judges/conflicts',
            body: {
              judgeId: String(form.get('judgeId') ?? ''),
              ...(contestId ? { contestId } : {}),
              ...(registrationId ? { registrationId } : {}),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setConflictOpen(false);
        }}
      >
        <label className="ct-field">
          <span>Judge</span>
          <select name="judgeId" required defaultValue="">
            <option value="" disabled>Select judge</option>
            {(judgesQuery.data?.items ?? []).map((judge) => <option key={judge.id} value={judge.id}>{judge.fullName}</option>)}
          </select>
        </label>
        <label className="ct-field">
          <span>Contest (optional)</span>
          <select name="contestId" defaultValue="">
            <option value="">No contest</option>
            {(contestsQuery.data?.items ?? []).map((contest) => <option key={contest.id} value={contest.id}>{contest.title}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Registration ID (optional)</span><input name="registrationId" placeholder="Contestant registration UUID" /></label>
        <label className="ct-field"><span>Conflict reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
