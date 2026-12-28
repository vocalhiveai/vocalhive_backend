'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Banknote, Clock, Coins, Lock, Plus, RefreshCw, Snowflake, WalletCards } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type { FinanceWalletListItem } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatMinor, formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { FinanceStatusBadge, WalletAdjustDialog, walletAmount } from './FinanceUi';

const CASH_TABS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'frozen', label: 'Frozen' },
  { key: 'zero-balance', label: 'Zero balance' },
] as const;

const COIN_TABS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'frozen', label: 'Frozen' },
] as const;

interface WalletStats {
  totalBalanceMinor: string;
  activeWallets: number;
  frozenWallets: number;
  newIn30d: number;
  heldCoins: string;
}

interface WalletListMeta extends ListMeta {
  stats?: WalletStats;
}

interface WalletOverview {
  products: Array<{ product: string; outflowMinor: string; feesMinor: string; inflowMinor: string }>;
}

interface UserOption {
  id: string;
  fullName: string;
  handle: string;
  email: string | null;
}

type WalletDialog =
  | { kind: 'freeze' | 'unfreeze'; wallet: FinanceWalletListItem }
  | { kind: 'adjust'; wallet: FinanceWalletListItem };

const EXPORT_COLUMNS = [
  { key: 'walletCode', header: 'Wallet ID' },
  { key: 'userName', header: 'User' },
  { key: 'userHandle', header: 'Handle' },
  { key: 'balanceMinor', header: 'Balance (minor units)' },
  { key: 'currency', header: 'Currency' },
  { key: 'status', header: 'Status' },
  { key: 'freezeReason', header: 'Freeze reason' },
  { key: 'lastActivityAt', header: 'Last activity' },
];

