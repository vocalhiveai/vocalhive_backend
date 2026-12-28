'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Clock, Radio, RefreshCw, ShieldAlert, Users } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentStatusBadge, coins, when } from './ContentUi';
import {
  totalOf,
  useEngagementAction,
  useEngagementList,
  useLivestreamViewers,
  type ActionState,
  type LivestreamsOverview,
  type StreamItem,
  type StreamReportItem,
} from './EngagementUi';

const TABS = [
  { key: 'live-now', label: 'Live Now' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'history', label: 'History' },
  { key: 'reports', label: 'Reports' },
] as const;

const REPORT_STATUSES = ['open', 'resolved', 'dismissed'];

export default function EngagementLivestreams() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('engagement.livestreams.manage');
  const actionMutation = useEngagementAction();
  const liveViewers = useLivestreamViewers();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setStatusFilter('');
  }, [activeTab]);

  const overviewQuery = useQuery({
    queryKey: ['engagement', 'livestreams', 'overview'],
    queryFn: () => apiRequest<LivestreamsOverview>('/engagement/livestreams/overview'),
  });
  const showStatus = activeTab === 'history' || activeTab === 'reports';
  const streamsQuery = useEngagementList<StreamItem>('/engagement/livestreams', {
    page,
    pageSize,
    search,
    filters: {
      view: activeTab === 'reports' ? undefined : activeTab,
      status: activeTab === 'history' ? statusFilter || undefined : undefined,
    },
    enabled: activeTab !== 'reports',
  });
  const reportsQuery = useEngagementList<StreamReportItem>('/engagement/livestreams/reports', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'reports',
  });

  const viewerCount = (row: StreamItem) => (row.status === 'live' ? (liveViewers.viewers[row.id] ?? row.viewerCount) : row.viewerCount);

  const streamColumns: DataTableColumn<StreamItem>[] = [
    {
      key: 'title',
      header: 'Livestream',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}{row.featured ? ' · Featured' : ''}</strong>
          <small>{row.hostName} (@{row.hostHandle}) · host {row.hostStatus}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    {
      key: 'viewers',
      header: 'Viewers',
      align: 'right',
      render: (row) => (row.status === 'live' ? formatNumber(viewerCount(row)) : '—'),
    },
    { key: 'peakViewers', header: 'Peak', align: 'right', render: (row) => formatNumber(row.peakViewers) },
    { key: 'giftCoins', header: 'Gift coins', align: 'right', render: (row) => coins(row.giftCoins) },
    {
      key: 'schedule',
      header: activeTab === 'scheduled' ? 'Scheduled for' : 'Started / ended',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{activeTab === 'scheduled' ? when(row.scheduledAt) : when(row.startedAt)}</strong>
          <small>{row.status === 'ended' ? `Ended ${when(row.endedAt)}` : row.scheduledAt ? `Scheduled ${when(row.scheduledAt)}` : 'No schedule'}</small>
        </span>
      ),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: StreamItem) => (
              <span className="ct-row-actions">
                {row.status === 'live' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-danger"
                    onClick={() =>
                      setAction({
                        url: `/engagement/livestreams/${row.id}/end`,
                        title: `Force end ${row.title}`,
                        description: 'The stream closes now, viewer count resets to zero and the host gets a notification.',
                        confirmLabel: 'Force end stream',
                        tone: 'danger',
                        body: {},
                      })
                    }
                  >
                    Force end
                  </button>
                ) : null}
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/engagement/livestreams/${row.id}/feature`,
                      title: `${row.featured ? 'Remove feature from' : 'Feature'} ${row.title}`,
                      description: 'Featured streams appear first in the mobile live list.',
                      confirmLabel: row.featured ? 'Remove feature' : 'Feature stream',
                      body: {},
                    })
                  }
                >
                  {row.featured ? 'Unfeature' : 'Feature'}
                </button>
                {row.status === 'live' || row.status === 'scheduled' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-danger"
                    onClick={() =>
                      setAction({
                        url: `/engagement/livestreams/${row.id}/suspend-host`,
                        title: `Suspend host @${row.hostHandle}`,
                        description: 'The host account is suspended and all live streams for this host end now.',
                        confirmLabel: 'Suspend host',
                        tone: 'danger',
                        body: {},
                      })
                    }
                  >
                    Suspend host
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const reportColumns: DataTableColumn<StreamReportItem>[] = [
    {
      key: 'streamTitle',
      header: 'Report',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.streamTitle}</strong>
          <small>{row.hostName} · {row.reason}</small>
        </span>
      ),
    },
    { key: 'details', header: 'Details', render: (row) => row.details ?? '—' },
    { key: 'reporterName', header: 'Reporter', render: (row) => row.reporterName ?? '—' },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Reported', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: StreamReportItem) =>
              row.status === 'open' ? (
                <span className="ct-row-actions">
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/livestreams/reports/${row.id}/action`,
                        title: `Resolve report: ${row.streamTitle}`,
                        description: 'Mark the report as reviewed and actioned.',
                        confirmLabel: 'Resolve report',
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
                        url: `/engagement/livestreams/reports/${row.id}/action`,
                        title: `Dismiss report: ${row.streamTitle}`,
                        description: 'Dismiss the report when it does not break policy.',
                        confirmLabel: 'Dismiss report',
                        body: { action: 'dismiss' },
                      })
                    }
                  >
                    Dismiss
                  </button>
                </span>
              ) : (
                <span>{row.resolvedAt ? `Closed ${when(row.resolvedAt)}` : '—'}</span>
              ),
          },
        ]
      : []),
  ];

  const activeList = activeTab === 'reports' ? reportsQuery : streamsQuery;
  const overview = overviewQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#ec4899' } as CSSProperties}>
      <PageHead
        eyebrow="Engagement · Livestreams"
        title="Livestreams"
        subtitle="Live monitoring, schedules, history, reports and host controls."
        actions={
          <>
            <span className="pp-sample-pill">
              {liveViewers.connected ? 'Live viewer updates connected' : 'Live viewer updates offline'}
            </span>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void activeList.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />
      <PeopleTabs basePath="/engagement/livestreams" tabs={TABS} />

      {overviewQuery.isLoading ? (
        <OverviewLoading label="Loading livestream overview…" />
      ) : overviewQuery.isError ? (
        <OverviewError message={describeApiError(overviewQuery.error)} onRetry={() => void overviewQuery.refetch()} />
      ) : overview ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="Live now" value={formatNumber(overview.kpis.liveStreams)} hint={`${formatNumber(overview.kpis.liveViewers)} viewers at load`} icon={Radio} color="#e11d48" />
          <PeopleKpi label="Scheduled" value={formatNumber(overview.kpis.scheduledStreams)} icon={Clock} color="#0ea5e9" />
          <PeopleKpi label="Hours streamed (30d)" value={overview.kpis.hoursStreamed} hint={`${overview.kpis.ended30d} ended in 30 days`} icon={Clock} color="#8b5cf6" />
          <PeopleKpi label="Gift coins in streams" value={coins(overview.kpis.giftCoins)} hint={`${overview.kpis.openReports} open reports`} icon={ShieldAlert} color="#f59e0b" />
        </div>
      ) : null}

      <FilterBar
        onSubmit={() => { setSearch(searchDraft); setPage(1); }}
        onReset={() => { setSearchDraft(''); setSearch(''); setStatusFilter(''); setPage(1); }}
      >
        <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Stream, host or report reason" /></label>
        {showStatus ? (
          <label className="ct-field">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {(activeTab === 'reports' ? REPORT_STATUSES : ['ended', 'cancelled']).map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
        ) : null}
      </FilterBar>

      {activeTab === 'reports' ? (
        <>
          <DataTable
            columns={reportColumns}
            rows={reportsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={reportsQuery.isLoading || reportsQuery.isFetching}
            error={reportsQuery.isError ? describeApiError(reportsQuery.error) : null}
            onRetry={() => void reportsQuery.refetch()}
            emptyTitle="No livestream reports"
            caption="Livestream reports"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(reportsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="reports" />
        </>
      ) : (
        <>
          {activeTab === 'live-now' ? (
            <p className="ct-empty">
              <Users size={14} aria-hidden="true" /> Viewer counts update over Socket.IO room live:events while this page is open.
            </p>
          ) : null}
          <DataTable
            columns={streamColumns}
            rows={streamsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={streamsQuery.isLoading || streamsQuery.isFetching}
            error={streamsQuery.isError ? describeApiError(streamsQuery.error) : null}
            onRetry={() => void streamsQuery.refetch()}
            emptyTitle={activeTab === 'live-now' ? 'No live streams' : activeTab === 'scheduled' ? 'No scheduled streams' : 'No stream history'}
            caption="Livestreams"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(streamsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="streams" />
        </>
      )}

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
