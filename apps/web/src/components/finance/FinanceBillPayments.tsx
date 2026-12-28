'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Clock, ReceiptText, RefreshCw, TrendingUp } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type { FinanceBillPaymentListItem } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatMinor, formatNumber } from '@/components/overview/format';
import { ActionDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { FinanceDrawer, FinanceStatusBadge, serviceLabel } from './FinanceUi';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'airtime', label: 'Airtime' },
  { key: 'data', label: 'Data' },
  { key: 'electricity', label: 'Electricity' },
  { key: 'tv', label: 'TV' },
  { key: 'internet', label: 'Internet' },
  { key: 'education', label: 'Education' },
  { key: 'betting', label: 'Betting' },
  { key: 'gift-cards', label: 'Gift Cards' },
  { key: 'pending', label: 'Pending' },
  { key: 'failed', label: 'Failed' },
] as const;

interface BillsMeta extends ListMeta {
  stats?: {
    value30dMinor: string;
    count30d: number;
    successRate: number;
    pendingCount: number;
    failedCount: number;
    totalCount: number;
  };
}

interface Catalogue {
  providers: Array<{ provider: string; billCount: number; successRate: number }>;
  products: Array<{
    service: string;
    provider: string;
    product: string;
    billCount: number;
    sampleAmountMinor: string;
    currency: string;
  }>;
}

type BillAction = 'retry' | 'resolve' | 'refund';

const ACTION_META: Record<BillAction, { title: string; copy: string; label: string; tone: 'primary' | 'danger'; stepUp: boolean }> = {
  retry: {
    title: 'Retry provider query',
    copy: 'Ask the provider for the latest status of this bill payment. Pending bills move to processing while the query runs.',
    label: 'Retry query',
    tone: 'primary',
    stepUp: false,
  },
  resolve: {
    title: 'Mark bill as resolved',
    copy: 'Mark this pending or processing bill as successful and issue a receipt. Failed bills must be refunded instead.',
    label: 'Mark resolved',
    tone: 'primary',
    stepUp: false,
  },
  refund: {
    title: 'Refund failed bill to wallet',
    copy: 'This posts a wallet reversal journal, returns the bill amount and fee to the wallet, and marks the bill as refunded. It needs step-up verification.',
    label: 'Refund to wallet',
    tone: 'danger',
    stepUp: true,
  },
};

const EXPORT_COLUMNS = [
  { key: 'reference', header: 'Reference' },
  { key: 'userName', header: 'User' },
  { key: 'userHandle', header: 'Handle' },
  { key: 'service', header: 'Service' },
  { key: 'provider', header: 'Provider' },
  { key: 'product', header: 'Product' },
  { key: 'recipient', header: 'Recipient' },
  { key: 'amountMinor', header: 'Amount (minor units)' },
  { key: 'feeMinor', header: 'Fee (minor units)' },
  { key: 'status', header: 'Status' },
  { key: 'createdAt', header: 'Date' },
];

