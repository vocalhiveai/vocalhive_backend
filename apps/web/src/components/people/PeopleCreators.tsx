'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeCheck, Clock, MicVocal, RefreshCw, Star, TrendingUp } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type { PeopleCreatorListItem } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatMinor, formatNumber } from '@/components/overview/format';
import {
  ActionDialog,
  PeopleKpi,
  PeopleStatusBadge,
  PeopleTabs,
  PersonCell,
  resolveTab,
  usePermissions,
} from './PeopleUi';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'verified', label: 'Verified' },
  { key: 'pending-approval', label: 'Pending Approval' },
  { key: 'top-earners', label: 'Top Earners' },
] as const;

interface CreatorsMeta extends ListMeta {
  stats?: { total: number; verified: number; pendingApproval: number; topEarningsMinor: string };
}

type CreatorAction = 'verify' | 'reject' | 'suspend' | 'feature';

interface CreatorDialogState {
  kind: CreatorAction;
  creator: PeopleCreatorListItem;
}

const EXPORT_COLUMNS = [
  { key: 'displayName', header: 'Creator' },
  { key: 'handle', header: 'Handle' },
  { key: 'creatorType', header: 'Type' },
  { key: 'status', header: 'Status' },
  { key: 'followersCount', header: 'Followers' },
  { key: 'totalEarningsMinor', header: 'Total earnings (minor units)' },
  { key: 'featured', header: 'Featured' },
  { key: 'createdAt', header: 'Created' },
];

