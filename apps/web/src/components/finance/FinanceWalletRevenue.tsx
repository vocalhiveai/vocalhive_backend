'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeDollarSign, Coins, ReceiptText, RefreshCw, TrendingUp, Wallet } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type {
  FinanceTransactionListItem,
  FinanceWalletRevenue as FinanceWalletRevenueType,
} from '@/lib/contracts';
import { DataTable, ExportButton, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatMinor, formatNumber } from '@/components/overview/format';
import { PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { FinanceStatusBadge, RevenueBars, TransactionDrawer, walletAmount } from './FinanceUi';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'fees', label: 'Fees' },
  { key: 'reconciliation', label: 'Reconciliation' },
] as const;

interface FeeRuleRow {
  id: string;
  key: string;
  name: string;
  category: string;
  coinAmount: string | null;
  amountMinor: string | null;
  ratePercent: string | null;
  currency: string;
  description: string | null;
  isActive: boolean;
}

interface ReconciliationRow {
  id: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  walletsChecked: number;
  mismatches: number;
  details: Record<string, unknown> | null;
  startedAt: string;
  finishedAt: string | null;
}

const SOURCE_EXPORT_COLUMNS = [
  { key: 'label', header: 'Revenue source' },
  { key: 'amountMinor', header: 'Revenue (minor units)' },
  { key: 'volumeCount', header: 'Volume' },
];

const RECON_EXPORT_COLUMNS = [
  { key: 'periodStart', header: 'Period start' },
  { key: 'periodEnd', header: 'Period end' },
  { key: 'type', header: 'Check type' },
  { key: 'status', header: 'Status' },
  { key: 'walletsChecked', header: 'Wallets checked' },
  { key: 'mismatches', header: 'Mismatches' },
  { key: 'startedAt', header: 'Started' },
  { key: 'finishedAt', header: 'Finished' },
];

