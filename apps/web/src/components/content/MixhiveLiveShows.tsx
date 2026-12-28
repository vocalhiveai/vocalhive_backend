'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Radio, RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentStatusBadge, when } from './ContentUi';
import {
  totalOf,
  useMixhiveAction,
  useMixhiveList,
  type ActionState,
  type PhysicalEventItem,
  type ReceiverItem,
  type ShowItem,
  type ShowReportsData,
  type SongRequestItem,
  type StageSessionItem,
} from './MixhiveUi';

const TABS = [
  { key: 'live', label: 'Live Now' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'history', label: 'History' },
  { key: 'song-requests', label: 'Song Requests' },
  { key: 'reports', label: 'Reports' },
  { key: 'stage', label: 'Stage' },
] as const;

const STAGE_SECTIONS = [
  { key: 'sessions', label: 'Stage Sessions' },
  { key: 'rehearsals', label: 'Rehearsals' },
  { key: 'receivers', label: 'Venue Receivers' },
  { key: 'physical', label: 'Physical Events' },
] as const;

const SONG_STATUSES = ['pending', 'queued', 'played', 'declined'];

export default function MixhiveLiveShows() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('content.mixhive.manage');
  const actionMutation = useMixhiveAction();

  const [stageSection, setStageSection] = useState<(typeof STAGE_SECTIONS)[number]['key']>('sessions');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);

  const showsQuery = useMixhiveList<ShowItem>('/mixhive/live-shows', {
    page,
    pageSize,
    search,
    filters: { view: activeTab === 'reports' || activeTab === 'stage' ? undefined : activeTab },
    enabled: ['live', 'scheduled', 'history'].includes(activeTab),
  });
  const requestsQuery = useMixhiveList<SongRequestItem>('/mixhive/live-shows/song-requests', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'song-requests',
  });
  const reportsQuery = useQuery({
    queryKey: ['content', 'mixhive', 'live-shows', 'reports'],
    queryFn: () => apiRequest<ShowReportsData>('/mixhive/live-shows/reports'),
    enabled: activeTab === 'reports',
  });
  const sessionsQuery = useMixhiveList<StageSessionItem>('/mixhive/live-shows/stage/sessions', {
    page: 1,
    pageSize: 50,
    filters: { type: 'live' },
    enabled: activeTab === 'stage' && stageSection === 'sessions',
  });
  const rehearsalsQuery = useMixhiveList<StageSessionItem>('/mixhive/live-shows/stage/sessions', {
    page: 1,
    pageSize: 50,
    filters: { type: 'rehearsal' },
    enabled: activeTab === 'stage' && stageSection === 'rehearsals',
  });
  const receiversQuery = useMixhiveList<ReceiverItem>('/mixhive/live-shows/stage/receivers', {
    page: 1,
    pageSize: 50,
    enabled: activeTab === 'stage' && stageSection === 'receivers',
  });
  const physicalQuery = useMixhiveList<PhysicalEventItem>('/mixhive/live-shows/stage/physical-events', {
    page: 1,
    pageSize: 50,
    enabled: activeTab === 'stage' && stageSection === 'physical',
  });

  const showColumns: DataTableColumn<ShowItem>[] = [
    {
      key: 'title',
      header: 'Show',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.djName}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'viewerCount', header: 'Viewers', align: 'right', render: (row) => formatNumber(row.viewerCount) },
    { key: 'peakViewers', header: 'Peak', align: 'right', render: (row) => formatNumber(row.peakViewers) },
    { key: 'startedAt', header: 'Started', render: (row) => when(row.startedAt) },
    { key: 'endedAt', header: 'Ended', render: (row) => when(row.endedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: ShowItem) =>
              row.status === 'live' ? (
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/mixhive/live-shows/${row.id}/end`,
                      title: `End ${row.title}`,
                      description: 'The live show stops and keeps its peak viewer count.',
                      confirmLabel: 'End show',
                      tone: 'danger',
                      body: {},
                    })
                  }
                >
                  Force end
                </button>
              ) : (
                <span className="ct-pill">—</span>
              ),
          },
        ]
      : []),
  ];

  const requestColumns: DataTableColumn<SongRequestItem>[] = [
    {
      key: 'songTitle',
      header: 'Request',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.songTitle}</strong>
          <small>{row.showTitle} · {row.requesterName}</small>
        </span>
      ),
    },
    { key: 'dedication', header: 'Dedication', render: (row) => row.dedication ?? '—' },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Requested', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: SongRequestItem) => (
              <span className="ct-row-actions">
                {row.status === 'pending' ? (
                  <>
                    <button
                      type="button"
                      className="console-btn console-btn-primary"
                      onClick={() =>
                        setAction({
                          url: `/mixhive/live-shows/song-requests/${row.id}/status`,
                          title: 'Queue song request',
                          description: 'The request moves into the DJ queue.',
                          confirmLabel: 'Queue request',
                          body: { status: 'queued' },
                        })
                      }
                    >
                      Queue
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/mixhive/live-shows/song-requests/${row.id}/status`,
                          title: 'Mark song played',
                          description: 'The request is marked played.',
                          confirmLabel: 'Mark played',
                          body: { status: 'played' },
                        })
                      }
                    >
                      Played
                    </button>
                  </>
                ) : null}
                {['pending', 'queued'].includes(row.status) ? (
                  <>
                    {row.status === 'queued' ? (
                      <button
                        type="button"
                        className="console-btn console-btn-secondary"
                        onClick={() =>
                          setAction({
                            url: `/mixhive/live-shows/song-requests/${row.id}/status`,
                            title: 'Mark song played',
                            description: 'The request is marked played.',
                            confirmLabel: 'Mark played',
                            body: { status: 'played' },
                          })
                        }
                      >
                        Played
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/mixhive/live-shows/song-requests/${row.id}/status`,
                          title: 'Decline song request',
                          description: 'The request is declined and removed from the queue.',
                          confirmLabel: 'Decline request',
                          tone: 'danger',
                          body: { status: 'declined' },
                        })
                      }
                    >
                      Decline
                    </button>
                  </>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const sessionColumns = (type: 'live' | 'rehearsal'): DataTableColumn<StageSessionItem>[] => [
    {
      key: 'bookingReference',
      header: type === 'live' ? 'Stage session' : 'Rehearsal',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.djName ?? 'No DJ'}</strong>
          <small className="ct-mono">{row.bookingReference ?? 'No booking'} · {row.receiverName ?? 'No receiver'}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'startedAt', header: 'Started', render: (row) => when(row.startedAt) },
    { key: 'endedAt', header: 'Ended', render: (row) => when(row.endedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: StageSessionItem) => (
              <span className="ct-row-actions">
                {row.status === 'scheduled' ? (
                  <>
                    <button
                      type="button"
                      className="console-btn console-btn-primary"
                      onClick={() =>
                        setAction({
                          url: `/mixhive/live-shows/stage/sessions/${row.id}/action`,
                          title: 'Start session',
                          description: 'The stage session becomes live.',
                          confirmLabel: 'Start session',
                          body: { action: 'start' },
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
                          url: `/mixhive/live-shows/stage/sessions/${row.id}/action`,
                          title: 'Cancel session',
                          description: 'The scheduled session is cancelled.',
                          confirmLabel: 'Cancel session',
                          tone: 'danger',
                          body: { action: 'cancel' },
                        })
                      }
                    >
                      Cancel
                    </button>
                  </>
                ) : null}
                {row.status === 'live' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/live-shows/stage/sessions/${row.id}/action`,
                        title: 'End session',
                        description: 'The live stage session ends.',
                        confirmLabel: 'End session',
                        tone: 'danger',
                        body: { action: 'end' },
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

  const sessionData = stageSection === 'rehearsals' ? rehearsalsQuery : sessionsQuery;
  const reports = reportsQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#e11d48' } as CSSProperties}>
      <PageHead
        eyebrow="Mixhive"
        title="Live Shows"
        subtitle="Live DJ shows, scheduled sessions, history, song requests, reports and stage operations."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void (activeTab === 'song-requests' ? requestsQuery.refetch() : activeTab === 'reports' ? reportsQuery.refetch() : showsQuery.refetch())}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      <PeopleTabs basePath="/content/mixhive/live-shows" tabs={TABS} />

      {['live', 'scheduled', 'history'].includes(activeTab) ? (
        <>
          <FilterBar
            onSubmit={() => {
              setSearch(searchDraft);
              setPage(1);
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setPage(1);
            }}
          >
            <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Show or DJ" /></label>
          </FilterBar>
          <DataTable
            columns={showColumns}
            rows={showsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={showsQuery.isLoading || showsQuery.isFetching}
            error={showsQuery.isError ? describeApiError(showsQuery.error) : null}
            onRetry={() => void showsQuery.refetch()}
            emptyTitle="No shows in this view"
            caption="Mixhive live DJ shows"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(showsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="shows" />
        </>
      ) : null}

      {activeTab === 'song-requests' ? (
        <>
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
            <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Song, requester or show" /></label>
            <label className="ct-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option>
                {SONG_STATUSES.map((status) => (
                  <option key={status} value={status}>{status}</option>
                ))}
              </select>
            </label>
          </FilterBar>
          <DataTable
            columns={requestColumns}
            rows={requestsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={requestsQuery.isLoading || requestsQuery.isFetching}
            error={requestsQuery.isError ? describeApiError(requestsQuery.error) : null}
            onRetry={() => void requestsQuery.refetch()}
            emptyTitle="No song requests"
            caption="Song requests"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(requestsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="requests" />
        </>
      ) : null}

      {activeTab === 'reports' ? (
        reportsQuery.isLoading ? (
          <OverviewLoading label="Loading show reports…" />
        ) : reportsQuery.isError ? (
          <OverviewError message={describeApiError(reportsQuery.error)} onRetry={() => void reportsQuery.refetch()} />
        ) : reports ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="ov-kpi-grid">
              <PeopleKpi label="Total shows" value={formatNumber(reports.kpis.totalShows)} icon={Radio} color="#e11d48" />
              <PeopleKpi label="Live shows" value={formatNumber(reports.kpis.liveShows)} color="#0b815a" />
              <PeopleKpi label="Peak viewers" value={formatNumber(reports.kpis.peakViewers)} color="#4f46e5" />
              <PeopleKpi label="Song requests" value={formatNumber(reports.kpis.totalRequests)} hint={`${reports.kpis.pendingRequests} pending`} color="#f59e0b" />
            </div>
            <ContentCard title="Top shows" subtitle="Ranked by peak viewers">
              <DataTable
                columns={[
                  { key: 'title', header: 'Show', render: (row) => <span className="ov-table-main"><strong>{row.title}</strong><small>{row.djName}</small></span> },
                  { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                  { key: 'peakViewers', header: 'Peak viewers', align: 'right', render: (row) => formatNumber(row.peakViewers) },
                  { key: 'viewerCount', header: 'Current viewers', align: 'right', render: (row) => formatNumber(row.viewerCount) },
                ]}
                rows={reports.topShows}
                rowKey={(row) => row.id}
                density="compact"
                emptyTitle="No shows"
              />
            </ContentCard>
          </div>
        ) : null
      ) : null}

      {activeTab === 'stage' ? (
        <div style={{ display: 'grid', gap: 16 }}>
          <nav className="console-tabs" aria-label="Stage sections">
            {STAGE_SECTIONS.map((section) => (
              <button
                key={section.key}
                type="button"
                className={`console-tab ${stageSection === section.key ? 'is-active' : ''}`}
                onClick={() => setStageSection(section.key)}
              >
                {section.label}
              </button>
            ))}
          </nav>

          {stageSection === 'sessions' || stageSection === 'rehearsals' ? (
            <DataTable
              columns={sessionColumns(stageSection === 'rehearsals' ? 'rehearsal' : 'live')}
              rows={sessionData.data?.items ?? []}
              rowKey={(row) => row.id}
              loading={sessionData.isLoading || sessionData.isFetching}
              error={sessionData.isError ? describeApiError(sessionData.error) : null}
              onRetry={() => void sessionData.refetch()}
              emptyTitle="No sessions"
              caption="Stage sessions"
            />
          ) : null}

          {stageSection === 'receivers' ? (
            <DataTable
              columns={[
                { key: 'name', header: 'Receiver', render: (row) => <span className="ov-table-main"><strong>{row.name}</strong><small>{row.location ?? 'No location'} · {row.djName ?? 'Unassigned'}</small></span> },
                { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                { key: 'lastSeenAt', header: 'Last seen', render: (row) => when(row.lastSeenAt) },
                ...(canManage
                  ? [
                      {
                        key: 'actions',
                        header: 'Actions',
                        render: (row: ReceiverItem) => (
                          <span className="ct-row-actions">
                            {['active', 'inactive', 'offline']
                              .filter((status) => status !== row.status)
                              .map((status) => (
                                <button
                                  key={status}
                                  type="button"
                                  className="console-btn console-btn-secondary"
                                  onClick={() =>
                                    setAction({
                                      url: `/mixhive/live-shows/stage/receivers/${row.id}`,
                                      title: `Set receiver ${status}`,
                                      description: `The venue receiver ${row.name} becomes ${status}.`,
                                      confirmLabel: `Set ${status}`,
                                      method: 'PATCH',
                                      body: { status },
                                    })
                                  }
                                >
                                  Set {status}
                                </button>
                              ))}
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
              rows={receiversQuery.data?.items ?? []}
              rowKey={(row) => row.id}
              loading={receiversQuery.isLoading || receiversQuery.isFetching}
              error={receiversQuery.isError ? describeApiError(receiversQuery.error) : null}
              onRetry={() => void receiversQuery.refetch()}
              emptyTitle="No venue receivers"
              caption="Venue receivers"
            />
          ) : null}

          {stageSection === 'physical' ? (
            <DataTable
              columns={[
                { key: 'title', header: 'Event', render: (row) => <span className="ov-table-main"><strong>{row.title}</strong><small>{row.venue ?? 'No venue'} · {row.address ?? 'No address'}</small></span> },
                { key: 'eventDate', header: 'Date' },
                { key: 'bookingReference', header: 'Booking', render: (row) => row.bookingReference ?? '—' },
                { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                ...(canManage
                  ? [
                      {
                        key: 'actions',
                        header: 'Actions',
                        render: (row: PhysicalEventItem) => (
                          <span className="ct-row-actions">
                            {row.status === 'planned' ? (
                              <>
                                <button
                                  type="button"
                                  className="console-btn console-btn-primary"
                                  onClick={() =>
                                    setAction({
                                      url: `/mixhive/live-shows/stage/physical-events/${row.id}`,
                                      title: 'Start physical event',
                                      description: 'The event moves to in progress.',
                                      confirmLabel: 'Start event',
                                      method: 'PATCH',
                                      body: { status: 'in_progress' },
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
                                      url: `/mixhive/live-shows/stage/physical-events/${row.id}`,
                                      title: 'Cancel physical event',
                                      description: 'The event is cancelled.',
                                      confirmLabel: 'Cancel event',
                                      method: 'PATCH',
                                      tone: 'danger',
                                      body: { status: 'cancelled' },
                                    })
                                  }
                                >
                                  Cancel
                                </button>
                              </>
                            ) : null}
                            {row.status === 'in_progress' ? (
                              <>
                                <button
                                  type="button"
                                  className="console-btn console-btn-secondary"
                                  onClick={() =>
                                    setAction({
                                      url: `/mixhive/live-shows/stage/physical-events/${row.id}`,
                                      title: 'Complete physical event',
                                      description: 'The event moves to completed.',
                                      confirmLabel: 'Complete event',
                                      method: 'PATCH',
                                      body: { status: 'completed' },
                                    })
                                  }
                                >
                                  Complete
                                </button>
                                <button
                                  type="button"
                                  className="console-btn console-btn-secondary"
                                  onClick={() =>
                                    setAction({
                                      url: `/mixhive/live-shows/stage/physical-events/${row.id}`,
                                      title: 'Cancel physical event',
                                      description: 'The event is cancelled.',
                                      confirmLabel: 'Cancel event',
                                      method: 'PATCH',
                                      tone: 'danger',
                                      body: { status: 'cancelled' },
                                    })
                                  }
                                >
                                  Cancel
                                </button>
                              </>
                            ) : null}
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
              rows={physicalQuery.data?.items ?? []}
              rowKey={(row) => row.id}
              loading={physicalQuery.isLoading || physicalQuery.isFetching}
              error={physicalQuery.isError ? describeApiError(physicalQuery.error) : null}
              onRetry={() => void physicalQuery.refetch()}
              emptyTitle="No physical events"
              caption="Physical events"
            />
          ) : null}
        </div>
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
    </div>
  );
}
