'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BadgeDollarSign, CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type { PeoplePayoutListItem } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatMinor, formatNumber } from '@/components/overview/format';
import {
  ActionDialog,
  PeopleKpi,
  PeopleStatusBadge,
  PeopleTabs,
  destinationLabel,
  resolveTab,
  usePermissions,
} from './PeopleUi';

const TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'paid', label: 'Paid' },
  { key: 'failed', label: 'Failed' },
] as const;

type PayoutAction = 'approve' | 'hold' | 'mark-paid' | 'retry';

interface PayoutsMeta extends ListMeta {
  stats?: { pendingCount: number; pendingValueMinor: string; approvedCount: number; paidCount: number; failedCount: number };
}

interface PayoutDialogState {
  action: PayoutAction;
  payout: PeoplePayoutListItem;
}

const EXPORT_COLUMNS = [
  { key: 'reference', header: 'Payout' },
  { key: 'creatorName', header: 'Creator' },
  { key: 'creatorHandle', header: 'Handle' },
  { key: 'amountMinor', header: 'Amount (minor units)' },
  { key: 'currency', header: 'Currency' },
  { key: 'destination', header: 'Destination' },
  { key: 'status', header: 'Status' },
  { key: 'createdAt', header: 'Requested' },
  { key: 'paidAt', header: 'Paid' },
];

const ACTION_LABELS: Record<PayoutAction, { title: string; copy: string; label: string; tone: 'primary' | 'danger' }> = {
  approve: {
    title: 'Approve creator payout',
    copy: 'Approval moves the payout forward for payment. This is a high-risk money action and needs step-up verification.',
    label: 'Approve payout',
    tone: 'primary',
  },
  hold: {
    title: 'Put creator payout on hold',
    copy: 'The payout is paused until it is approved or reviewed again. The creator receives the reason.',
    label: 'Hold payout',
    tone: 'danger',
  },
  'mark-paid': {
    title: 'Mark creator payout as paid',
    copy: 'Confirm that the bank transfer completed. This updates the payout to paid and notifies the creator.',
    label: 'Mark as paid',
    tone: 'primary',
  },
  retry: {
    title: 'Retry failed creator payout',
    copy: 'The failed payout returns to pending so the payment can be attempted again.',
    label: 'Retry payout',
    tone: 'primary',
  },
};

