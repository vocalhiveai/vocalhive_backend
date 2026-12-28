'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Clock, HandCoins, RefreshCw } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type { FinanceWithdrawalListItem } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatMinor, formatNumber } from '@/components/overview/format';
import { ActionDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { FinanceDrawer, FinanceStatusBadge, destinationText } from './FinanceUi';

const TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'processing', label: 'Processing' },
  { key: 'paid', label: 'Paid' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'failed', label: 'Failed' },
] as const;

type WithdrawalAction = 'approve' | 'reject' | 'process' | 'pay' | 'fail' | 'retry';

interface WithdrawalsMeta extends ListMeta {
  stats?: {
    pendingCount: number;
    pendingValueMinor: string;
    paid30dMinor: string;
    paid30dCount: number;
    failureRate: number;
    totalCount: number;
  };
}

const ACTION_META: Record<
  WithdrawalAction,
  { title: string; copy: string; label: string; shortLabel: string; tone: 'primary' | 'danger' }
> = {
  approve: {
    title: 'Approve withdrawal',
    copy: 'Approval moves the withdrawal to approved so it can be processed. This high-risk money action needs step-up verification.',
    label: 'Approve withdrawal',
    shortLabel: 'Approve',
    tone: 'primary',
  },
  reject: {
    title: 'Reject withdrawal',
    copy: 'The withdrawal is rejected and the user is notified with this reason. No funds leave the wallet.',
    label: 'Reject withdrawal',
    shortLabel: 'Reject',
    tone: 'danger',
  },
  process: {
    title: 'Process withdrawal',
    copy: 'Processing debits the wallet amount plus fee through a balanced ledger journal and prepares the payout. Needs step-up verification.',
    label: 'Process withdrawal',
    shortLabel: 'Process',
    tone: 'primary',
  },
  pay: {
    title: 'Mark withdrawal as paid',
    copy: 'Confirm that the bank transfer completed. The withdrawal becomes paid and the user is notified. Needs step-up verification.',
    label: 'Mark as paid',
    shortLabel: 'Mark paid',
    tone: 'primary',
  },
  fail: {
    title: 'Mark withdrawal as failed',
    copy: 'The payout failed at the provider. The user can retry or support can review it. Needs step-up verification.',
    label: 'Mark failed',
    shortLabel: 'Fail',
    tone: 'danger',
  },
  retry: {
    title: 'Retry failed withdrawal',
    copy: 'The withdrawal moves to retrying and is queued for another payout attempt. Needs step-up verification.',
    label: 'Retry withdrawal',
    shortLabel: 'Retry',
    tone: 'primary',
  },
};

const EXPORT_COLUMNS = [
  { key: 'reference', header: 'Reference' },
  { key: 'userName', header: 'User' },
  { key: 'userHandle', header: 'Handle' },
  { key: 'amountMinor', header: 'Amount (minor units)' },
  { key: 'feeMinor', header: 'Fee (minor units)' },
  { key: 'currency', header: 'Currency' },
  { key: 'destination', header: 'Destination' },
  { key: 'kycTier', header: 'KYC tier' },
  { key: 'status', header: 'Status' },
  { key: 'requestedAt', header: 'Requested' },
];

function tabStatus(tab: string): string {
  if (tab === 'pending') return 'pending_review';
  return tab;
}

function allowedActions(status: string): WithdrawalAction[] {
  if (status === 'pending_review') return ['approve', 'reject'];
  if (status === 'approved') return ['process', 'reject'];
  if (status === 'processing') return ['pay', 'fail'];
  if (status === 'failed') return ['retry'];
  if (status === 'retrying') return ['pay'];
  return [];
}

