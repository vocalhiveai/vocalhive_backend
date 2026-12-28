'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Clock, Radio, RefreshCw, ShieldAlert, Store, Upload, Wallet } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type {
  DistributionDeliveryItem,
  DistributionHistory,
  DistributionReleaseDetail,
  DistributionReleaseItem,
  DistributionRoyaltyItem,
  DistributionSplitItem,
  DistributionStats,
  DistributionStoreItem,
  DistributionTakedownItem,
} from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentDrawer, ContentStatusBadge, coins, money, when } from './ContentUi';

const TABS = [
  { key: 'releases', label: 'Releases' },
  { key: 'delivery', label: 'Delivery' },
  { key: 'stores', label: 'Stores' },
  { key: 'royalties', label: 'Royalties' },
  { key: 'splits', label: 'Splits' },
  { key: 'takedowns', label: 'Takedowns' },
  { key: 'history', label: 'History' },
] as const;

const RELEASE_STATUSES = ['draft', 'submitted', 'in_review', 'approved', 'delivering', 'live', 'rejected', 'takedown_requested', 'taken_down'];
const DELIVERY_STATUSES = ['pending', 'processing', 'delivered', 'failed'];

type ActionState = {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  method?: 'POST' | 'PATCH';
  body?: Record<string, unknown>;
  stepUp?: boolean;
  tone?: 'primary' | 'danger';
};