export default function PeopleCreators() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<CreatorDialogState | null>(null);

  useEffect(() => {
    setPage(1);
  }, [activeTab]);

  const status = activeTab === 'verified' ? 'verified' : activeTab === 'pending-approval' ? 'pending' : undefined;
  const sort = activeTab === 'top-earners' ? 'earnings' : 'newest';

  const query = useQuery({
    queryKey: ['people', 'creators', page, pageSize, search, sort, status],
    queryFn: () =>
      apiList<PeopleCreatorListItem>('/people/creators', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status, sort },
      }),
    placeholderData: (previous) => previous,
  });

  const mutation = useMutation({
    mutationFn: (input: { kind: CreatorAction; id: string; reason?: string; featured?: boolean }) => {
      const body =
        input.kind === 'feature'
          ? { featured: input.featured ?? true }
          : input.kind === 'verify'
            ? {}
            : { reason: input.reason };
      return apiRequest<PeopleCreatorListItem>(`/people/creators/${input.id}/${input.kind}`, {
        method: 'POST',
        body,
      });
    },
    onSuccess: (_, variables) => {
      const labels: Record<CreatorAction, string> = {
        verify: 'Creator verified.',
        reject: 'Creator application rejected.',
        suspend: 'Creator suspended.',
        feature: variables.featured ? 'Creator featured.' : 'Creator removed from featured.',
      };
      toast.success(labels[variables.kind]);
      void queryClient.invalidateQueries({ queryKey: ['people', 'creators'] });
      void queryClient.invalidateQueries({ queryKey: ['people', 'creator', variables.id] });
    },
  });

  const data = query.data;
  const meta = data?.meta as CreatorsMeta | undefined;
  const stats = meta?.stats ?? { total: 0, verified: 0, pendingApproval: 0, topEarningsMinor: '0' };
  const canManage = can('people.creators.manage');

  const columns: DataTableColumn<PeopleCreatorListItem>[] = [
    {
      key: 'displayName',
      header: 'Creator',
      sortable: true,
      render: (row) => (
        <Link href={`/people/creators/${row.id}`} className="pp-person-link">
          <PersonCell name={row.displayName} handle={row.handle} sample={row.isSample} />
        </Link>
      ),
    },
    { key: 'creatorType', header: 'Type', width: '110px', sortable: true },
    {
      key: 'status',
      header: 'Verification',
      width: '130px',
      render: (row) => (
        <span className="ov-table-main">
          <PeopleStatusBadge status={row.status} />
          {row.featured ? <small><Star size={11} aria-hidden="true" /> Featured</small> : null}
        </span>
      ),
    },
    {
      key: 'followersCount',
      header: 'Followers',
      width: '110px',
      align: 'right',
      sortable: true,
      render: (row) => formatNumber(row.followersCount),
    },
    {
      key: 'totalEarningsMinor',
      header: 'Earnings',
      width: '140px',
      align: 'right',
      sortable: true,
      render: (row) => formatMinor(Number(row.totalEarningsMinor), row.currency),
    },
    {
      key: 'createdAt',
      header: 'Joined',
      width: '150px',
      render: (row) => <span className="ov-mono">{formatDateTime(row.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '250px',
      align: 'right',
      render: (row) => (
        <div className="pp-actions">
          <Link href={`/people/creators/${row.id}`} className="pp-action-btn">
            Details
          </Link>
          {canManage ? (
            <>
              {row.status !== 'verified' ? (
                <button type="button" className="pp-action-btn" onClick={() => setDialog({ kind: 'verify', creator: row })}>
                  Verify
                </button>
              ) : null}
              {row.status !== 'rejected' ? (
                <button type="button" className="pp-action-btn is-danger" onClick={() => setDialog({ kind: 'reject', creator: row })}>
                  Reject
                </button>
              ) : null}
              {row.status !== 'suspended' ? (
                <button type="button" className="pp-action-btn is-danger" onClick={() => setDialog({ kind: 'suspend', creator: row })}>
                  Suspend
                </button>
              ) : null}
              <button type="button" className="pp-action-btn" onClick={() => setDialog({ kind: 'feature', creator: row })}>
                {row.featured ? 'Unfeature' : 'Feature'}
              </button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const exportRows = (data?.items ?? []).map((creator) => ({
    displayName: creator.displayName,
    handle: creator.handle,
    creatorType: creator.creatorType,
    status: creator.status,
    followersCount: creator.followersCount,
    totalEarningsMinor: creator.totalEarningsMinor,
    featured: creator.featured ? 'yes' : 'no',
    createdAt: creator.createdAt,
  }));

  const dialogMeta = dialog
    ? {
        verify: { title: `Verify ${dialog.creator.displayName}`, copy: 'The creator can publish and earn on VocalHive.', label: 'Verify creator', mode: 'none' as const, tone: 'primary' as const },
        reject: { title: `Reject ${dialog.creator.displayName}`, copy: 'The applicant sees this reason in their creator application.', label: 'Reject application', mode: 'required' as const, tone: 'danger' as const },
        suspend: { title: `Suspend ${dialog.creator.displayName}`, copy: 'Suspension hides the creator from active earning and publishing.', label: 'Suspend creator', mode: 'required' as const, tone: 'danger' as const },
        feature: {
          title: dialog.creator.featured ? `Unfeature ${dialog.creator.displayName}` : `Feature ${dialog.creator.displayName}`,
          copy: dialog.creator.featured ? 'The creator will no longer appear as featured.' : 'The creator appears in featured creator placements.',
          label: dialog.creator.featured ? 'Unfeature creator' : 'Feature creator',
          mode: 'none' as const,
          tone: 'primary' as const,
        },
      }[dialog.kind]
    : null;

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="People & Access"
        title="Creators"
        subtitle="Verify creator applications, promote featured creators and review earnings."
        actions={
          <>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {query.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <ExportButton filename="people-creators.csv" columns={EXPORT_COLUMNS} rows={exportRows} disabled={!data} />
          </>
        }
      />
      <PeopleTabs basePath="/people/creators" tabs={TABS} />

      <section className="ov-kpi-grid" aria-label="Creator indicators">
        <PeopleKpi label="Total creators" value={formatNumber(stats.total)} icon={MicVocal} color="#6d3ee8" />
        <PeopleKpi label="Verified" value={formatNumber(stats.verified)} icon={BadgeCheck} color="#0b815a" />
        <PeopleKpi label="Pending approval" value={formatNumber(stats.pendingApproval)} icon={Clock} color="#d97706" />
        <PeopleKpi label="Top earnings" value={formatMinor(Number(stats.topEarningsMinor), 'NGN')} icon={TrendingUp} color="#2f5be0" />
      </section>

      <FilterBar
        label="Creator filters"
        onSubmit={() => {
          setSearch(searchDraft.trim());
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setPage(1);
        }}
      >
        <label>
          <span>Search</span>
          <input
            type="search"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Creator name, handle or email"
          />
        </label>
      </FilterBar>

      {query.isLoading && !data ? (
        <OverviewLoading label="Loading creators…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh creators: {describeApiError(query.error)}
            </div>
          ) : null}
          <div className="pp-card">
            <DataTable
              columns={columns}
              rows={data?.items ?? []}
              rowKey={(row) => row.id}
              loading={query.isFetching}
              caption="Creators"
              emptyTitle="No creators match these filters"
              emptyDescription="Try another tab or clear the search."
            />
            <Pagination
              page={page}
              pageSize={pageSize}
              total={meta?.total ?? 0}
              itemLabel="creators"
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              pageSizeOptions={[10, 20, 50, 100]}
            />
          </div>
        </>
      )}

      <ActionDialog
        open={dialog !== null}
        title={dialogMeta?.title ?? ''}
        description={dialogMeta?.copy}
        confirmLabel={dialogMeta?.label ?? 'Confirm'}
        reasonMode={dialogMeta?.mode ?? 'none'}
        reasonLabel={dialog?.kind === 'reject' ? 'Rejection reason' : 'Suspension reason'}
        tone={dialogMeta?.tone ?? 'primary'}
        onClose={() => setDialog(null)}
        onConfirm={async ({ reason }) => {
          if (!dialog) return;
          await mutation.mutateAsync({
            kind: dialog.kind,
            id: dialog.creator.id,
            reason,
            ...(dialog.kind === 'feature' ? { featured: !dialog.creator.featured } : {}),
          });
        }}
      />
    </div>
  );
}
