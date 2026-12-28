'use client';

import { useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { apiList, describeApiError, type ListMeta } from '@/lib/api-client';
import type { FinanceTransactionListItem } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime } from '@/components/overview/format';
import { FinanceStatusBadge, TransactionDrawer, walletAmount } from './FinanceUi';

const TYPE_OPTIONS = [
  'credit',
  'debit',
  'transfer',
  'conversion',
  'bill',
  'withdrawal',
  'gift',
  'contest',
  'subscription',
  'refund',
  'adjustment',
];

const EXPORT_COLUMNS = [
  { key: 'reference', header: 'Reference' },
  { key: 'userName', header: 'User' },
  { key: 'userHandle', header: 'Handle' },
  { key: 'walletCode', header: 'Wallet' },
  { key: 'walletKind', header: 'Wallet kind' },
  { key: 'type', header: 'Type' },
  { key: 'amountMinor', header: 'Amount (minor units)' },
  { key: 'currency', header: 'Currency' },
  { key: 'status', header: 'Status' },
  { key: 'description', header: 'Description' },
  { key: 'createdAt', header: 'Date' },
];

export default function FinanceTransactions() {
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [transactionId, setTransactionId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['finance', 'transactions', page, pageSize, search, type, status, kind],
    queryFn: () =>
      apiList<FinanceTransactionListItem>('/finance/transactions', {
        page,
        pageSize,
        search: search || undefined,
        filters: {
          type: type || undefined,
          status: status || undefined,
          kind: kind || undefined,
        },
      }),
    placeholderData: (previous) => previous,
  });

  const data = query.data;
  const meta = data?.meta as ListMeta | undefined;

  const columns: DataTableColumn<FinanceTransactionListItem>[] = [
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.reference ?? row.id.slice(0, 8)}</strong>
          <small>{row.description ?? 'Wallet transaction'}</small>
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
    {
      key: 'walletKind',
      header: 'Wallet',
      width: '150px',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.walletCode}</strong>
          <small>{row.walletKind}</small>
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      width: '110px',
      render: (row) => row.type.replace(/_/g, ' '),
    },
    {
      key: 'amountMinor',
      header: 'Amount',
      align: 'right',
      width: '140px',
      render: (row) => <strong>{walletAmount(row.amountMinor, row.currency)}</strong>,
    },
    {
      key: 'status',
      header: 'Status',
      width: '110px',
      render: (row) => <FinanceStatusBadge status={row.status} />,
    },
    {
      key: 'createdAt',
      header: 'Date',
      width: '160px',
      render: (row) => <span className="ov-mono">{formatDateTime(row.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: '',
      width: '80px',
      align: 'right',
      render: (row) => (
        <button type="button" className="pp-action-btn" onClick={() => setTransactionId(row.id)}>
          Detail
        </button>
      ),
    },
  ];

  const exportRows = (data?.items ?? []).map((row) => ({
    reference: row.reference ?? '',
    userName: row.userName,
    userHandle: row.userHandle,
    walletCode: row.walletCode,
    walletKind: row.walletKind,
    type: row.type,
    amountMinor: row.amountMinor,
    currency: row.currency,
    status: row.status,
    description: row.description ?? '',
    createdAt: row.createdAt,
  }));

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Finance"
        title="Wallet Transactions"
        subtitle="Unified explorer for cash, coin, transfer, conversion, bill, withdrawal, gift and refund movements."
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
            <ExportButton filename="wallet-transactions.csv" columns={EXPORT_COLUMNS} rows={exportRows} disabled={!data} />
          </>
        }
      />

      <FilterBar
        label="Transaction filters"
        onSubmit={() => {
          setSearch(searchDraft.trim());
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setType('');
          setStatus('');
          setKind('');
          setPage(1);
        }}
        actions={
          <>
            <label className="filter-field">
              <span>Type</span>
              <select
                value={type}
                onChange={(event) => {
                  setType(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All types</option>
                {TYPE_OPTIONS.map((item) => (
                  <option key={item} value={item}>
                    {item.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              <span>Status</span>
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All statuses</option>
                <option value="completed">Completed</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
                <option value="reversed">Reversed</option>
              </select>
            </label>
            <label className="filter-field">
              <span>Wallet</span>
              <select
                value={kind}
                onChange={(event) => {
                  setKind(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All wallets</option>
                <option value="cash">Cash</option>
                <option value="coin">Coin</option>
              </select>
            </label>
          </>
        }
      >
        <label>
          <span>Search</span>
          <input
            type="search"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Reference, description, user, wallet or idempotency key"
          />
        </label>
      </FilterBar>

      {query.isLoading && !data ? (
        <OverviewLoading label="Loading transactions…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh transactions: {describeApiError(query.error)}
            </div>
          ) : null}
          <div className="pp-card">
            <DataTable
              columns={columns}
              rows={data?.items ?? []}
              rowKey={(row) => row.id}
              loading={query.isFetching}
              caption="Wallet transactions"
              emptyTitle="No transactions match these filters"
              emptyDescription="Try another type, status, wallet or clear the search."
            />
            <Pagination
              page={page}
              pageSize={pageSize}
              total={meta?.total ?? 0}
              itemLabel="transactions"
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

      <TransactionDrawer transactionId={transactionId} onClose={() => setTransactionId(null)} />
    </div>
  );
}
