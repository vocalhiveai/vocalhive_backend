'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Trophy } from 'lucide-react';
import { apiList, apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentStatusBadge, when } from './ContentUi';
import {
  totalOf,
  useMixhiveAction,
  useMixhiveList,
  type ActionState,
  type BattleItem,
  type CollaborationItem,
  type DjItem,
  type LeaderboardItem,
  type VoteItem,
} from './MixhiveUi';

const TABS = [
  { key: 'battles', label: 'Battles' },
  { key: 'rounds', label: 'Rounds' },
  { key: 'votes', label: 'Votes' },
  { key: 'results', label: 'Results' },
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'collaborations', label: 'Collaborations' },
] as const;

const BATTLE_STATUSES = ['draft', 'scheduled', 'live', 'voting_closed', 'completed', 'cancelled'];
const COLLAB_STATUSES = ['draft', 'scheduled', 'live', 'ended', 'cancelled'];

export default function MixhiveBattles() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('content.mixhive.manage');
  const actionMutation = useMixhiveAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [battleOpen, setBattleOpen] = useState(false);
  const [battleEdit, setBattleEdit] = useState<BattleItem | null>(null);
  const [collabOpen, setCollabOpen] = useState(false);

  const battlesEnabled = ['battles', 'rounds', 'results'].includes(activeTab);
  const battlesQuery = useMixhiveList<BattleItem>('/mixhive/battles', {
    page,
    pageSize,
    search,
    filters: {
      status: activeTab === 'results' ? 'completed' : statusFilter || undefined,
    },
    enabled: battlesEnabled,
  });
  const votesQuery = useMixhiveList<VoteItem>('/mixhive/battles/votes', {
    page,
    pageSize,
    search,
    enabled: activeTab === 'votes',
  });
  const leaderboardQuery = useQuery({
    queryKey: ['content', 'mixhive', 'battles', 'leaderboard'],
    queryFn: () => apiRequest<{ items: LeaderboardItem[] }>('/mixhive/battles/leaderboard'),
    enabled: activeTab === 'leaderboard',
  });
  const collabsQuery = useMixhiveList<CollaborationItem>('/mixhive/battles/collaborations', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'collaborations',
  });
  const djsQuery = useMixhiveList<DjItem>('/mixhive/djs/profiles', {
    page: 1,
    pageSize: 100,
    enabled: (activeTab === 'battles' || activeTab === 'collaborations') && canManage,
  });
  const hostUsersQuery = useQuery({
    queryKey: ['content', 'mixhive', 'battles', 'hosts'],
    queryFn: async () => {
      const response = await apiList<{ id: string; fullName: string; handle: string }>('/people/users', { page: 1, pageSize: 100 });
      return response.items;
    },
    enabled: activeTab === 'collaborations' && canManage,
  });

  const battleColumns: DataTableColumn<BattleItem>[] = [
    {
      key: 'title',
      header: 'Battle',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.djAName} vs {row.djBName}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'totalVotes', header: 'Votes', align: 'right', render: (row) => formatNumber(row.totalVotes) },
    { key: 'participants', header: 'Participants', render: (row) => row.participants.map((item) => `${item.djName}: ${item.votes}`).join(' · ') || '—' },
    { key: 'scheduledAt', header: 'Scheduled', render: (row) => when(row.scheduledAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: BattleItem) => (
              <span className="ct-row-actions">
                {['draft', 'scheduled'].includes(row.status) ? (
                  <>
                    <button type="button" className="console-btn console-btn-secondary" onClick={() => setBattleEdit(row)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-primary"
                      onClick={() =>
                        setAction({
                          url: `/mixhive/battles/${row.id}/start`,
                          title: `Start ${row.title}`,
                          description: 'The battle becomes live and accepts votes.',
                          confirmLabel: 'Start battle',
                          body: {},
                        })
                      }
                    >
                      Start
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/mixhive/battles/${row.id}/cancel`,
                          title: `Cancel ${row.title}`,
                          description: 'The battle is cancelled.',
                          confirmLabel: 'Cancel battle',
                          tone: 'danger',
                          body: {},
                        })
                      }
                    >
                      Cancel
                    </button>
                  </>
                ) : null}
                {row.status === 'live' ? (
                  <>
                    <button
                      type="button"
                      className="console-btn console-btn-primary"
                      onClick={() =>
                        setAction({
                          url: `/mixhive/battles/${row.id}/close-voting`,
                          title: `Close voting: ${row.title}`,
                          description: 'Voting closes and the result can be published.',
                          confirmLabel: 'Close voting',
                          body: {},
                        })
                      }
                    >
                      Close voting
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/mixhive/battles/${row.id}/cancel`,
                          title: `Cancel ${row.title}`,
                          description: 'The live battle is cancelled.',
                          confirmLabel: 'Cancel battle',
                          tone: 'danger',
                          body: {},
                        })
                      }
                    >
                      Cancel
                    </button>
                  </>
                ) : null}
                {row.status === 'voting_closed' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/battles/${row.id}/publish-results`,
                        title: `Publish results: ${row.title}`,
                        description: 'The winner is calculated from votes and gift coins.',
                        confirmLabel: 'Publish results',
                        body: {},
                      })
                    }
                  >
                    Publish results
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const collabColumns: DataTableColumn<CollaborationItem>[] = [
    {
      key: 'title',
      header: 'Collaboration',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.hostName} · {row.collaboratorDjName ?? 'No DJ'}{row.showTitle ? ` · ${row.showTitle}` : ''}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'scheduledAt', header: 'Scheduled', render: (row) => when(row.scheduledAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: CollaborationItem) => (
              <span className="ct-row-actions">
                {row.status !== 'live' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/battles/collaborations/${row.id}`,
                        title: `Set collaboration live`,
                        description: 'The collaboration becomes live.',
                        confirmLabel: 'Mark live',
                        method: 'PATCH',
                        body: { status: 'live' },
                      })
                    }
                  >
                    Mark live
                  </button>
                ) : null}
                {!['ended', 'cancelled'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/battles/collaborations/${row.id}`,
                        title: `End collaboration`,
                        description: 'The collaboration is marked ended.',
                        confirmLabel: 'Mark ended',
                        method: 'PATCH',
                        body: { status: 'ended' },
                      })
                    }
                  >
                    End
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const showFilters = ['battles', 'rounds', 'votes', 'collaborations'].includes(activeTab);
  const statusOptions = activeTab === 'collaborations' ? COLLAB_STATUSES : BATTLE_STATUSES;
  const showStatus = ['battles', 'collaborations'].includes(activeTab);
  const activeList =
    activeTab === 'votes' ? votesQuery : activeTab === 'collaborations' ? collabsQuery : activeTab === 'rounds' ? battlesQuery : battlesQuery;

  return (
    <div className="console-page" style={{ '--module-accent': '#7c3aed' } as CSSProperties}>
      <PageHead
        eyebrow="Mixhive"
        title="Battles"
        subtitle="DJ battles, rounds, votes, results, leaderboard and collaborations."
        actions={
          <>
            {canManage && activeTab === 'battles' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setBattleOpen(true)}>
                New battle
              </button>
            ) : null}
            {canManage && activeTab === 'collaborations' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setCollabOpen(true)}>
                New collaboration
              </button>
            ) : null}
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void activeList.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />
      <PeopleTabs basePath="/content/mixhive/battles" tabs={TABS} />

      {showFilters ? (
        <FilterBar
          onSubmit={() => {
            setSearch(searchDraft);
            setPage(1);
          }}
          onReset={() => {
            setSearchDraft('');
            setSearch('');
            setStatusFilter('');
            setPage(1);
          }}
        >
          <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Battle, DJ, voter or collaboration" /></label>
          {showStatus ? (
            <label className="ct-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option>
                {statusOptions.map((status) => (
                  <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </label>
          ) : null}
        </FilterBar>
      ) : null}

      {['battles', 'rounds', 'results'].includes(activeTab) ? (
        <>
          <DataTable
            columns={activeTab === 'rounds' ? [
              { key: 'title', header: 'Battle', render: (row) => <span className="ov-table-main"><strong>{row.title}</strong><small>{row.djAName} vs {row.djBName}</small></span> },
              { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
              { key: 'scheduledAt', header: 'Scheduled', render: (row) => when(row.scheduledAt) },
              { key: 'startedAt', header: 'Started', render: (row) => when(row.startedAt) },
              { key: 'endedAt', header: 'Ended', render: (row) => when(row.endedAt) },
              { key: 'voteSplit', header: 'Vote split', render: (row) => row.participants.map((item) => `${item.djName}: ${item.votes} votes / ${item.giftCoins} coins`).join(' · ') || '—' },
            ] : activeTab === 'results' ? [
              { key: 'title', header: 'Battle', render: (row) => <span className="ov-table-main"><strong>{row.title}</strong><small>{row.djAName} vs {row.djBName}</small></span> },
              { key: 'winnerName', header: 'Winner', render: (row) => row.winnerName ?? 'Tie / not set' },
              { key: 'totalVotes', header: 'Votes', align: 'right', render: (row) => formatNumber(row.totalVotes) },
              { key: 'participants', header: 'Final votes', render: (row) => row.participants.map((item) => `${item.djName}: ${item.votes}`).join(' · ') || '—' },
              { key: 'endedAt', header: 'Ended', render: (row) => when(row.endedAt) },
            ] : battleColumns}
            rows={battlesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={battlesQuery.isLoading || battlesQuery.isFetching}
            error={battlesQuery.isError ? describeApiError(battlesQuery.error) : null}
            onRetry={() => void battlesQuery.refetch()}
            emptyTitle={activeTab === 'results' ? 'No published results' : 'No battles'}
            caption="Mixhive battles"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(battlesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="battles" />
        </>
      ) : null}

      {activeTab === 'votes' ? (
        <>
          <DataTable
            columns={[
              { key: 'battleTitle', header: 'Battle', render: (row) => <span className="ov-table-main"><strong>{row.battleTitle}</strong><small>{row.voterName}</small></span> },
              { key: 'djName', header: 'Voted for', render: (row) => row.djName ?? '—' },
              { key: 'weight', header: 'Weight', align: 'right', render: (row) => formatNumber(row.weight) },
              { key: 'createdAt', header: 'Voted', render: (row) => when(row.createdAt) },
            ]}
            rows={votesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={votesQuery.isLoading || votesQuery.isFetching}
            error={votesQuery.isError ? describeApiError(votesQuery.error) : null}
            onRetry={() => void votesQuery.refetch()}
            emptyTitle="No votes"
            caption="Battle votes"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(votesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="votes" />
        </>
      ) : null}

      {activeTab === 'leaderboard' ? (
        leaderboardQuery.isLoading ? (
          <OverviewLoading label="Loading battle leaderboard…" />
        ) : leaderboardQuery.isError ? (
          <OverviewError message={describeApiError(leaderboardQuery.error)} onRetry={() => void leaderboardQuery.refetch()} />
        ) : (
          <ContentCard title="Battle leaderboard" subtitle="Wins, total votes and gift coins" actions={<Trophy size={16} aria-hidden="true" />}>
            <DataTable
              columns={[
                { key: 'rank', header: 'Rank', align: 'right', render: (row) => `#${row.rank}` },
                { key: 'stageName', header: 'DJ' },
                { key: 'wins', header: 'Wins', align: 'right', render: (row) => formatNumber(row.wins) },
                { key: 'votes', header: 'Votes', align: 'right', render: (row) => formatNumber(row.votes) },
                { key: 'giftCoins', header: 'Gift coins', align: 'right', render: (row) => formatNumber(Number(row.giftCoins)) },
              ]}
              rows={leaderboardQuery.data?.items ?? []}
              rowKey={(row) => row.id}
              density="compact"
              emptyTitle="No leaderboard entries"
              caption="Battle leaderboard"
            />
          </ContentCard>
        )
      ) : null}

      {activeTab === 'collaborations' ? (
        <>
          <DataTable
            columns={collabColumns}
            rows={collabsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={collabsQuery.isLoading || collabsQuery.isFetching}
            error={collabsQuery.isError ? describeApiError(collabsQuery.error) : null}
            onRetry={() => void collabsQuery.refetch()}
            emptyTitle="No collaborations"
            caption="Mixhive collaborations"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(collabsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="collaborations" />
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
        open={battleOpen}
        title="New battle"
        description="Choose two DJs and optional schedule details."
        onClose={() => setBattleOpen(false)}
        onSubmit={async (form) => {
          const scheduled = String(form.get('scheduledAt') ?? '').trim();
          await actionMutation.mutateAsync({
            url: '/mixhive/battles',
            body: {
              title: String(form.get('title') ?? ''),
              djAId: String(form.get('djAId') ?? ''),
              djBId: String(form.get('djBId') ?? ''),
              ...(scheduled ? { scheduledAt: new Date(scheduled).toISOString() } : {}),
              rules: { rounds: 3, sample: true },
              reason: String(form.get('reason') ?? ''),
            },
          });
          setBattleOpen(false);
        }}
      >
        <label className="ct-field"><span>Title</span><input name="title" placeholder="Friday Night Face-off" required /></label>
        <label className="ct-field">
          <span>DJ A</span>
          <select name="djAId" required defaultValue="">
            <option value="" disabled>Select first DJ</option>
            {(djsQuery.data?.items ?? []).map((dj) => <option key={dj.id} value={dj.id}>{dj.stageName}</option>)}
          </select>
        </label>
        <label className="ct-field">
          <span>DJ B</span>
          <select name="djBId" required defaultValue="">
            <option value="" disabled>Select second DJ</option>
            {(djsQuery.data?.items ?? []).map((dj) => <option key={dj.id} value={dj.id}>{dj.stageName}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Scheduled at (optional)</span><input name="scheduledAt" type="datetime-local" /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={Boolean(battleEdit)}
        title={battleEdit ? `Edit ${battleEdit.title}` : 'Edit battle'}
        description="Update the title while the battle is a draft or scheduled."
        onClose={() => setBattleEdit(null)}
        onSubmit={async (form) => {
          if (!battleEdit) return;
          await actionMutation.mutateAsync({
            url: `/mixhive/battles/${battleEdit.id}`,
            method: 'PATCH',
            body: {
              title: String(form.get('title') ?? ''),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setBattleEdit(null);
        }}
      >
        <label className="ct-field"><span>Title</span><input name="title" defaultValue={battleEdit?.title ?? ''} required /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={collabOpen}
        title="New collaboration"
        description="Set the host account, title and optional DJ collaborator."
        onClose={() => setCollabOpen(false)}
        onSubmit={async (form) => {
          const scheduled = String(form.get('scheduledAt') ?? '').trim();
          await actionMutation.mutateAsync({
            url: '/mixhive/battles/collaborations',
            body: {
              title: String(form.get('title') ?? ''),
              hostUserId: String(form.get('hostUserId') ?? ''),
              ...(String(form.get('collaboratorDjId') ?? '') ? { collaboratorDjId: String(form.get('collaboratorDjId')) } : {}),
              ...(scheduled ? { scheduledAt: new Date(scheduled).toISOString() } : {}),
              status: 'draft',
              reason: String(form.get('reason') ?? ''),
            },
          });
          setCollabOpen(false);
        }}
      >
        <label className="ct-field"><span>Title</span><input name="title" placeholder="Back-to-back session" required /></label>
        <label className="ct-field">
          <span>Host account</span>
          <select name="hostUserId" required defaultValue="">
            <option value="" disabled>Select host</option>
            {(hostUsersQuery.data ?? []).map((user) => <option key={user.id} value={user.id}>{user.fullName} (@{user.handle})</option>)}
          </select>
        </label>
        <label className="ct-field">
          <span>Collaborator DJ (optional)</span>
          <select name="collaboratorDjId" defaultValue="">
            <option value="">No DJ</option>
            {(djsQuery.data?.items ?? []).map((dj) => <option key={dj.id} value={dj.id}>{dj.stageName}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Scheduled at (optional)</span><input name="scheduledAt" type="datetime-local" /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