export default function Distribution() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('content.distribution.manage');
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [storeEdit, setStoreEdit] = useState<DistributionStoreItem | null>(null);

  const statsQuery = useQuery({
    queryKey: ['content', 'distribution', 'stats'],
    queryFn: () => apiRequest<DistributionStats>('/distribution/stats'),
  });
  const releasesQuery = useQuery({
    queryKey: ['content', 'distribution', 'releases', page, pageSize, search, statusFilter],
    queryFn: () =>
      apiList<DistributionReleaseItem>('/distribution/releases', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status: statusFilter || undefined },
      }),
    enabled: activeTab === 'releases',
    placeholderData: (previous) => previous,
  });
  const deliveriesQuery = useQuery({
    queryKey: ['content', 'distribution', 'deliveries', page, pageSize, search, statusFilter],
    queryFn: () =>
      apiList<DistributionDeliveryItem>('/distribution/deliveries', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status: statusFilter || undefined },
      }),
    enabled: activeTab === 'delivery',
    placeholderData: (previous) => previous,
  });
  const storesQuery = useQuery({
    queryKey: ['content', 'distribution', 'stores'],
    queryFn: () => apiRequest<DistributionStoreItem[]>('/distribution/stores'),
    enabled: activeTab === 'stores',
  });
  const royaltiesQuery = useQuery({
    queryKey: ['content', 'distribution', 'royalties', page, pageSize, search, statusFilter],
    queryFn: () =>
      apiList<DistributionRoyaltyItem>('/distribution/royalties', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status: statusFilter || undefined },
      }),
    enabled: activeTab === 'royalties',
    placeholderData: (previous) => previous,
  });
  const splitsQuery = useQuery({
    queryKey: ['content', 'distribution', 'splits', page, pageSize, search, statusFilter],
    queryFn: () =>
      apiList<DistributionSplitItem>('/distribution/splits', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status: statusFilter || undefined },
      }),
    enabled: activeTab === 'splits',
    placeholderData: (previous) => previous,
  });
  const takedownsQuery = useQuery({
    queryKey: ['content', 'distribution', 'takedowns', page, pageSize, search, statusFilter],
    queryFn: () =>
      apiList<DistributionTakedownItem>('/distribution/takedowns', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status: statusFilter || undefined },
      }),
    enabled: activeTab === 'takedowns',
    placeholderData: (previous) => previous,
  });
  const historyQuery = useQuery({
    queryKey: ['content', 'distribution', 'history'],
    queryFn: () => apiRequest<DistributionHistory>('/distribution/history'),
    enabled: activeTab === 'history',
  });
  const detailQuery = useQuery({
    queryKey: ['content', 'distribution', 'release', detailId],
    queryFn: () => apiRequest<DistributionReleaseDetail>(`/distribution/releases/${detailId}`),
    enabled: Boolean(detailId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['content', 'distribution'] });
  const actionMutation = useMutation({
    mutationFn: ({ url, method, body, stepUpToken }: { url: string; method: 'POST' | 'PATCH'; body: Record<string, unknown>; stepUpToken?: string }) =>
      apiRequest(url, { method, body, stepUpToken }),
    onSuccess: () => {
      toast.success('Distribution updated');
      setAction(null);
      void invalidate();
    },
  });
  const storeMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiRequest(`/distribution/stores/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      toast.success('Store updated');
      setStoreEdit(null);
      void invalidate();
    },
  });

  const releaseColumns: DataTableColumn<DistributionReleaseItem>[] = [
    {
      key: 'title',
      header: 'Release',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small className="ct-mono">{row.reference} · {row.artistName} · {row.releaseType}</small>
        </span>
      ),
    },
    {
      key: 'userName',
      header: 'User',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>@{row.userHandle}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'feeCoins', header: 'Fee', align: 'right', render: (row) => <span>{coins(row.feeCoins)} {row.feeRefunded ? <span className="ct-pill">Refunded</span> : null}</span> },
    {
      key: 'delivery',
      header: 'Stores delivered',
      align: 'right',
      render: (row) => `${row.deliveredCount} / ${row.storeCount}`,
    },
    { key: 'releaseDate', header: 'Release date', render: (row) => row.releaseDate ?? '—' },
    ...([
          {
            key: 'actions',
            header: 'Actions',
            render: (row: DistributionReleaseItem) => (
              <span className="ct-row-actions">
                <button type="button" className="console-btn console-btn-secondary" onClick={() => setDetailId(row.id)}>
                  View
                </button>
                {canManage && ['submitted', 'in_review'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/distribution/releases/${row.id}/approve`,
                        title: `Approve ${row.reference}`,
                        description: 'Approved releases can move to store delivery.',
                        confirmLabel: 'Approve release',
                        body: {},
                      })
                    }
                  >
                    Approve
                  </button>
                ) : null}
                {canManage && ['submitted', 'in_review', 'approved'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/distribution/releases/${row.id}/reject`,
                        title: `Reject ${row.reference}`,
                        description: 'The creator receives the rejection reason.',
                        confirmLabel: 'Reject release',
                        tone: 'danger',
                        body: {},
                      })
                    }
                  >
                    Reject
                  </button>
                ) : null}
                {canManage && row.status === 'rejected' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/distribution/releases/${row.id}/resubmit`,
                        title: `Resubmit ${row.reference}`,
                        description: 'The release returns to the review queue.',
                        confirmLabel: 'Resubmit release',
                        body: {},
                      })
                    }
                  >
                    Resubmit
                  </button>
                ) : null}
                {canManage && BigInt(row.feeCoins) > 0n && !row.feeRefunded ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/distribution/releases/${row.id}/refund-fee`,
                        title: `Refund fee: ${row.reference}`,
                        description: `Return ${coins(row.feeCoins)} to the creator through the finance ledger.`,
                        confirmLabel: 'Refund distribution fee',
                        tone: 'danger',
                        stepUp: true,
                        body: {},
                      })
                    }
                  >
                    Refund fee
                  </button>
                ) : null}
              </span>
            ),
          },
        ]),
  ];

  const deliveryColumns: DataTableColumn<DistributionDeliveryItem>[] = [
    {
      key: 'releaseTitle',
      header: 'Release',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.releaseTitle}</strong>
          <small className="ct-mono">{row.releaseReference}</small>
        </span>
      ),
    },
    { key: 'storeName', header: 'Store' },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'attempt', header: 'Attempt', align: 'right' },
    { key: 'providerRef', header: 'Provider ref', render: (row) => <span className="ct-mono">{row.providerRef ?? '—'}</span> },
    { key: 'error', header: 'Error', render: (row) => row.error ?? '—' },
    { key: 'finishedAt', header: 'Finished', render: (row) => when(row.finishedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: DistributionDeliveryItem) =>
              row.status !== 'delivered' ? (
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/distribution/deliveries/${row.id}/retry`,
                      title: `Retry delivery to ${row.storeName}`,
                      description: `This retries release ${row.releaseReference} for ${row.storeName}. When all stores are delivered the release goes live.`,
                      confirmLabel: 'Retry delivery',
                      body: {},
                    })
                  }
                >
                  Retry
                </button>
              ) : (
                <span className="ct-pill">Complete</span>
              ),
          },
        ]
      : []),
  ];

  const storeColumns: DataTableColumn<DistributionStoreItem>[] = [
    {
      key: 'name',
      header: 'Store',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small className="ct-mono">{row.key}</small>
        </span>
      ),
    },
    { key: 'enabled', header: 'Status', render: (row) => <ContentStatusBadge status={row.enabled ? 'active' : 'disabled'} /> },
    { key: 'leadTimeDays', header: 'Lead time', align: 'right', render: (row) => `${row.leadTimeDays} days` },
    { key: 'deliveryCount', header: 'Deliveries', align: 'right', render: (row) => formatNumber(row.deliveryCount) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: DistributionStoreItem) => (
              <span className="ct-row-actions">
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/distribution/stores/${row.id}`,
                      title: `${row.enabled ? 'Disable' : 'Enable'} ${row.name}`,
                      description: 'Disabled stores do not receive new deliveries.',
                      confirmLabel: row.enabled ? 'Disable store' : 'Enable store',
                      method: 'PATCH',
                      tone: row.enabled ? 'danger' : 'primary',
                      body: { enabled: !row.enabled },
                    })
                  }
                >
                  {row.enabled ? 'Disable' : 'Enable'}
                </button>
                <button type="button" className="console-btn console-btn-secondary" onClick={() => setStoreEdit(row)}>
                  Lead time
                </button>
              </span>
            ),
          },
        ]
      : []),
  ];

  const royaltyColumns: DataTableColumn<DistributionRoyaltyItem>[] = [
    {
      key: 'userName',
      header: 'Creator',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>{row.releaseTitle ?? 'Multiple releases'} · {row.platform ?? 'All platforms'}</small>
        </span>
      ),
    },
    { key: 'period', header: 'Period', render: (row) => `${row.periodStart} to ${row.periodEnd}` },
    { key: 'streams', header: 'Streams', align: 'right', render: (row) => formatNumber(Number(row.streams)) },
    { key: 'grossMinor', header: 'Gross', align: 'right', render: (row) => money(row.grossMinor, row.currency) },
    { key: 'netMinor', header: 'Net', align: 'right', render: (row) => money(row.netMinor, row.currency) },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'paidAt', header: 'Paid', render: (row) => when(row.paidAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: DistributionRoyaltyItem) =>
              row.status !== 'paid' ? (
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/distribution/royalties/${row.id}/pay`,
                      title: `Mark royalty statement paid`,
                      description: `Mark ${money(row.netMinor, row.currency)} for ${row.userName} as paid.`,
                      confirmLabel: 'Mark paid',
                      stepUp: true,
                      body: {},
                    })
                  }
                >
                  Mark paid
                </button>
              ) : (
                <span className="ct-pill">Paid</span>
              ),
          },
        ]
      : []),
  ];

  const splitColumns: DataTableColumn<DistributionSplitItem>[] = [
    {
      key: 'payeeName',
      header: 'Payee',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.payeeName}</strong>
          <small>{row.role ?? 'Contributor'} · {row.trackTitle ?? row.releaseTitle ?? 'No linked work'}</small>
        </span>
      ),
    },
    { key: 'percent', header: 'Share', align: 'right', render: (row) => `${row.percent}%` },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'approvedAt', header: 'Approved', render: (row) => when(row.approvedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: DistributionSplitItem) =>
              row.status === 'pending' ? (
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/distribution/splits/${row.id}/approve`,
                      title: `Approve split for ${row.payeeName}`,
                      description: `This approves a ${row.percent}% share.`,
                      confirmLabel: 'Approve split',
                      body: {},
                    })
                  }
                >
                  Approve
                </button>
              ) : (
                <span className="ct-pill">{row.status}</span>
              ),
          },
        ]
      : []),
  ];

  const takedownColumns: DataTableColumn<DistributionTakedownItem>[] = [
    {
      key: 'reason',
      header: 'Takedown request',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.releaseTitle ?? row.trackTitle ?? 'Unknown content'}</strong>
          <small>{row.reason}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Requested', render: (row) => when(row.createdAt) },
    { key: 'decidedAt', header: 'Decided', render: (row) => when(row.decidedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: DistributionTakedownItem) =>
              row.status === 'pending' ? (
                <span className="ct-row-actions">
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/distribution/takedowns/${row.id}/approve`,
                        title: 'Approve takedown',
                        description: 'The release or track is marked taken down.',
                        confirmLabel: 'Approve takedown',
                        tone: 'danger',
                        body: {},
                      })
                    }
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/distribution/takedowns/${row.id}/reject`,
                        title: 'Reject takedown',
                        description: 'The content stays live.',
                        confirmLabel: 'Reject takedown',
                        body: {},
                      })
                    }
                  >
                    Reject
                  </button>
                </span>
              ) : (
                <span className="ct-pill">{row.status}</span>
              ),
          },
        ]
      : []),
  ];

  const stats = statsQuery.data;
  const activeQuery = activeTab === 'releases' ? releasesQuery : activeTab === 'delivery' ? deliveriesQuery : activeTab === 'royalties' ? royaltiesQuery : activeTab === 'splits' ? splitsQuery : takedownsQuery;
  const meta = activeQuery.data?.meta as ListMeta | undefined;
  const total = Number(meta?.total ?? 0);
  const showFilters = ['releases', 'delivery', 'royalties', 'splits', 'takedowns'].includes(activeTab);
  const statusOptions = activeTab === 'releases' ? RELEASE_STATUSES : activeTab === 'delivery' ? DELIVERY_STATUSES : ['pending', 'paid', 'failed', 'approved', 'rejected'];
  const detail = detailQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#0ea5e9' } as CSSProperties}>
      <PageHead
        eyebrow="Content"
        title="Distribution"
        subtitle="Release review, per-store delivery, royalties, splits, takedowns and fee history."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void invalidate()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      {stats ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="Active releases" value={formatNumber(stats.activeReleases)} icon={Upload} color="#0ea5e9" />
          <PeopleKpi label="Stores delivered" value={formatNumber(stats.deliveredPlatforms)} icon={Store} color="#0b815a" />
          <PeopleKpi label="Pending deliveries" value={formatNumber(stats.pendingDeliveries)} icon={Clock} color="#f59e0b" />
          <PeopleKpi label="Royalties (30d)" value={money(stats.royalties30dMinor)} icon={Wallet} color="#6d3ee8" />
        </div>
      ) : null}
      <PeopleTabs basePath="/content/distribution" tabs={TABS} />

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
          actions={
            activeTab === 'releases' ? (
              <ExportButton
                filename="distribution-releases"
                columns={[
                  { key: 'reference', header: 'Reference' },
                  { key: 'title', header: 'Title' },
                  { key: 'userName', header: 'User' },
                  { key: 'status', header: 'Status' },
                  { key: 'feeCoins', header: 'Fee coins' },
                ]}
                rows={(releasesQuery.data?.items ?? []).map((row) => ({ ...row }))}
              />
            ) : null
          }
        >
          <label className="ct-field">
            <span>Search</span>
            <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Release, creator, store or platform" />
          </label>
          <label className="ct-field">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              {statusOptions.map((item) => (
                <option key={item} value={item}>{item.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </label>
        </FilterBar>
      ) : null}

      {activeTab === 'releases' ? (
        <>
          <DataTable
            columns={releaseColumns}
            rows={releasesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={releasesQuery.isLoading || releasesQuery.isFetching}
            error={releasesQuery.isError ? describeApiError(releasesQuery.error) : null}
            onRetry={() => void releasesQuery.refetch()}
            emptyTitle="No releases found"
            caption="Distribution releases"
          />
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="releases" />
        </>
      ) : null}

      {activeTab === 'delivery' ? (
        <>
          <DataTable
            columns={deliveryColumns}
            rows={deliveriesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={deliveriesQuery.isLoading || deliveriesQuery.isFetching}
            error={deliveriesQuery.isError ? describeApiError(deliveriesQuery.error) : null}
            onRetry={() => void deliveriesQuery.refetch()}
            emptyTitle="No store deliveries"
            caption="Per-store deliveries"
          />
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="deliveries" />
        </>
      ) : null}

      {activeTab === 'stores' ? (
        storesQuery.isLoading ? (
          <OverviewLoading label="Loading stores…" />
        ) : storesQuery.isError ? (
          <OverviewError message={describeApiError(storesQuery.error)} onRetry={() => void storesQuery.refetch()} />
        ) : (
          <DataTable columns={storeColumns} rows={storesQuery.data ?? []} rowKey={(row) => row.id} emptyTitle="No stores" caption="Distribution stores" />
        )
      ) : null}

      {activeTab === 'royalties' ? (
        <>
          <DataTable
            columns={royaltyColumns}
            rows={royaltiesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={royaltiesQuery.isLoading || royaltiesQuery.isFetching}
            error={royaltiesQuery.isError ? describeApiError(royaltiesQuery.error) : null}
            onRetry={() => void royaltiesQuery.refetch()}
            emptyTitle="No royalty statements"
            caption="Royalty statements"
          />
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="statements" />
        </>
      ) : null}

      {activeTab === 'splits' ? (
        <>
          <DataTable
            columns={splitColumns}
            rows={splitsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={splitsQuery.isLoading || splitsQuery.isFetching}
            error={splitsQuery.isError ? describeApiError(splitsQuery.error) : null}
            onRetry={() => void splitsQuery.refetch()}
            emptyTitle="No royalty splits"
            caption="Royalty splits"
          />
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="splits" />
        </>
      ) : null}

      {activeTab === 'takedowns' ? (
        <>
          <DataTable
            columns={takedownColumns}
            rows={takedownsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={takedownsQuery.isLoading || takedownsQuery.isFetching}
            error={takedownsQuery.isError ? describeApiError(takedownsQuery.error) : null}
            onRetry={() => void takedownsQuery.refetch()}
            emptyTitle="No takedown requests"
            caption="Takedown requests"
          />
          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="requests" />
        </>
      ) : null}

      {activeTab === 'history' ? (
        historyQuery.isLoading ? (
          <OverviewLoading label="Loading distribution history…" />
        ) : historyQuery.isError ? (
          <OverviewError message={describeApiError(historyQuery.error)} onRetry={() => void historyQuery.refetch()} />
        ) : historyQuery.data ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <ContentCard title="Status history" subtitle="Release status transitions" actions={<Radio size={16} aria-hidden="true" />}>
              <DataTable
                columns={[
                  {
                    key: 'releaseTitle',
                    header: 'Release',
                    render: (row) => (
                      <span className="ov-table-main">
                        <strong>{row.releaseTitle}</strong>
                        <small className="ct-mono">{row.releaseReference}</small>
                      </span>
                    ),
                  },
                  { key: 'transition', header: 'Transition', render: (row) => `${row.fromStatus ?? 'new'} → ${row.toStatus}` },
                  { key: 'note', header: 'Note', render: (row) => row.note ?? '—' },
                  { key: 'actorType', header: 'Actor' },
                  { key: 'createdAt', header: 'When', render: (row) => when(row.createdAt) },
                ]}
                rows={historyQuery.data.events}
                rowKey={(row) => row.id}
                emptyTitle="No status events"
                density="compact"
                caption="Distribution status history"
              />
            </ContentCard>
            <ContentCard title="Fee history" subtitle="Distribution fee quotes and refunds" actions={<ShieldAlert size={16} aria-hidden="true" />}>
              <DataTable
                columns={[
                  {
                    key: 'releaseTitle',
                    header: 'Release',
                    render: (row) => (
                      <span className="ov-table-main">
                        <strong>{row.releaseTitle}</strong>
                        <small className="ct-mono">{row.releaseReference}</small>
                      </span>
                    ),
                  },
                  { key: 'coins', header: 'Fee', align: 'right', render: (row) => coins(row.coins) },
                  { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                  { key: 'transactionId', header: 'Transaction', render: (row) => <span className="ct-mono">{row.transactionId ?? '—'}</span> },
                  { key: 'createdAt', header: 'When', render: (row) => when(row.createdAt) },
                ]}
                rows={historyQuery.data.fees}
                rowKey={(row) => row.id}
                emptyTitle="No fee history"
                density="compact"
                caption="Distribution fee history"
              />
            </ContentCard>
          </div>
        ) : null
      ) : null}

      <ContentDrawer
        open={Boolean(detailId)}
        title={detail?.title ?? 'Release detail'}
        subtitle={detail ? `${detail.reference} · ${detail.artistName}` : 'Loading release…'}
        onClose={() => setDetailId(null)}
      >
              {detailQuery.isLoading ? (
                <OverviewLoading label="Loading release…" />
              ) : detailQuery.isError ? (
                <OverviewError message={describeApiError(detailQuery.error)} onRetry={() => void detailQuery.refetch()} />
              ) : detail ? (
                <div style={{ display: 'grid', gap: 16 }}>
                  <dl className="ct-detail-list">
                    <div><dt>Status</dt><dd><ContentStatusBadge status={detail.status} /></dd></div>
                    <div><dt>Creator</dt><dd>{detail.userName} (@{detail.userHandle})</dd></div>
                    <div><dt>Fee</dt><dd>{coins(detail.feeCoins)} {detail.feeRefunded ? '(refunded)' : ''}</dd></div>
                    <div><dt>UPC / Release date</dt><dd>{detail.upc ?? '—'} · {detail.releaseDate ?? '—'}</dd></div>
                    <div><dt>Rights confirmed</dt><dd>{detail.rightsConfirmed ? 'Yes' : 'No'}</dd></div>
                    <div><dt>Profile</dt><dd>{detail.profile ? `${detail.profile.artistName}${detail.profile.labelName ? ` · ${detail.profile.labelName}` : ''}` : 'Not completed'}</dd></div>
                    <div><dt>Rejection reason</dt><dd>{detail.rejectionReason ?? '—'}</dd></div>
                  </dl>
                  <ContentCard title="Tracks" subtitle={`${detail.tracks.length} track(s)`}>
                    {detail.tracks.length === 0 ? <p className="ct-empty">No tracks linked.</p> : (
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: 'grid', gap: 4 }}>
                        {detail.tracks.map((track) => <li key={track.id}>{track.position}. {track.title} — {track.artistName}</li>)}
                      </ul>
                    )}
                  </ContentCard>
                  <ContentCard title="Store delivery" subtitle="Platform status">
                    {detail.platforms.length === 0 ? <p className="ct-empty">No stores selected.</p> : (
                      <DataTable
                        columns={[
                          { key: 'storeName', header: 'Store' },
                          { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                          { key: 'deliveredAt', header: 'Delivered', render: (row) => when(row.deliveredAt) },
                          { key: 'error', header: 'Error', render: (row) => row.error ?? '—' },
                        ]}
                        rows={detail.platforms}
                        rowKey={(row) => row.id}
                        density="compact"
                      />
                    )}
                  </ContentCard>
                  <ContentCard title="History" subtitle="Release events">
                    {detail.events.length === 0 ? <p className="ct-empty">No events yet.</p> : (
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: 'grid', gap: 6 }}>
                        {detail.events.map((event) => (
                          <li key={event.id}>{when(event.createdAt)} · {event.fromStatus ?? 'new'} → {event.toStatus} {event.note ? `— ${event.note}` : ''}</li>
                        ))}
                      </ul>
                    )}
                  </ContentCard>
                </div>
              ) : null}
      </ContentDrawer>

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
        }}
      />

      <FormDialog
        open={Boolean(storeEdit)}
        title={storeEdit ? `Lead time: ${storeEdit.name}` : 'Lead time'}
        description="Store lead time in days, from 1 to 90."
        onClose={() => setStoreEdit(null)}
        onSubmit={async (form) => {
          if (!storeEdit) return;
          await storeMutation.mutateAsync({
            id: storeEdit.id,
            body: {
              leadTimeDays: Number(form.get('leadTimeDays') ?? storeEdit.leadTimeDays),
              reason: String(form.get('reason') ?? ''),
            },
          });
        }}
      >
        <label className="ct-field">
          <span>Lead time (days)</span>
          <input name="leadTimeDays" type="number" min={1} max={90} defaultValue={storeEdit?.leadTimeDays ?? 7} required />
        </label>
        <label className="ct-field">
          <span>Reason</span>
          <textarea name="reason" rows={2} required minLength={2} />
        </label>
      </FormDialog>
    </div>
  );
}