export default function FinanceWithdrawals() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>(tabStatus(activeTab));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<{ action: WithdrawalAction; withdrawal: FinanceWithdrawalListItem } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  useEffect(() => {
    setStatusFilter(tabStatus(activeTab));
    setPage(1);
  }, [activeTab]);

  const query = useQuery({
    queryKey: ['finance', 'withdrawals', page, pageSize, search, statusFilter],
    queryFn: () =>
      apiList<FinanceWithdrawalListItem>('/finance/withdrawals', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status: statusFilter === 'all' ? undefined : statusFilter || undefined },
      }),
    placeholderData: (previous) => previous,
  });

  const detail = useQuery({
    queryKey: ['finance', 'withdrawal', detailId],
    queryFn: () => apiRequest<FinanceWithdrawalListItem>(`/finance/withdrawals/${detailId}`),
    enabled: Boolean(detailId),
  });

  const mutation = useMutation({
    mutationFn: (input: { action: WithdrawalAction; id: string; reason: string; stepUpToken?: string }) =>
      apiRequest<FinanceWithdrawalListItem>(`/finance/withdrawals/${input.id}/${input.action}`, {
        method: 'POST',
        body: { reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: (result, variables) => {
      const labels: Record<WithdrawalAction, string> = {
        approve: 'Withdrawal approved.',
        reject: 'Withdrawal rejected.',
        process: 'Withdrawal is processing.',
        pay: 'Withdrawal marked as paid.',
        fail: 'Withdrawal marked as failed.',
        retry: 'Withdrawal is retrying. Filter by Retrying to mark it paid.',
      };
      toast.success(labels[variables.action], { description: variables.action === 'retry' ? `Status: ${result.status.replace(/_/g, ' ')}` : undefined });
      void queryClient.invalidateQueries({ queryKey: ['finance', 'withdrawals'] });
      void queryClient.invalidateQueries({ queryKey: ['finance', 'withdrawal'] });
      void queryClient.invalidateQueries({ queryKey: ['finance', 'wallets'] });
    },
  });

  const data = query.data;
  const meta = data?.meta as WithdrawalsMeta | undefined;
  const stats = meta?.stats ?? {
    pendingCount: 0,
    pendingValueMinor: '0',
    paid30dMinor: '0',
    paid30dCount: 0,
    failureRate: 0,
    totalCount: 0,
  };
  const canApprove = can('finance.withdrawals.approve');

  const columns: DataTableColumn<FinanceWithdrawalListItem>[] = [
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.reference}</strong>
          <small>{row.walletCode}</small>
        </span>
      ),
    },
    {
      key: 'userName',
      header: 'User',
      render: (row) => (
        <span className="ov-table-main">
          <strong>
            {row.userName}
            {row.isSample ? <span className="pp-sample-pill">Sample</span> : null}
          </strong>
          <small>@{row.userHandle}</small>
        </span>
      ),
    },
    {
      key: 'amountMinor',
      header: 'Amount',
      align: 'right',
      width: '150px',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{formatMinor(Number(row.amountMinor), row.currency)}</strong>
          <small>fee {formatMinor(Number(row.feeMinor), row.currency)}</small>
        </span>
      ),
    },
    { key: 'currency', header: 'Currency', width: '80px' },
    {
      key: 'destination',
      header: 'Destination bank',
      width: '180px',
      render: (row) => destinationText(row.destination),
    },
    {
      key: 'kycTier',
      header: 'KYC tier',
      width: '90px',
      render: (row) => (row.kycTier ? `Tier ${row.kycTier}` : '—'),
    },
    {
      key: 'status',
      header: 'Status',
      width: '140px',
      render: (row) => (
        <span className="ov-table-main">
          <FinanceStatusBadge status={row.status} />
          {row.failureReason ? <small>{row.failureReason}</small> : null}
        </span>
      ),
    },
    {
      key: 'requestedAt',
      header: 'Requested',
      width: '150px',
      render: (row) => <span className="ov-mono">{formatDateTime(row.requestedAt)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '280px',
      align: 'right',
      render: (row) => (
        <div className="pp-actions">
          <button type="button" className="pp-action-btn" onClick={() => setDetailId(row.id)}>
            Timeline
          </button>
          {canApprove
            ? allowedActions(row.status).map((action) => (
                <button
                  key={action}
                  type="button"
                  className={`pp-action-btn ${ACTION_META[action].tone === 'danger' ? 'is-danger' : ''}`}
                  onClick={() => setDialog({ action, withdrawal: row })}
                >
                  {ACTION_META[action].shortLabel}
                </button>
              ))
            : null}
        </div>
      ),
    },
  ];

  const exportRows = (data?.items ?? []).map((row) => ({
    reference: row.reference,
    userName: row.userName,
    userHandle: row.userHandle,
    amountMinor: row.amountMinor,
    feeMinor: row.feeMinor,
    currency: row.currency,
    destination: destinationText(row.destination),
    kycTier: row.kycTier ?? '',
    status: row.status,
    requestedAt: row.requestedAt,
  }));

  const detailData = detail.data ?? data?.items.find((item) => item.id === detailId) ?? null;

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Finance"
        title="Withdrawals Management"
        subtitle="Approve, reject, process and pay withdrawal requests with step-up verification and a full status timeline."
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
            <ExportButton filename="withdrawals.csv" columns={EXPORT_COLUMNS} rows={exportRows} disabled={!data} />
          </>
        }
      />
      <PeopleTabs basePath="/finance/withdrawals" tabs={TABS} />

      <section className="ov-kpi-grid" aria-label="Withdrawal indicators">
        <PeopleKpi
          label="Pending value"
          value={formatMinor(Number(stats.pendingValueMinor), 'NGN')}
          hint={`${formatNumber(stats.pendingCount)} awaiting review`}
          icon={Clock}
          color="#d97706"
        />
        <PeopleKpi label="Pending count" value={formatNumber(stats.pendingCount)} hint="Pending review" icon={HandCoins} color="#2f5be0" />
        <PeopleKpi
          label="Paid (30d)"
          value={formatMinor(Number(stats.paid30dMinor), 'NGN')}
          hint={`${formatNumber(stats.paid30dCount)} payouts`}
          icon={CheckCircle2}
          color="#0b815a"
        />
        <PeopleKpi label="Failure rate" value={`${stats.failureRate}%`} hint={`${formatNumber(stats.totalCount)} total requests`} icon={AlertTriangle} color="#d92d2d" />
      </section>

      <FilterBar
        label="Withdrawal filters"
        onSubmit={() => {
          setSearch(searchDraft.trim());
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setStatusFilter(tabStatus(activeTab));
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
              <option value="pending_review">Pending review</option>
              <option value="approved">Approved</option>
              <option value="processing">Processing</option>
              <option value="retrying">Retrying</option>
              <option value="paid">Paid</option>
              <option value="rejected">Rejected</option>
              <option value="failed">Failed</option>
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
            placeholder="Reference, user, handle or wallet ID"
          />
        </label>
      </FilterBar>

      {query.isLoading && !data ? (
        <OverviewLoading label="Loading withdrawals…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh withdrawals: {describeApiError(query.error)}
            </div>
          ) : null}
          <div className="pp-card">
            <DataTable
              columns={columns}
              rows={data?.items ?? []}
              rowKey={(row) => row.id}
              loading={query.isFetching}
              caption="Withdrawals"
              emptyTitle="No withdrawals match these filters"
              emptyDescription="Try another tab, status or clear the search."
            />
            <Pagination
              page={page}
              pageSize={pageSize}
              total={meta?.total ?? 0}
              itemLabel="withdrawals"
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

      <FinanceDrawer
        open={detailId !== null}
        title={detailData ? `Withdrawal ${detailData.reference}` : 'Withdrawal timeline'}
        subtitle={detailData ? `${detailData.userName} · ${formatMinor(Number(detailData.amountMinor), detailData.currency)}` : undefined}
        onClose={() => setDetailId(null)}
      >
        {!detailData ? (
          <OverviewLoading label="Loading withdrawal…" />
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
                <dt>Destination</dt>
                <dd>{destinationText(detailData.destination)}</dd>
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
                <dt>KYC tier</dt>
                <dd>{detailData.kycTier ? `Tier ${detailData.kycTier}` : '—'}</dd>
              </div>
              <div>
                <dt>PIN verified</dt>
                <dd>{detailData.pinVerified ? 'Yes' : 'No'}</dd>
              </div>
              <div>
                <dt>Wallet</dt>
                <dd className="ov-mono">{detailData.walletCode}</dd>
              </div>
              <div>
                <dt>Requested</dt>
                <dd>{formatDateTime(detailData.requestedAt)}</dd>
              </div>
              <div>
                <dt>Processed</dt>
                <dd>{detailData.processedAt ? formatDateTime(detailData.processedAt) : '—'}</dd>
              </div>
              <div>
                <dt>Paid</dt>
                <dd>{detailData.paidAt ? formatDateTime(detailData.paidAt) : '—'}</dd>
              </div>
            </dl>
            {detailData.failureReason ? (
              <p className="ov-inline-error" role="alert">
                {detailData.failureReason}
              </p>
            ) : null}
            <h3 className="ff-section-title">Status timeline</h3>
            {(detailData.events ?? []).length === 0 ? (
              <p className="pp-empty-note">No timeline events recorded yet.</p>
            ) : (
              <ul className="pp-timeline">
                {(detailData.events ?? []).map((event) => (
                  <li key={event.id}>
                    <strong>
                      {event.fromStatus ? `${event.fromStatus.replace(/_/g, ' ')} → ` : ''}
                      {event.toStatus.replace(/_/g, ' ')}
                    </strong>
                    <small>
                      {event.note ?? 'Status changed'} · {formatDateTime(event.createdAt)}
                    </small>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </FinanceDrawer>

      <ActionDialog
        open={dialog !== null}
        title={dialog ? `${ACTION_META[dialog.action].title} · ${dialog.withdrawal.reference}` : ''}
        description={dialog ? ACTION_META[dialog.action].copy : undefined}
        confirmLabel={dialog ? ACTION_META[dialog.action].label : 'Confirm'}
        reasonMode="required"
        requireStepUp
        tone={dialog ? ACTION_META[dialog.action].tone : 'primary'}
        onClose={() => setDialog(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!dialog) return;
          await mutation.mutateAsync({
            action: dialog.action,
            id: dialog.withdrawal.id,
            reason: reason ?? '',
            stepUpToken,
          });
        }}
      />
    </div>
  );
}