export default function PeoplePayouts() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>(activeTab);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<PayoutDialogState | null>(null);

  useEffect(() => {
    setStatusFilter(activeTab);
    setPage(1);
  }, [activeTab]);

  const query = useQuery({
    queryKey: ['people', 'payouts', page, pageSize, search, statusFilter],
    queryFn: () =>
      apiList<PeoplePayoutListItem>('/people/creator-payouts', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status: statusFilter === 'all' ? undefined : statusFilter },
      }),
    placeholderData: (previous) => previous,
  });

  const mutation = useMutation({
    mutationFn: (input: { action: PayoutAction; id: string; reason: string; stepUpToken?: string }) =>
      apiRequest<PeoplePayoutListItem>(`/people/creator-payouts/${input.id}/${input.action}`, {
        method: 'POST',
        body: { reason: input.reason },
        stepUpToken: input.stepUpToken,
      }),
    onSuccess: (_, variables) => {
      const labels: Record<PayoutAction, string> = {
        approve: 'Payout approved.',
        hold: 'Payout placed on hold.',
        'mark-paid': 'Payout marked as paid.',
        retry: 'Payout queued for retry.',
      };
      toast.success(labels[variables.action]);
      void queryClient.invalidateQueries({ queryKey: ['people', 'payouts'] });
    },
  });

  const data = query.data;
  const meta = data?.meta as PayoutsMeta | undefined;
  const stats = meta?.stats ?? { pendingCount: 0, pendingValueMinor: '0', approvedCount: 0, paidCount: 0, failedCount: 0 };
  const canManage = can('people.creator_payouts.manage');

  const columns: DataTableColumn<PeoplePayoutListItem>[] = [
    {
      key: 'reference',
      header: 'Payout',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.reference}</strong>
          <small>{formatDateTime(row.createdAt)}</small>
        </span>
      ),
    },
    {
      key: 'creatorName',
      header: 'Creator',
      render: (row) => (
        <Link href={`/people/creators/${row.creatorId}`} className="pp-person-link">
          <span className="ov-table-main">
            <strong>{row.creatorName}</strong>
            <small>@{row.creatorHandle}</small>
          </span>
        </Link>
      ),
    },
    {
      key: 'amountMinor',
      header: 'Amount',
      width: '130px',
      align: 'right',
      sortable: true,
      render: (row) => <strong>{formatMinor(Number(row.amountMinor), row.currency)}</strong>,
    },
    {
      key: 'destination',
      header: 'Destination',
      width: '190px',
      render: (row) => destinationLabel(row.destination),
    },
    {
      key: 'status',
      header: 'Status',
      width: '120px',
      render: (row) => (
        <span className="ov-table-main">
          <PeopleStatusBadge status={row.status} />
          {row.failureReason ? <small>{row.failureReason}</small> : null}
        </span>
      ),
    },
    {
      key: 'paidAt',
      header: 'Paid',
      width: '150px',
      render: (row) => <span className="ov-mono">{row.paidAt ? formatDateTime(row.paidAt) : '—'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: '220px',
      align: 'right',
      render: (row) => {
        if (!canManage) return <span className="pp-muted">View only</span>;
        return (
          <div className="pp-actions">
            {row.status === 'pending' || row.status === 'held' ? (
              <button type="button" className="pp-action-btn" onClick={() => setDialog({ action: 'approve', payout: row })}>
                Approve
              </button>
            ) : null}
            {row.status === 'pending' || row.status === 'approved' ? (
              <button type="button" className="pp-action-btn is-danger" onClick={() => setDialog({ action: 'hold', payout: row })}>
                Hold
              </button>
            ) : null}
            {row.status === 'approved' ? (
              <button type="button" className="pp-action-btn" onClick={() => setDialog({ action: 'mark-paid', payout: row })}>
                Mark paid
              </button>
            ) : null}
            {row.status === 'failed' ? (
              <button type="button" className="pp-action-btn" onClick={() => setDialog({ action: 'retry', payout: row })}>
                Retry
              </button>
            ) : null}
            {row.status === 'paid' ? <span className="pp-muted">Completed</span> : null}
          </div>
        );
      },
    },
  ];

  const exportRows = (data?.items ?? []).map((payout) => ({
    reference: payout.reference,
    creatorName: payout.creatorName,
    creatorHandle: payout.creatorHandle,
    amountMinor: payout.amountMinor,
    currency: payout.currency,
    destination: destinationLabel(payout.destination),
    status: payout.status,
    createdAt: payout.createdAt,
    paidAt: payout.paidAt ?? '',
  }));

  return (
    <div className="console-page" style={{ '--module-accent': '#6d3ee8' } as CSSProperties}>
      <PageHead
        eyebrow="People & Access"
        title="Creator Payouts"
        subtitle="Approve, hold, pay or retry creator payout requests with step-up confirmation."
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
            <ExportButton filename="creator-payouts.csv" columns={EXPORT_COLUMNS} rows={exportRows} disabled={!data} />
          </>
        }
      />
      <PeopleTabs basePath="/people/creator-payouts" tabs={TABS} />

      <section className="ov-kpi-grid" aria-label="Payout indicators">
        <PeopleKpi
          label="Pending payouts"
          value={formatMinor(Number(stats.pendingValueMinor), 'NGN')}
          hint={`${formatNumber(stats.pendingCount)} awaiting approval`}
          icon={Clock}
          color="#d97706"
        />
        <PeopleKpi label="Approved" value={formatNumber(stats.approvedCount)} hint="Ready to pay" icon={BadgeDollarSign} color="#2f5be0" />
        <PeopleKpi label="Paid" value={formatNumber(stats.paidCount)} hint="Completed payouts" icon={CheckCircle2} color="#0b815a" />
        <PeopleKpi label="Failed" value={formatNumber(stats.failedCount)} hint="Needs a retry" icon={XCircle} color="#d92d2d" />
      </section>

      <FilterBar
        label="Payout filters"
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
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="held">On hold</option>
              <option value="paid">Paid</option>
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
            placeholder="Payout reference, creator name or handle"
          />
        </label>
      </FilterBar>

      {query.isLoading && !data ? (
        <OverviewLoading label="Loading creator payouts…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh payouts: {describeApiError(query.error)}
            </div>
          ) : null}
          <div className="pp-card">
            <DataTable
              columns={columns}
              rows={data?.items ?? []}
              rowKey={(row) => row.id}
              loading={query.isFetching}
              caption="Creator payouts"
              emptyTitle="No payouts match these filters"
              emptyDescription="Try another tab or clear the search."
            />
            <Pagination
              page={page}
              pageSize={pageSize}
              total={meta?.total ?? 0}
              itemLabel="payouts"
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
        title={dialog ? `${ACTION_LABELS[dialog.action].title} · ${dialog.payout.reference}` : ''}
        description={dialog ? ACTION_LABELS[dialog.action].copy : undefined}
        confirmLabel={dialog ? ACTION_LABELS[dialog.action].label : 'Confirm'}
        reasonMode="required"
        requireStepUp
        tone={dialog ? ACTION_LABELS[dialog.action].tone : 'primary'}
        onClose={() => setDialog(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!dialog) return;
          await mutation.mutateAsync({
            action: dialog.action,
            id: dialog.payout.id,
            reason: reason ?? '',
            stepUpToken,
          });
        }}
      />
    </div>
  );
}