export default function FinanceWalletRevenue() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [txPage, setTxPage] = useState(1);
  const [reconPage, setReconPage] = useState(1);
  const [transactionId, setTransactionId] = useState<string | null>(null);

  useEffect(() => {
    setTxPage(1);
    setReconPage(1);
  }, [activeTab]);

  const revenue = useQuery({
    queryKey: ['finance', 'revenue', 'wallets'],
    queryFn: () => apiRequest<FinanceWalletRevenueType>('/finance/revenue/wallets?range=30'),
  });

  const transactions = useQuery({
    queryKey: ['finance', 'revenue-wallet-transactions', txPage],
    queryFn: () => apiList<FinanceTransactionListItem>('/finance/transactions', { page: txPage, pageSize: 10 }),
    enabled: activeTab === 'transactions',
    placeholderData: (previous) => previous,
  });

  const fees = useQuery({
    queryKey: ['finance', 'fee-rules'],
    queryFn: () => apiRequest<FeeRuleRow[]>('/finance/fee-rules'),
    enabled: activeTab === 'fees',
  });

  const reconciliation = useQuery({
    queryKey: ['finance', 'reconciliation', reconPage],
    queryFn: () => apiList<ReconciliationRow>('/finance/reconciliation', { page: reconPage, pageSize: 10 }),
    enabled: activeTab === 'reconciliation',
    placeholderData: (previous) => previous,
  });

  const runMutation = useMutation({
    mutationFn: (kind: 'reconciliation' | 'ledger-check') =>
      apiRequest<{ mismatches: number; walletsChecked: number; run: { status: string } }>(
        `/finance/${kind}/run`,
        { method: 'POST' },
      ),
    onSuccess: (result, kind) => {
      const label = kind === 'reconciliation' ? 'Reconciliation' : 'Ledger check';
      toast.success(`${label} completed: ${formatNumber(result.mismatches)} mismatches across ${formatNumber(result.walletsChecked)} wallets.`);
      void queryClient.invalidateQueries({ queryKey: ['finance', 'reconciliation'] });
      void queryClient.invalidateQueries({ queryKey: ['finance', 'revenue', 'wallets'] });
    },
    onError: (error) => toast.error(describeApiError(error)),
  });

  const canView = can('finance.revenue.view');
  const data = revenue.data;
  const activeFetching =
    revenue.isFetching ||
    (activeTab === 'transactions' && transactions.isFetching) ||
    (activeTab === 'fees' && fees.isFetching) ||
    (activeTab === 'reconciliation' && reconciliation.isFetching);

  const sourceColumns: DataTableColumn<FinanceWalletRevenueType['revenueBySource'][number]>[] = [
    { key: 'label', header: 'Revenue source' },
    { key: 'source', header: 'Key', render: (row) => <span className="ff-mono">{row.source}</span> },
    { key: 'volumeCount', header: 'Volume', align: 'right', render: (row) => formatNumber(row.volumeCount) },
    { key: 'amountMinor', header: 'Revenue (30d)', align: 'right', render: (row) => <strong>{formatMinor(Number(row.amountMinor), 'NGN')}</strong> },
  ];

  const txColumns: DataTableColumn<FinanceTransactionListItem>[] = [
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.reference ?? row.id.slice(0, 8)}</strong>
          <small>{row.description ?? row.type.replace(/_/g, ' ')}</small>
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
    { key: 'type', header: 'Type', render: (row) => row.type.replace(/_/g, ' ') },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => walletAmount(row.amountMinor, row.currency) },
    { key: 'status', header: 'Status', render: (row) => <FinanceStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Date', render: (row) => formatDateTime(row.createdAt) },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <button type="button" className="pp-action-btn" onClick={() => setTransactionId(row.id)}>
          Detail
        </button>
      ),
    },
  ];

  const feeColumns: DataTableColumn<FeeRuleRow>[] = [
    {
      key: 'name',
      header: 'Fee rule',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small className="ff-mono">{row.key}</small>
        </span>
      ),
    },
    { key: 'category', header: 'Category' },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) => {
        const parts: string[] = [];
        if (row.ratePercent && Number(row.ratePercent) > 0) parts.push(`${row.ratePercent}%`);
        if (row.amountMinor && Number(row.amountMinor) > 0) parts.push(formatMinor(Number(row.amountMinor), row.currency));
        if (row.coinAmount && Number(row.coinAmount) > 0) parts.push(`${formatNumber(Number(row.coinAmount))} coins`);
        return parts.length ? parts.join(' + ') : '—';
      },
    },
    { key: 'description', header: 'Description', render: (row) => row.description ?? '—' },
    { key: 'isActive', header: 'Active', render: (row) => <FinanceStatusBadge status={row.isActive ? 'active' : 'disabled'} /> },
  ];

  const reconColumns: DataTableColumn<ReconciliationRow>[] = [
    {
      key: 'periodStart',
      header: 'Period',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">
            {row.periodStart} → {row.periodEnd}
          </strong>
          <small>{String((row.details as { type?: string } | null)?.type ?? 'reconciliation').replace(/_/g, ' ')}</small>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <FinanceStatusBadge status={row.status} /> },
    { key: 'walletsChecked', header: 'Wallets checked', align: 'right', render: (row) => formatNumber(row.walletsChecked) },
    {
      key: 'mismatches',
      header: 'Mismatches',
      align: 'right',
      render: (row) => <strong style={{ color: row.mismatches > 0 ? '#d92d2d' : undefined }}>{formatNumber(row.mismatches)}</strong>,
    },
    { key: 'startedAt', header: 'Started', render: (row) => formatDateTime(row.startedAt) },
    { key: 'finishedAt', header: 'Finished', render: (row) => (row.finishedAt ? formatDateTime(row.finishedAt) : 'Running') },
  ];

  const exportColumns =
    activeTab === 'transactions'
      ? [
          { key: 'reference', header: 'Reference' },
          { key: 'userName', header: 'User' },
          { key: 'type', header: 'Type' },
          { key: 'amountMinor', header: 'Amount (minor units)' },
          { key: 'currency', header: 'Currency' },
          { key: 'status', header: 'Status' },
          { key: 'createdAt', header: 'Date' },
        ]
      : activeTab === 'fees'
        ? [
            { key: 'name', header: 'Fee rule' },
            { key: 'key', header: 'Key' },
            { key: 'category', header: 'Category' },
            { key: 'ratePercent', header: 'Rate percent' },
            { key: 'amountMinor', header: 'Fixed amount (minor units)' },
            { key: 'coinAmount', header: 'Coins' },
            { key: 'isActive', header: 'Active' },
          ]
        : activeTab === 'reconciliation'
          ? RECON_EXPORT_COLUMNS
          : SOURCE_EXPORT_COLUMNS;

  const exportRows =
    activeTab === 'transactions'
      ? (transactions.data?.items ?? []).map((row) => ({
          reference: row.reference ?? '',
          userName: row.userName,
          type: row.type,
          amountMinor: row.amountMinor,
          currency: row.currency,
          status: row.status,
          createdAt: row.createdAt,
        }))
      : activeTab === 'fees'
        ? (fees.data ?? []).map((row) => ({
            name: row.name,
            key: row.key,
            category: row.category,
            ratePercent: row.ratePercent ?? '',
            amountMinor: row.amountMinor ?? '',
            coinAmount: row.coinAmount ?? '',
            isActive: row.isActive ? 'yes' : 'no',
          }))
        : activeTab === 'reconciliation'
          ? (reconciliation.data?.items ?? []).map((row) => ({
              periodStart: row.periodStart,
              periodEnd: row.periodEnd,
              type: String((row.details as { type?: string } | null)?.type ?? 'reconciliation'),
              status: row.status,
              walletsChecked: row.walletsChecked,
              mismatches: row.mismatches,
              startedAt: row.startedAt,
              finishedAt: row.finishedAt ?? '',
            }))
          : (data?.revenueBySource ?? []).map((row) => ({
              label: row.label,
              amountMinor: row.amountMinor,
              volumeCount: row.volumeCount,
            }));

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Finance · Revenue"
        title="Wallet Revenue"
        subtitle="Wallet fees, conversion fees, withdrawal fees, bill margins and Studio coin revenue with reconciliation checks."
        actions={
          <>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => {
                void revenue.refetch();
                if (activeTab === 'transactions') void transactions.refetch();
                if (activeTab === 'fees') void fees.refetch();
                if (activeTab === 'reconciliation') void reconciliation.refetch();
              }}
              disabled={activeFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {activeFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <ExportButton
              filename={`wallet-revenue-${activeTab}.csv`}
              columns={exportColumns}
              rows={exportRows}
              disabled={
                activeTab === 'transactions'
                  ? !transactions.data
                  : activeTab === 'fees'
                    ? !fees.data
                    : activeTab === 'reconciliation'
                      ? !reconciliation.data
                      : !data
              }
            />
          </>
        }
      />
      <PeopleTabs basePath="/finance/revenue/wallets" tabs={TABS} />

      {revenue.isLoading && !data ? (
        <OverviewLoading label="Loading wallet revenue…" />
      ) : revenue.isError && !data ? (
        <OverviewError message={describeApiError(revenue.error)} onRetry={() => void revenue.refetch()} />
      ) : (
        <>
          {revenue.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh wallet revenue: {describeApiError(revenue.error)}
            </div>
          ) : null}

          {activeTab === 'overview' && data ? (
            <>
              <section className="ov-kpi-grid" aria-label="Wallet revenue indicators">
                <PeopleKpi label="Wallet fees" value={formatMinor(Number(data.kpis.walletFeesMinor), 'NGN')} icon={Wallet} color="#0b815a" />
                <PeopleKpi label="Conversion fees" value={formatMinor(Number(data.kpis.conversionFeesMinor), 'NGN')} icon={Coins} color="#d97706" />
                <PeopleKpi label="Withdrawal fees" value={formatMinor(Number(data.kpis.withdrawalFeesMinor), 'NGN')} icon={BadgeDollarSign} color="#2f5be0" />
                <PeopleKpi label="Bill margins" value={formatMinor(Number(data.kpis.billMarginsMinor), 'NGN')} icon={ReceiptText} color="#6d3ee8" />
                <PeopleKpi label="Studio coin revenue" value={formatMinor(Number(data.kpis.studioCoinRevenueMinor), 'NGN')} icon={TrendingUp} color="#ec4899" />
                <PeopleKpi label="Total wallet revenue (30d)" value={formatMinor(Number(data.kpis.totalRevenueMinor), 'NGN')} icon={TrendingUp} color="#0b815a" />
              </section>

              <div className="ff-split">
                <section className="pp-card">
                  <div className="pp-card-head">
                    <div>
                      <h2>Revenue by source</h2>
                      <p>Last 30 days, net revenue in NGN.</p>
                    </div>
                  </div>
                  <RevenueBars
                    items={data.revenueBySource.map((row) => ({
                      label: row.label,
                      value: row.amountMinor,
                      display: formatMinor(Number(row.amountMinor), 'NGN'),
                    }))}
                  />
                </section>

                <section className="pp-card">
                  <div className="pp-card-head">
                    <div>
                      <h2>Daily revenue trend</h2>
                      <p>Combined wallet revenue per day.</p>
                    </div>
                  </div>
                  <RevenueBars
                    blue
                    items={data.daily.map((row) => ({
                      label: row.date.slice(5),
                      value: row.amountMinor,
                      display: formatMinor(Number(row.amountMinor), 'NGN'),
                    }))}
                  />
                </section>
              </div>

              <div className="pp-card">
                <div className="pp-card-head">
                  <div>
                    <h2>Revenue source table</h2>
                    <p>30-day totals and volume for each wallet revenue source.</p>
                  </div>
                </div>
                <DataTable
                  columns={sourceColumns}
                  rows={data.revenueBySource}
                  rowKey={(row) => row.source}
                  caption="Wallet revenue by source"
                  emptyTitle="No revenue yet"
                  emptyDescription="Revenue appears here when wallet fees, margins or coin revenue are recorded."
                />
              </div>
            </>
          ) : null}

          {activeTab === 'transactions' ? (
            <div className="pp-card">
              <div className="pp-card-head">
                <div>
                  <h2>Wallet fee and revenue transactions</h2>
                  <p>Latest wallet transactions. Open a row for ledger rows and the idempotency key.</p>
                </div>
              </div>
              {transactions.isLoading && !transactions.data ? (
                <OverviewLoading label="Loading transactions…" />
              ) : transactions.isError && !transactions.data ? (
                <OverviewError message={describeApiError(transactions.error)} onRetry={() => void transactions.refetch()} />
              ) : (
                <>
                  <DataTable
                    columns={txColumns}
                    rows={transactions.data?.items ?? []}
                    rowKey={(row) => row.id}
                    loading={transactions.isFetching}
                    caption="Revenue wallet transactions"
                    emptyTitle="No transactions"
                    emptyDescription="No wallet transactions are recorded yet."
                  />
                  <Pagination
                    page={txPage}
                    pageSize={10}
                    total={(transactions.data?.meta as ListMeta | undefined)?.total ?? 0}
                    itemLabel="transactions"
                    onPageChange={setTxPage}
                  />
                </>
              )}
            </div>
          ) : null}

          {activeTab === 'fees' ? (
            <div className="pp-card">
              <div className="pp-card-head">
                <div>
                  <h2>Fees and margins</h2>
                  <p>Finance fee rules and margins for wallets and bill payments.</p>
                </div>
              </div>
              {fees.isLoading && !fees.data ? (
                <OverviewLoading label="Loading fee rules…" />
              ) : fees.isError && !fees.data ? (
                <OverviewError message={describeApiError(fees.error)} onRetry={() => void fees.refetch()} />
              ) : (
                <DataTable
                  columns={feeColumns}
                  rows={fees.data ?? []}
                  rowKey={(row) => row.id}
                  loading={fees.isFetching}
                  caption="Finance fee rules"
                  emptyTitle="No fee rules"
                  emptyDescription="Finance fee rules will appear here after the reference seed."
                />
              )}
            </div>
          ) : null}

          {activeTab === 'reconciliation' ? (
            <>
              <section className="pp-card">
                <div className="pp-card-head">
                  <div>
                    <h2>Reconciliation and ledger invariants</h2>
                    <p>
                      A nightly job verifies every journal sums to zero, each wallet balance equals its ledger sum, and coin
                      balances are never negative.
                    </p>
                  </div>
                  {canView ? (
                    <div className="pp-actions">
                      <button
                        type="button"
                        className="console-btn console-btn-primary"
                        onClick={() => runMutation.mutate('reconciliation')}
                        disabled={runMutation.isPending}
                      >
                        {runMutation.isPending ? 'Running…' : 'Run reconciliation'}
                      </button>
                      <button
                        type="button"
                        className="console-btn console-btn-secondary"
                        onClick={() => runMutation.mutate('ledger-check')}
                        disabled={runMutation.isPending}
                      >
                        Run ledger check
                      </button>
                    </div>
                  ) : null}
                </div>
                <dl className="pp-meta-grid">
                  <div>
                    <dt>Last run</dt>
                    <dd>{data?.reconciliation?.lastRunAt ? formatDateTime(data.reconciliation.lastRunAt) : 'Not run yet'}</dd>
                  </div>
                  <div>
                    <dt>Last status</dt>
                    <dd>{data?.reconciliation?.status ? <FinanceStatusBadge status={data.reconciliation.status} /> : '—'}</dd>
                  </div>
                  <div>
                    <dt>Wallets checked</dt>
                    <dd>{formatNumber(data?.reconciliation?.walletsChecked ?? 0)}</dd>
                  </div>
                  <div>
                    <dt>Mismatches</dt>
                    <dd>{formatNumber(data?.reconciliation?.mismatches ?? 0)}</dd>
                  </div>
                </dl>
              </section>

              <div className="pp-card">
                <div className="pp-card-head">
                  <div>
                    <h2>Run history</h2>
                    <p>Reconciliation and ledger-check runs from the API and the worker.</p>
                  </div>
                </div>
                {reconciliation.isLoading && !reconciliation.data ? (
                  <OverviewLoading label="Loading reconciliation runs…" />
                ) : reconciliation.isError && !reconciliation.data ? (
                  <OverviewError message={describeApiError(reconciliation.error)} onRetry={() => void reconciliation.refetch()} />
                ) : (
                  <>
                    <DataTable
                      columns={reconColumns}
                      rows={reconciliation.data?.items ?? []}
                      rowKey={(row) => row.id}
                      loading={reconciliation.isFetching}
                      caption="Reconciliation runs"
                      emptyTitle="No reconciliation runs"
                      emptyDescription="Run reconciliation to create the first check report."
                    />
                    <Pagination
                      page={reconPage}
                      pageSize={10}
                      total={(reconciliation.data?.meta as ListMeta | undefined)?.total ?? 0}
                      itemLabel="runs"
                      onPageChange={setReconPage}
                    />
                  </>
                )}
              </div>
            </>
          ) : null}
        </>
      )}

      <TransactionDrawer transactionId={transactionId} onClose={() => setTransactionId(null)} />
    </div>
  );
}