export default function FinanceBillPayments() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<{ action: BillAction; bill: FinanceBillPaymentListItem } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const serviceFilter = activeTab === 'pending' || activeTab === 'failed' || activeTab === 'all'
    ? undefined
    : activeTab === 'gift-cards'
      ? 'gift_cards'
      : activeTab;
  const tabStatus = activeTab === 'pending' ? 'pending' : activeTab === 'failed' ? 'failed' : undefined;

  useEffect(() => {
    setStatusFilter(tabStatus ?? '');
    setPage(1);
  }, [activeTab, tabStatus]);

  const query = useQuery({
    queryKey: ['finance', 'bill-payments', page, pageSize, search, serviceFilter, statusFilter],
    queryFn: () =>
      apiList<FinanceBillPaymentListItem>('/finance/bill-payments', {
        page,
        pageSize,
        search: search || undefined,
        filters: { service: serviceFilter, status: statusFilter || undefined },
      }),
    placeholderData: (previous) => previous,
  });

  const catalogue = useQuery({
    queryKey: ['finance', 'bill-catalogue'],
    queryFn: () => apiRequest<Catalogue>('/finance/bill-payments/catalogue'),
  });

  const detail = useQuery({
    queryKey: ['finance', 'bill-payment', detailId],
    queryFn: () => apiRequest<FinanceBillPaymentListItem>(`/finance/bill-payments/${detailId}`),
    enabled: Boolean(detailId),
  });

  const mutation = useMutation({
    mutationFn: (input: { action: BillAction; id: string; reason: string; stepUpToken?: string }) =>
      apiRequest<FinanceBillPaymentListItem>(`/finance/bill-payments/${input.id}/${input.action}`, {
        method: 'POST',
        body: { reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: (_, variables) => {
      toast.success(
        variables.action === 'retry'
          ? 'Provider query retried.'
          : variables.action === 'resolve'
            ? 'Bill marked as resolved.'
            : 'Bill refunded to wallet.',
      );
      void queryClient.invalidateQueries({ queryKey: ['finance', 'bill-payments'] });
      void queryClient.invalidateQueries({ queryKey: ['finance', 'bill-payment'] });
      void queryClient.invalidateQueries({ queryKey: ['finance', 'wallets'] });
    },
  });

  const data = query.data;
  const meta = data?.meta as BillsMeta | undefined;
  const stats = meta?.stats ?? {
    value30dMinor: '0',
    count30d: 0,
    successRate: 0,
    pendingCount: 0,
    failedCount: 0,
    totalCount: 0,
  };
  const canManage = can('finance.bill_payments.manage');

  const canAct = (row: FinanceBillPaymentListItem, action: BillAction) => {
    if (action === 'retry') return ['pending', 'processing', 'failed'].includes(row.status);
    if (action === 'resolve') return ['pending', 'processing'].includes(row.status);
    return row.status === 'failed';
  };

  const columns: DataTableColumn<FinanceBillPaymentListItem>[] = [
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.reference}</strong>
          <small>{row.recipient}</small>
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
    { key: 'service', header: 'Service', width: '110px', render: (row) => serviceLabel(row.service) },
    {
      key: 'provider',
      header: 'Provider / product',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.provider}</strong>
          <small>{row.product}</small>
        </span>
      ),
    },
    {
      key: 'amountMinor',
      header: 'Amount',
      align: 'right',
      width: '120px',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{formatMinor(Number(row.amountMinor), row.currency)}</strong>
          <small>fee {formatMinor(Number(row.feeMinor), row.currency)}</small>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: '120px',
      render: (row) => <FinanceStatusBadge status={row.status} />,
    },
    {
      key: 'createdAt',
      header: 'Date',
      width: '150px',
      render: (row) => <span className="ov-mono">{formatDateTime(row.createdAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '280px',
      align: 'right',
      render: (row) => (
        <div className="pp-actions">
          <button type="button" className="pp-action-btn" onClick={() => setDetailId(row.id)}>
            Detail
          </button>
          {canManage
            ? (['retry', 'resolve', 'refund'] as BillAction[]).map((action) =>
                canAct(row, action) ? (
                  <button
                    key={action}
                    type="button"
                    className={`pp-action-btn ${action === 'refund' ? 'is-danger' : ''}`}
                    onClick={() => setDialog({ action, bill: row })}
                  >
                    {action === 'retry' ? 'Retry' : action === 'resolve' ? 'Resolve' : 'Refund'}
                  </button>
                ) : null,
              )
            : null}
        </div>
      ),
    },
  ];

  const exportRows = (data?.items ?? []).map((row) => ({
    reference: row.reference,
    userName: row.userName,
    userHandle: row.userHandle,
    service: serviceLabel(row.service),
    provider: row.provider,
    product: row.product,
    recipient: row.recipient,
    amountMinor: row.amountMinor,
    feeMinor: row.feeMinor,
    status: row.status,
    createdAt: row.createdAt,
  }));

  const detailData = detail.data ?? data?.items.find((item) => item.id === detailId) ?? null;

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Finance"
        title="Bill Payments Management"
        subtitle="Track bill payments and VTU, retry provider queries, resolve pending bills and refund failed bills to wallets."
        actions={
          <>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => {
                void query.refetch();
                void catalogue.refetch();
              }}
              disabled={query.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {query.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <ExportButton filename="bill-payments.csv" columns={EXPORT_COLUMNS} rows={exportRows} disabled={!data} />
          </>
        }
      />
      <PeopleTabs basePath="/finance/bill-payments" tabs={TABS} />

      <section className="ov-kpi-grid" aria-label="Bill payment indicators">
        <PeopleKpi label="Bills value (30d)" value={formatMinor(Number(stats.value30dMinor), 'NGN')} hint={`${formatNumber(stats.count30d)} bills`} icon={ReceiptText} color="#0b815a" />
        <PeopleKpi label="Success rate" value={`${stats.successRate}%`} hint="Successful / all bills in 30d" icon={TrendingUp} color="#2f5be0" />
        <PeopleKpi label="Pending" value={formatNumber(stats.pendingCount)} hint="Pending or processing" icon={Clock} color="#d97706" />
        <PeopleKpi label="Failed" value={formatNumber(stats.failedCount)} hint="Needs refund or support" icon={AlertTriangle} color="#d92d2d" />
        <PeopleKpi label="Bills count (30d)" value={formatNumber(stats.count30d)} hint={`${formatNumber(stats.totalCount)} total`} icon={CheckCircle2} color="#6d3ee8" />
      </section>

      <FilterBar
        label="Bill payment filters"
        onSubmit={() => {
          setSearch(searchDraft.trim());
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setStatusFilter(tabStatus ?? '');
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
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="processing">Processing</option>
              <option value="successful">Successful</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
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
            placeholder="Reference, user, provider, product or recipient"
          />
        </label>
      </FilterBar>

      {query.isLoading && !data ? (
        <OverviewLoading label="Loading bill payments…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh bill payments: {describeApiError(query.error)}
            </div>
          ) : null}
          <div className="pp-card">
            <DataTable
              columns={columns}
              rows={data?.items ?? []}
              rowKey={(row) => row.id}
              loading={query.isFetching}
              caption="Bill payments"
              emptyTitle="No bill payments match these filters"
              emptyDescription="Try another service, state or clear the search."
            />
            <Pagination
              page={page}
              pageSize={pageSize}
              total={meta?.total ?? 0}
              itemLabel="bill payments"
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

      <div className="ff-split">
        <section className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Providers</h2>
              <p>Bill payment providers with sample success rates.</p>
            </div>
          </div>
          {(catalogue.data?.providers ?? []).length === 0 ? (
            <p className="pp-empty-note">No providers in the catalogue yet.</p>
          ) : (
            <ul className="pp-balance-list">
              {(catalogue.data?.providers ?? []).map((provider) => (
                <li key={provider.provider} className="pp-balance-row">
                  <span>
                    <strong>{provider.provider}</strong>
                    <small>{formatNumber(provider.billCount)} bill payments</small>
                  </span>
                  <span>
                    <strong>{provider.successRate}%</strong>
                    <small>success rate</small>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Product catalogue</h2>
              <p>Products and sample amounts from bill payments.</p>
            </div>
          </div>
          {(catalogue.data?.products ?? []).length === 0 ? (
            <p className="pp-empty-note">No products in the catalogue yet.</p>
          ) : (
            <ul className="pp-balance-list">
              {(catalogue.data?.products ?? []).map((product) => (
                <li key={`${product.service}:${product.provider}:${product.product}`} className="pp-balance-row">
                  <span>
                    <strong>{product.product}</strong>
                    <small>
                      {serviceLabel(product.service)} · {product.provider}
                    </small>
                  </span>
                  <span>
                    <strong>{formatMinor(Number(product.sampleAmountMinor), product.currency)}</strong>
                    <small>{formatNumber(product.billCount)} sample bills</small>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <FinanceDrawer
        open={detailId !== null}
        title={detailData ? `Bill ${detailData.reference}` : 'Bill payment detail'}
        subtitle={detailData ? `${detailData.userName} · ${detailData.provider} · ${serviceLabel(detailData.service)}` : undefined}
        onClose={() => setDetailId(null)}
      >
        {!detailData ? (
          <OverviewLoading label="Loading bill payment…" />
        ) : (
          <>
            {detail.isError ? (
              <p className="ov-inline-error" role="alert">
                {describeApiError(detail.error)}
              </p>
            ) : null}
            <dl className="ff-kv">
              <div>
                <dt>Status</dt>
                <dd>
                  <FinanceStatusBadge status={detailData.status} />
                </dd>
              </div>
              <div>
                <dt>Recipient (meter / phone)</dt>
                <dd>{detailData.recipient}</dd>
              </div>
              <div>
                <dt>Product</dt>
                <dd>{detailData.product}</dd>
              </div>
              <div>
                <dt>Wallet</dt>
                <dd className="ov-mono">{detailData.walletCode}</dd>
              </div>
              <div>
                <dt>Amount</dt>
                <dd>{formatMinor(Number(detailData.amountMinor), detailData.currency)}</dd>
              </div>
              <div>
                <dt>Fee</dt>
                <dd>{formatMinor(Number(detailData.feeMinor), detailData.currency)}</dd>
              </div>
              <div>
                <dt>Provider reference</dt>
                <dd className="ff-mono">{detailData.providerReference ?? '—'}</dd>
              </div>
              <div>
                <dt>Refund transaction</dt>
                <dd className="ff-mono">{detailData.refundTransactionId ?? '—'}</dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>{formatDateTime(detailData.createdAt)}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{formatDateTime(detailData.updatedAt)}</dd>
              </div>
            </dl>
            <h3 className="ff-section-title">Token or receipt</h3>
            <pre className="ff-json">{JSON.stringify(detailData.receipt ?? { message: 'No receipt issued yet' }, null, 2)}</pre>
            <h3 className="ff-section-title">Provider response</h3>
            <pre className="ff-json">{JSON.stringify(detailData.providerResponse ?? {}, null, 2)}</pre>
          </>
        )}
      </FinanceDrawer>

      <ActionDialog
        open={dialog !== null}
        title={dialog ? `${ACTION_META[dialog.action].title} · ${dialog.bill.reference}` : ''}
        description={dialog ? ACTION_META[dialog.action].copy : undefined}
        confirmLabel={dialog ? ACTION_META[dialog.action].label : 'Confirm'}
        reasonMode="required"
        requireStepUp={dialog ? ACTION_META[dialog.action].stepUp : false}
        tone={dialog ? ACTION_META[dialog.action].tone : 'primary'}
        onClose={() => setDialog(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!dialog) return;
          await mutation.mutateAsync({
            action: dialog.action,
            id: dialog.bill.id,
            reason: reason ?? '',
            stepUpToken,
          });
        }}
      />
    </div>
  );
}
