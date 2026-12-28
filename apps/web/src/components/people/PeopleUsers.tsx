'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RefreshCw, ShieldCheck, UserCheck, UserX, Users } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type { PeopleUserListItem } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatNumber } from '@/components/overview/format';
import {
  ActionDialog,
  PeopleKpi,
  PeopleStatusBadge,
  PeopleTabs,
  PersonCell,
  resolveTab,
  walletBalance,
  usePermissions,
} from './PeopleUi';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'kyc-pending', label: 'KYC Pending' },
] as const;

interface UsersMeta extends ListMeta {
  stats?: { total: number; active: number; suspended: number; kycPending: number };
}

interface UserDialogState {
  kind: 'suspend' | 'reactivate';
  user: PeopleUserListItem;
}

const EXPORT_COLUMNS = [
  { key: 'fullName', header: 'User' },
  { key: 'handle', header: 'Handle' },
  { key: 'email', header: 'Email' },
  { key: 'phone', header: 'Phone' },
  { key: 'status', header: 'Status' },
  { key: 'kycTier', header: 'KYC tier' },
  { key: 'kycStatus', header: 'KYC status' },
  { key: 'joinedAt', header: 'Joined' },
];

export default function PeopleUsers() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [dialog, setDialog] = useState<UserDialogState | null>(null);

  useEffect(() => {
    setPage(1);
  }, [activeTab]);

  const status = activeTab === 'active' ? 'active' : activeTab === 'suspended' ? 'suspended' : undefined;
  const kycStatus = activeTab === 'kyc-pending' ? 'pending' : undefined;

  const query = useQuery({
    queryKey: ['people', 'users', page, pageSize, search, sort, status, kycStatus],
    queryFn: () =>
      apiList<PeopleUserListItem>('/people/users', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status, kycStatus, sort },
      }),
    placeholderData: (previous) => previous,
  });

  const mutation = useMutation({
    mutationFn: (input: { kind: 'suspend' | 'reactivate'; id: string; reason?: string }) =>
      apiRequest<PeopleUserListItem>(`/people/users/${input.id}/${input.kind}`, {
        method: 'POST',
        body: input.reason ? { reason: input.reason } : {},
      }),
    onSuccess: (_, variables) => {
      toast.success(variables.kind === 'suspend' ? 'User suspended.' : 'User reactivated.');
      void queryClient.invalidateQueries({ queryKey: ['people', 'users'] });
      void queryClient.invalidateQueries({ queryKey: ['people', 'user', variables.id] });
    },
  });

  const data = query.data;
  const meta = data?.meta as UsersMeta | undefined;
  const stats = meta?.stats ?? { total: 0, active: 0, suspended: 0, kycPending: 0 };

  const columns: DataTableColumn<PeopleUserListItem>[] = [
    {
      key: 'fullName',
      header: 'User',
      sortable: true,
      render: (row) => (
        <Link href={`/people/users/${row.id}`} className="pp-person-link">
          <PersonCell name={row.fullName} handle={row.handle} sample={row.isSample} />
        </Link>
      ),
    },
    {
      key: 'email',
      header: 'Contact',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.email ?? '—'}</strong>
          <small>{row.phone ?? 'No phone'}</small>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: '120px',
      render: (row) => <PeopleStatusBadge status={row.status} />,
    },
    {
      key: 'kycTier',
      header: 'KYC',
      width: '130px',
      sortable: true,
      render: (row) => (
        <span className="ov-table-main">
          <strong>Tier {row.kycTier}</strong>
          <small>{row.kycStatus}</small>
        </span>
      ),
    },
    {
      key: 'wallets',
      header: 'Wallets',
      width: '190px',
      render: (row) =>
        row.wallets.length > 0 ? (
          <span className="pp-chips">
            {row.wallets.map((wallet) => (
              <span key={wallet.id} className="pp-wallet-chip" title={`${wallet.walletCode} · ${wallet.status}`}>
                {walletBalance(wallet)}
              </span>
            ))}
          </span>
        ) : (
          <span className="pp-muted">No wallet</span>
        ),
    },
    {
      key: 'joinedAt',
      header: 'Joined',
      width: '150px',
      render: (row) => <span className="ov-mono">{formatDateTime(row.joinedAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '200px',
      align: 'right',
      render: (row) => (
        <div className="pp-actions">
          <Link href={`/people/users/${row.id}`} className="pp-action-btn">
            Details
          </Link>
          {can('people.users.manage') ? (
            row.status === 'suspended' ? (
              <button
                type="button"
                className="pp-action-btn"
                onClick={() => setDialog({ kind: 'reactivate', user: row })}
              >
                Reactivate
              </button>
            ) : (
              <button
                type="button"
                className="pp-action-btn is-danger"
                onClick={() => setDialog({ kind: 'suspend', user: row })}
              >
                Suspend
              </button>
            )
          ) : null}
        </div>
      ),
    },
  ];

  const exportRows = (data?.items ?? []).map((user) => ({
    fullName: user.fullName,
    handle: user.handle,
    email: user.email ?? '',
    phone: user.phone ?? '',
    status: user.status,
    kycTier: user.kycTier,
    kycStatus: user.kycStatus,
    joinedAt: user.joinedAt,
  }));

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="People & Access"
        title="Users"
        subtitle="Find mobile users, review KYC, inspect wallets and suspend or reactivate accounts."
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
            <ExportButton filename="people-users.csv" columns={EXPORT_COLUMNS} rows={exportRows} disabled={!data} />
          </>
        }
      />
      <PeopleTabs basePath="/people/users" tabs={TABS} />

      <section className="ov-kpi-grid" aria-label="User indicators">
        <PeopleKpi label="Total users" value={formatNumber(stats.total)} icon={Users} color="#6d3ee8" />
        <PeopleKpi label="Active" value={formatNumber(stats.active)} icon={UserCheck} color="#0b815a" />
        <PeopleKpi label="Suspended" value={formatNumber(stats.suspended)} icon={UserX} color="#d92d2d" />
        <PeopleKpi label="KYC pending" value={formatNumber(stats.kycPending)} icon={ShieldCheck} color="#d97706" hint="Awaiting review" />
      </section>

      <FilterBar
        label="User filters"
        onSubmit={() => {
          setSearch(searchDraft.trim());
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setSort('newest');
          setPage(1);
        }}
        actions={
          <label className="filter-field">
            <span>Sort by</span>
            <select
              value={sort}
              onChange={(event) => {
                setSort(event.target.value);
                setPage(1);
              }}
            >
              <option value="newest">Newest</option>
              <option value="name">Name</option>
              <option value="last_active">Last active</option>
            </select>
          </label>
        }
      >
        <label>
          <span>Search</span>
          <input
            type="search"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Name, handle, email or phone"
          />
        </label>
      </FilterBar>

      {query.isLoading && !data ? (
        <OverviewLoading label="Loading users…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh users: {describeApiError(query.error)}
            </div>
          ) : null}
          <div className="pp-card">
            <DataTable
              columns={columns}
              rows={data?.items ?? []}
              rowKey={(row) => row.id}
              loading={query.isFetching}
              caption="Mobile users"
              emptyTitle="No users match these filters"
              emptyDescription="Try another tab or clear the search."
            />
            <Pagination
              page={page}
              pageSize={pageSize}
              total={meta?.total ?? 0}
              itemLabel="users"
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
        title={dialog?.kind === 'suspend' ? `Suspend ${dialog.user.fullName}` : 'Reactivate user'}
        description={
          dialog?.kind === 'suspend'
            ? 'The user cannot sign in or use the app until an admin reactivates the account.'
            : 'The user can sign in and use the app again.'
        }
        confirmLabel={dialog?.kind === 'suspend' ? 'Suspend user' : 'Reactivate user'}
        reasonMode={dialog?.kind === 'suspend' ? 'required' : 'optional'}
        tone={dialog?.kind === 'suspend' ? 'danger' : 'primary'}
        onClose={() => setDialog(null)}
        onConfirm={async ({ reason }) => {
          if (!dialog) return;
          await mutation.mutateAsync({ kind: dialog.kind, id: dialog.user.id, reason });
        }}
      />
    </div>
  );
}