export default function FinanceWalletList({ kind }: { kind: 'cash' | 'coin' }) {
  const searchParams = useSearchParams();
  const tabs = kind === 'cash' ? CASH_TABS : COIN_TABS;
  const activeTab = resolveTab(tabs, searchParams.get('tab'));
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>(activeTab);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<WalletDialog | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    setStatusFilter(activeTab);
    setPage(1);
  }, [activeTab]);

  const canManage = can('finance.wallets.manage');
  const canAdjust = can('finance.wallets.adjust');

  const query = useQuery({
    queryKey: ['finance', 'wallets', kind, page, pageSize, search, statusFilter],
    queryFn: () =>
      apiList<FinanceWalletListItem>('/finance/wallets', {
        page,
        pageSize,
        search: search || undefined,
        filters: { kind, status: statusFilter === 'all' ? undefined : statusFilter },
      }),
    placeholderData: (previous) => previous,
  });

  const overview = useQuery({
    queryKey: ['finance', 'wallets', 'overview'],
    queryFn: () => apiRequest<WalletOverview>('/finance/wallets/overview'),
  });

  const users = useQuery({
    queryKey: ['finance', 'wallet-users'],
    queryFn: () => apiRequest<UserOption[]>('/finance/wallets/users'),
    enabled: kind === 'cash' && canManage && addOpen,
  });

  const actionMutation = useMutation({
    mutationFn: (input: { action: 'freeze' | 'unfreeze'; wallet: FinanceWalletListItem; reason: string }) =>
      apiRequest<FinanceWalletListItem>(`/finance/wallets/${input.wallet.id}/${input.action}`, {
        method: 'POST',
        body: { reason: input.reason },
      }),
    onSuccess: (_, variables) => {
      toast.success(variables.action === 'freeze' ? 'Wallet frozen.' : 'Wallet unfrozen.');
      void queryClient.invalidateQueries({ queryKey: ['finance', 'wallets'] });
      void queryClient.invalidateQueries({ queryKey: ['finance', 'wallet', variables.wallet.walletCode] });
    },
  });

  const createMutation = useMutation({
    mutationFn: (input: { userId: string; currency: string }) =>
      apiRequest<FinanceWalletListItem>('/finance/wallets', {
        method: 'POST',
        body: { userId: input.userId, kind, currency: input.currency },
      }),
    onSuccess: () => {
      toast.success('Wallet created.');
      void queryClient.invalidateQueries({ queryKey: ['finance', 'wallets'] });
    },
  });

  const data = query.data;
  const meta = data?.meta as WalletListMeta | undefined;
  const stats = meta?.stats ?? {
    totalBalanceMinor: '0',
    activeWallets: 0,
    frozenWallets: 0,
    newIn30d: 0,
    heldCoins: '0',
  };
  const product = overview.data?.products.find((item) => item.product === kind);
  const basePath = `/finance/wallets/${kind}`;

  const columns: DataTableColumn<FinanceWalletListItem>[] = [
    {
      key: 'walletCode',
      header: 'Wallet ID',
      width: '140px',
      render: (row) => (
        <Link className="ff-link ov-mono" href={`/finance/wallets/${row.walletCode}`}>
          {row.walletCode}
        </Link>
      ),
    },
    {
      key: 'userName',
      header: 'User',
      render: (row) => (
        <Link className="pp-person-link" href={`/finance/wallets/${row.walletCode}`}>
          <span className="ov-table-main">
            <strong>
              {row.userName}
              {row.isSample ? <span className="pp-sample-pill">Sample</span> : null}
            </strong>
            <small>@{row.userHandle}</small>
          </span>
        </Link>
      ),
    },
    {
      key: 'balanceMinor',
      header: kind === 'cash' ? 'Balance' : 'Coin balance',
      align: 'right',
      sortable: true,
      render: (row) => <strong>{walletAmount(row.balanceMinor, row.currency)}</strong>,
    },
    {
      key: 'currency',
      header: 'Currency',
      width: '90px',
      render: (row) => row.currency,
    },
    {
      key: 'status',
      header: 'Status',
      width: '140px',
      render: (row) => (
        <span className="ov-table-main">
          <FinanceStatusBadge status={row.status} />
          {row.freezeReason ? <small>{row.freezeReason}</small> : null}
        </span>
      ),
    },
    {
      key: 'lastActivityAt',
      header: 'Last activity',
      width: '160px',
      render: (row) => <span className="ov-mono">{row.lastActivityAt ? formatDateTime(row.lastActivityAt) : '—'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: kind === 'coin' ? '250px' : '210px',
      align: 'right',
      render: (row) => (
        <div className="pp-actions">
          <Link href={`/finance/wallets/${row.walletCode}`} className="pp-action-btn">
            View ledger
          </Link>
          {canAdjust && kind === 'coin' && row.status === 'active' ? (
            <button type="button" className="pp-action-btn" onClick={() => setDialog({ kind: 'adjust', wallet: row })}>
              Adjust
            </button>
          ) : null}
          {canManage && row.status === 'active' ? (
            <button type="button" className="pp-action-btn is-danger" onClick={() => setDialog({ kind: 'freeze', wallet: row })}>
              Freeze
            </button>
          ) : null}
          {canManage && row.status === 'frozen' ? (
            <button type="button" className="pp-action-btn" onClick={() => setDialog({ kind: 'unfreeze', wallet: row })}>
              Unfreeze
            </button>
          ) : null}
        </div>
      ),
    },
  ];

  const exportRows = (data?.items ?? []).map((wallet) => ({
    walletCode: wallet.walletCode,
    userName: wallet.userName,
    userHandle: wallet.userHandle,
    balanceMinor: wallet.balanceMinor,
    currency: wallet.currency,
    status: wallet.status,
    freezeReason: wallet.freezeReason ?? '',
    lastActivityAt: wallet.lastActivityAt ?? '',
  }));

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Finance · Wallets"
        title={kind === 'cash' ? 'Cash Wallets' : 'Coin Wallets'}
        subtitle={
          kind === 'cash'
            ? 'Cash wallet balances, status and freeze controls. Open a wallet to view its ledger.'
            : 'V-Coin balances, holds, adjustments and freeze controls. Coin balances can never go negative.'
        }
        actions={
          <>
            {kind === 'cash' && canManage ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setAddOpen(true)}>
                <Plus size={14} aria-hidden="true" /> Add Wallet
              </button>
            ) : null}
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => {
                void query.refetch();
                void overview.refetch();
              }}
              disabled={query.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {query.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <ExportButton filename={`${kind}-wallets.csv`} columns={EXPORT_COLUMNS} rows={exportRows} disabled={!data} />
          </>
        }
      />
      <PeopleTabs basePath={basePath} tabs={tabs} />

      <section className="ov-kpi-grid" aria-label={kind === 'cash' ? 'Cash wallet indicators' : 'Coin wallet indicators'}>
        {kind === 'cash' ? (
          <>
            <PeopleKpi label="Total cash held" value={formatMinor(Number(stats.totalBalanceMinor), 'NGN')} icon={Banknote} color="#0b815a" />
            <PeopleKpi label="Active wallets" value={formatNumber(stats.activeWallets)} icon={WalletCards} color="#2f5be0" />
            <PeopleKpi label="Frozen wallets" value={formatNumber(stats.frozenWallets)} icon={Snowflake} color="#d92d2d" />
            <PeopleKpi label="New in 30d" value={formatNumber(stats.newIn30d)} icon={Clock} color="#6d3ee8" />
          </>
        ) : (
          <>
            <PeopleKpi label="Total coins in circulation" value={`${formatNumber(Number(stats.totalBalanceMinor))} coins`} icon={Coins} color="#d97706" />
            <PeopleKpi label="Active coin wallets" value={formatNumber(stats.activeWallets)} icon={WalletCards} color="#0b815a" />
            <PeopleKpi label="Coins held in pending jobs" value={`${formatNumber(Number(stats.heldCoins))} coins`} icon={Lock} color="#6d3ee8" />
            <PeopleKpi
              label="Coins spent (30d)"
              value={`${formatNumber(Number(product?.outflowMinor ?? 0))} coins`}
              icon={Banknote}
              color="#2f5be0"
            />
          </>
        )}
      </section>

      <FilterBar
        label={kind === 'cash' ? 'Cash wallet filters' : 'Coin wallet filters'}
        onSubmit={() => {
          setSearch(searchDraft.trim());
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setStatusFilter(activeTab);
          setPage(1);
        }}
        actions={
          <label className="filter-field">
            <span>Status</span>
            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="frozen">Frozen</option>
              {kind === 'cash' ? <option value="zero-balance">Zero balance</option> : null}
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
            placeholder="Wallet ID, user name, handle or email"
          />
        </label>
      </FilterBar>

      {query.isLoading && !data ? (
        <OverviewLoading label={`Loading ${kind} wallets…`} />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh wallets: {describeApiError(query.error)}
            </div>
          ) : null}
          <div className="pp-card">
            <DataTable
              columns={columns}
              rows={data?.items ?? []}
              rowKey={(row) => row.id}
              loading={query.isFetching}
              caption={kind === 'cash' ? 'Cash wallets' : 'Coin wallets'}
              emptyTitle="No wallets match these filters"
              emptyDescription="Try another tab, status or clear the search."
            />
            <Pagination
              page={page}
              pageSize={pageSize}
              total={meta?.total ?? 0}
              itemLabel="wallets"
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
        open={dialog !== null && dialog.kind !== 'adjust'}
        title={
          dialog && dialog.kind === 'freeze'
            ? `Freeze wallet ${dialog.wallet.walletCode}`
            : dialog
              ? `Unfreeze wallet ${dialog.wallet.walletCode}`
              : ''
        }
        description={
          dialog?.kind === 'freeze'
            ? 'A frozen wallet cannot send, withdraw or spend funds. The user is notified with this reason.'
            : 'The wallet becomes active again and can send, withdraw or spend funds. The user is notified.'
        }
        confirmLabel={dialog?.kind === 'freeze' ? 'Freeze wallet' : 'Unfreeze wallet'}
        reasonMode="required"
        reasonLabel={dialog?.kind === 'freeze' ? 'Freeze reason' : 'Unfreeze reason'}
        tone={dialog?.kind === 'freeze' ? 'danger' : 'primary'}
        onClose={() => setDialog(null)}
        onConfirm={async ({ reason }) => {
          if (!dialog || dialog.kind === 'adjust') return;
          await actionMutation.mutateAsync({ action: dialog.kind, wallet: dialog.wallet, reason: reason ?? '' });
        }}
      />

      <FormDialog
        open={addOpen}
        title="Add cash wallet"
        description="Create a zero-balance NGN cash wallet for an existing user. Wallet IDs are assigned automatically."
        confirmLabel="Create wallet"
        onClose={() => setAddOpen(false)}
        onSubmit={async (form) => {
          const userId = String(form.get('userId') ?? '');
          if (!userId) throw new Error('Select a user.');
          await createMutation.mutateAsync({ userId, currency: 'NGN' });
        }}
      >
        <label className="pp-field">
          <span>User</span>
          <select name="userId" required defaultValue="">
            <option value="" disabled>
              {users.isLoading ? 'Loading users…' : 'Select a user'}
            </option>
            {(users.data ?? []).map((user) => (
              <option key={user.id} value={user.id}>
                {user.fullName} (@{user.handle}){user.email ? ` · ${user.email}` : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="pp-field">
          <span>Currency</span>
          <input value="NGN" readOnly />
        </label>
      </FormDialog>

      <WalletAdjustDialog
        wallet={dialog?.kind === 'adjust' ? dialog.wallet : null}
        onClose={() => setDialog(null)}
        onDone={() => {
          void queryClient.invalidateQueries({ queryKey: ['finance', 'wallets'] });
          void queryClient.invalidateQueries({ queryKey: ['finance', 'wallet'] });
        }}
      />
    </div>
  );
}
