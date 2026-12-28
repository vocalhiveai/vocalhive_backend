'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, LifeBuoy, ListChecks, Radio, RefreshCw, ShoppingBag, Swords, Users, Wallet } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentStatusBadge, money, when } from './ContentUi';
import {
  jsonText,
  totalOf,
  useMixhiveAction,
  useMixhiveList,
  type ActionState,
  type JobItem,
  type OverviewData,
  type PresetItem,
  type ReportsData,
} from './MixhiveUi';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'jobs', label: 'Processing Jobs' },
  { key: 'presets', label: 'Presets' },
  { key: 'reports', label: 'Reports' },
] as const;

const JOB_STATUSES = ['queued', 'processing', 'completed', 'failed', 'cancelled'];

export default function MixhiveOverview() {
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
  const [typeFilter, setTypeFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [presetOpen, setPresetOpen] = useState(false);

  const overviewQuery = useQuery({
    queryKey: ['content', 'mixhive', 'overview'],
    queryFn: () => apiRequest<OverviewData>('/mixhive/overview'),
    enabled: activeTab === 'overview',
  });
  const jobsQuery = useMixhiveList<JobItem>('/mixhive/jobs', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined, type: typeFilter || undefined },
    enabled: activeTab === 'jobs',
  });
  const presetsQuery = useQuery({
    queryKey: ['content', 'mixhive', 'presets'],
    queryFn: () => apiRequest<{ items: PresetItem[] }>('/mixhive/presets'),
    enabled: activeTab === 'presets',
  });
  const reportsQuery = useQuery({
    queryKey: ['content', 'mixhive', 'reports'],
    queryFn: () => apiRequest<ReportsData>('/mixhive/reports'),
    enabled: activeTab === 'reports',
  });

  const jobColumns: DataTableColumn<JobItem>[] = [
    {
      key: 'type',
      header: 'Job',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.type}</strong>
          <small className="ct-mono">{row.referenceId ?? 'No reference'}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'attempts', header: 'Attempts', align: 'right' },
    { key: 'error', header: 'Error', render: (row) => row.error ?? '—' },
    { key: 'result', header: 'Result', render: (row) => <span className="ct-mono">{jsonText(row.result)}</span> },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: JobItem) => (
              <span className="ct-row-actions">
                {['failed', 'cancelled'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/jobs/${row.id}/retry`,
                        title: `Retry ${row.type}`,
                        description: 'The job returns to the queue for another attempt.',
                        confirmLabel: 'Retry job',
                        body: {},
                      })
                    }
                  >
                    Retry
                  </button>
                ) : null}
                {['queued', 'processing'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/jobs/${row.id}/cancel`,
                        title: `Cancel ${row.type}`,
                        description: 'The queued job is marked cancelled.',
                        confirmLabel: 'Cancel job',
                        tone: 'danger',
                        body: {},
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

  const presetColumns: DataTableColumn<PresetItem>[] = [
    {
      key: 'name',
      header: 'Preset',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small className="ct-mono">{row.key}</small>
        </span>
      ),
    },
    { key: 'description', header: 'Description', render: (row) => row.description ?? '—' },
    { key: 'params', header: 'Parameters', render: (row) => <span className="ct-mono">{jsonText(row.params)}</span> },
    { key: 'isActive', header: 'Status', render: (row) => <ContentStatusBadge status={row.isActive ? 'active' : 'inactive'} /> },
    { key: 'sortOrder', header: 'Order', align: 'right' },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: PresetItem) => (
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/presets/${row.id}`,
                    title: `${row.isActive ? 'Disable' : 'Enable'} ${row.name}`,
                    description: 'This changes whether users can pick the preset in Mixhive.',
                    confirmLabel: row.isActive ? 'Disable preset' : 'Enable preset',
                    method: 'PATCH',
                    tone: row.isActive ? 'danger' : 'primary',
                    body: { isActive: !row.isActive },
                  })
                }
              >
                {row.isActive ? 'Disable' : 'Enable'}
              </button>
            ),
          },
        ]
      : []),
  ];

  const overview = overviewQuery.data;
  const reports = reportsQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#4f46e5' } as CSSProperties}>
      <PageHead
        eyebrow="Content"
        title="Mixhive"
        subtitle="DJs, bookings, live shows, battles, academy, marketplace, business and rescue operations."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void overviewQuery.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      <PeopleTabs basePath="/content/mixhive" tabs={TABS} />

      {activeTab === 'overview' ? (
        overviewQuery.isLoading ? (
          <OverviewLoading label="Loading Mixhive overview…" />
        ) : overviewQuery.isError ? (
          <OverviewError message={describeApiError(overviewQuery.error)} onRetry={() => void overviewQuery.refetch()} />
        ) : overview ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="ov-kpi-grid">
              <PeopleKpi label="DJ profiles" value={formatNumber(overview.kpis.djs)} hint={`${overview.kpis.pendingApplications} pending applications`} icon={Users} color="#4f46e5" />
              <PeopleKpi label="Bookings" value={formatNumber(overview.kpis.bookings)} hint={`${overview.kpis.activeBookings} active`} icon={CalendarDays} color="#0ea5e9" />
              <PeopleKpi label="Booking value" value={money(overview.kpis.bookingValueMinor)} icon={Wallet} color="#0b815a" />
              <PeopleKpi label="Order value" value={money(overview.kpis.orderValueMinor)} hint={`${overview.kpis.activeProducts} active products`} icon={ShoppingBag} color="#f59e0b" />
              <PeopleKpi label="Live shows" value={formatNumber(overview.kpis.liveShows)} icon={Radio} color="#e11d48" />
              <PeopleKpi label="Live battles" value={formatNumber(overview.kpis.liveBattles)} icon={Swords} color="#7c3aed" />
              <PeopleKpi label="Open rescue" value={formatNumber(overview.kpis.openRescue)} icon={LifeBuoy} color="#dc2626" />
              <PeopleKpi label="Processing jobs" value={formatNumber(overview.kpis.queuedJobs)} hint={`${overview.kpis.failedJobs} failed`} icon={ListChecks} color="#3f62d8" />
            </div>
            <div className="ct-grid-2">
              <ContentCard title="Recent processing jobs" subtitle={`${overview.kpis.activePresets} active presets · ${overview.kpis.mixes} mixes`}>
                <DataTable
                  columns={jobColumns.filter((column) => column.key !== 'actions')}
                  rows={overview.recentJobs}
                  rowKey={(row) => row.id}
                  density="compact"
                  emptyTitle="No processing jobs"
                />
              </ContentCard>
              <ContentCard title="Recent mixes" subtitle="Latest Mixhive user mixes">
                <DataTable
                  columns={[
                    {
                      key: 'title',
                      header: 'Mix',
                      render: (row) => (
                        <span className="ov-table-main">
                          <strong>{row.title}</strong>
                          <small>{row.genre ?? 'No genre'} · {row.ownerName}</small>
                        </span>
                      ),
                    },
                    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                    { key: 'durationSeconds', header: 'Duration', align: 'right', render: (row) => `${Math.round(row.durationSeconds / 60)} min` },
                  ]}
                  rows={overview.recentMixes}
                  rowKey={(row) => row.id}
                  density="compact"
                  emptyTitle="No mixes"
                />
              </ContentCard>
            </div>
          </div>
        ) : null
      ) : null}

      {activeTab === 'jobs' ? (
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
              setTypeFilter('');
              setPage(1);
            }}
            actions={
              <ExportButton
                filename="mixhive-processing-jobs"
                columns={[
                  { key: 'type', header: 'Type' },
                  { key: 'status', header: 'Status' },
                  { key: 'attempts', header: 'Attempts' },
                  { key: 'error', header: 'Error' },
                ]}
                rows={(jobsQuery.data?.items ?? []).map((row) => ({ ...row }))}
              />
            }
          >
            <label className="ct-field">
              <span>Search</span>
              <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Job type or error" />
            </label>
            <label className="ct-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option>
                {JOB_STATUSES.map((status) => (
                  <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </label>
            <label className="ct-field">
              <span>Type</span>
              <input value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} placeholder="mix.render" />
            </label>
          </FilterBar>
          <DataTable
            columns={jobColumns}
            rows={jobsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={jobsQuery.isLoading || jobsQuery.isFetching}
            error={jobsQuery.isError ? describeApiError(jobsQuery.error) : null}
            onRetry={() => void jobsQuery.refetch()}
            emptyTitle="No processing jobs"
            caption="Mixhive processing jobs"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(jobsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="jobs" />
        </>
      ) : null}

      {activeTab === 'presets' ? (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
            {canManage ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setPresetOpen(true)}>
                New preset
              </button>
            ) : null}
          </div>
          <DataTable
            columns={presetColumns}
            rows={presetsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={presetsQuery.isLoading || presetsQuery.isFetching}
            error={presetsQuery.isError ? describeApiError(presetsQuery.error) : null}
            onRetry={() => void presetsQuery.refetch()}
            emptyTitle="No presets"
            caption="Mixhive presets"
          />
        </>
      ) : null}

      {activeTab === 'reports' ? (
        reportsQuery.isLoading ? (
          <OverviewLoading label="Loading Mixhive reports…" />
        ) : reportsQuery.isError ? (
          <OverviewError message={describeApiError(reportsQuery.error)} onRetry={() => void reportsQuery.refetch()} />
        ) : reports ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="ct-grid-2">
              <ContentCard title="Bookings by status" subtitle="Counts and booking value">
                <DataTable
                  columns={[
                    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                    { key: 'count', header: 'Count', align: 'right', render: (row) => formatNumber(row.count) },
                    { key: 'amountMinor', header: 'Value', align: 'right', render: (row) => money(row.amountMinor) },
                  ]}
                  rows={reports.bookingsByStatus}
                  rowKey={(row) => row.status}
                  density="compact"
                  emptyTitle="No bookings"
                />
              </ContentCard>
              <ContentCard title="Orders by status" subtitle="Marketplace order totals">
                <DataTable
                  columns={[
                    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                    { key: 'count', header: 'Count', align: 'right', render: (row) => formatNumber(row.count) },
                    { key: 'totalMinor', header: 'Total', align: 'right', render: (row) => money(row.totalMinor) },
                  ]}
                  rows={reports.ordersByStatus}
                  rowKey={(row) => row.status}
                  density="compact"
                  emptyTitle="No orders"
                />
              </ContentCard>
            </div>
            <div className="ct-grid-2">
              <ContentCard title="Academy summary" subtitle="Enrolments, quiz attempts and valid certificates">
                <div className="ct-kv">
                  <div><span>Enrolments</span><strong>{formatNumber(reports.academy.enrollments)}</strong></div>
                  <div><span>Completed</span><strong>{formatNumber(reports.academy.completed)}</strong></div>
                  <div><span>Quiz attempts</span><strong>{formatNumber(reports.academy.quizAttempts)}</strong></div>
                  <div><span>Valid certificates</span><strong>{formatNumber(reports.academy.certificatesValid)}</strong></div>
                </div>
              </ContentCard>
              <ContentCard title="Rescue by status" subtitle="Rescue request pipeline">
                <DataTable
                  columns={[
                    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                    { key: 'count', header: 'Count', align: 'right', render: (row) => formatNumber(row.count) },
                  ]}
                  rows={reports.rescueByStatus}
                  rowKey={(row) => row.status}
                  density="compact"
                  emptyTitle="No rescue requests"
                />
              </ContentCard>
            </div>
            <ContentCard title="Top DJs" subtitle="Bookings and completed value">
              <DataTable
                columns={[
                  { key: 'stageName', header: 'DJ' },
                  { key: 'bookings', header: 'Bookings', align: 'right', render: (row) => formatNumber(row.bookings) },
                  { key: 'completed', header: 'Completed', align: 'right', render: (row) => formatNumber(row.completed) },
                  { key: 'valueMinor', header: 'Completed value', align: 'right', render: (row) => money(row.valueMinor) },
                ]}
                rows={reports.topDjs}
                rowKey={(row) => row.stageName}
                density="compact"
                emptyTitle="No DJs"
              />
            </ContentCard>
          </div>
        ) : null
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
        open={presetOpen}
        title="New Mixhive preset"
        description="Create a preset key and parameters."
        onClose={() => setPresetOpen(false)}
        onSubmit={async (form) => {
          const rawParams = String(form.get('params') ?? '').trim();
          let params: Record<string, unknown> = {};
          if (rawParams) params = JSON.parse(rawParams) as Record<string, unknown>;
          await actionMutation.mutateAsync({
            url: '/mixhive/presets',
            body: {
              key: String(form.get('key') ?? ''),
              name: String(form.get('name') ?? ''),
              description: String(form.get('description') ?? '') || undefined,
              params,
              sortOrder: Number(form.get('sortOrder') ?? 0),
              isActive: true,
              reason: String(form.get('reason') ?? ''),
            },
          });
          setPresetOpen(false);
        }}
      >
        <label className="ct-field"><span>Key</span><input name="key" placeholder="afro-house-night" required /></label>
        <label className="ct-field"><span>Name</span><input name="name" placeholder="Afro House Night" required /></label>
        <label className="ct-field"><span>Description</span><input name="description" /></label>
        <label className="ct-field"><span>Parameters (JSON)</span><textarea name="params" rows={2} defaultValue="{}" /></label>
        <label className="ct-field"><span>Sort order</span><input name="sortOrder" type="number" min={0} defaultValue={10} /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
