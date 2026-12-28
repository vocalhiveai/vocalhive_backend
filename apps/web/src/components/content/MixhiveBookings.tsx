'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { ActionDialog, FormDialog, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentDrawer, ContentStatusBadge, money, when } from './ContentUi';
import {
  totalOf,
  useMixhiveAction,
  useMixhiveList,
  type ActionState,
  type BookingDetail,
  type BookingItem,
  type PricingRule,
} from './MixhiveUi';

const TABS = [
  { key: 'requests', label: 'Requests' },
  { key: 'quotes', label: 'Quotes' },
  { key: 'active', label: 'Active' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'disputes', label: 'Disputes' },
  { key: 'pricing', label: 'Pricing & Fees' },
] as const;

const CANCELLABLE = ['draft', 'requested', 'quoted', 'negotiating', 'agreed', 'awaiting_payment', 'paid', 'confirmed', 'in_progress'];
const REFUNDABLE = ['paid', 'confirmed', 'in_progress', 'completed', 'disputed'];
const EARNINGS_RELEASABLE = ['confirmed', 'in_progress', 'completed'];

export default function MixhiveBookings() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('content.mixhive.manage');
  const actionMutation = useMixhiveAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [pricingEdit, setPricingEdit] = useState<PricingRule | null>(null);

  const bookingsQuery = useMixhiveList<BookingItem>('/mixhive/bookings', {
    page,
    pageSize,
    search,
    filters: { view: activeTab === 'pricing' ? undefined : activeTab },
    enabled: activeTab !== 'pricing',
  });
  const pricingQuery = useQuery({
    queryKey: ['content', 'mixhive', 'bookings', 'pricing'],
    queryFn: () => apiRequest<{ items: PricingRule[] }>('/mixhive/bookings/pricing'),
    enabled: activeTab === 'pricing',
  });
  const detailQuery = useQuery({
    queryKey: ['content', 'mixhive', 'bookings', 'detail', detailId],
    queryFn: () => apiRequest<BookingDetail>(`/mixhive/bookings/${detailId}`),
    enabled: Boolean(detailId),
  });

  const bookingColumns: DataTableColumn<BookingItem>[] = [
    {
      key: 'reference',
      header: 'Booking',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.reference}</strong>
          <small>{row.eventCategory ?? 'Event'} · {row.performanceType}</small>
        </span>
      ),
    },
    {
      key: 'customerName',
      header: 'Customer',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.customerName}</strong>
          <small>@{row.customerHandle}</small>
        </span>
      ),
    },
    { key: 'djName', header: 'DJ' },
    { key: 'eventDate', header: 'Event', render: (row) => `${row.eventDate ?? '—'}${row.startTime ? ` · ${row.startTime}` : ''}` },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => money(row.amountMinor, row.currency) },
    { key: 'depositMinor', header: 'Deposit', align: 'right', render: (row) => money(row.depositMinor, row.currency) },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <span className="ct-row-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setDetailId(row.id)}>
            View
          </button>
          {canManage && row.status === 'disputed' ? (
            <>
              <button
                type="button"
                className="console-btn console-btn-primary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/bookings/${row.id}/resolve-dispute`,
                    title: `Resolve ${row.reference} as completed`,
                    description: 'The booking is marked completed and the dispute closes.',
                    confirmLabel: 'Mark completed',
                    body: { outcome: 'completed' },
                  })
                }
              >
                Resolve completed
              </button>
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/bookings/${row.id}/resolve-dispute`,
                    title: `Resolve ${row.reference} as cancelled`,
                    description: 'The booking is marked cancelled and the dispute closes.',
                    confirmLabel: 'Mark cancelled',
                    tone: 'danger',
                    body: { outcome: 'cancelled' },
                  })
                }
              >
                Resolve cancelled
              </button>
            </>
          ) : null}
          {canManage && REFUNDABLE.includes(row.status) ? (
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() =>
                setAction({
                  url: `/mixhive/bookings/${row.id}/refund`,
                  title: `Refund ${row.reference}`,
                  description: `Refund the deposit ${money(row.depositMinor, row.currency)} to the customer cash wallet through finance.`,
                  confirmLabel: 'Issue refund',
                  tone: 'danger',
                  stepUp: true,
                  body: {},
                })
              }
            >
              Refund
            </button>
          ) : null}
          {canManage && EARNINGS_RELEASABLE.includes(row.status) ? (
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() =>
                setAction({
                  url: `/mixhive/bookings/${row.id}/release-earnings`,
                  title: `Release earnings for ${row.reference}`,
                  description: 'This settles the booking as completed and marks DJ earnings released.',
                  confirmLabel: 'Release earnings',
                  stepUp: true,
                  body: {},
                })
              }
            >
              Release earnings
            </button>
          ) : null}
          {canManage && CANCELLABLE.includes(row.status) ? (
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() =>
                setAction({
                  url: `/mixhive/bookings/${row.id}/cancel`,
                  title: `Cancel ${row.reference}`,
                  description: 'The customer and DJ see the cancellation reason in the booking timeline.',
                  confirmLabel: 'Cancel booking',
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
  ];

  const pricingColumns: DataTableColumn<PricingRule>[] = [
    {
      key: 'name',
      header: 'Rule',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small className="ct-mono">{row.key}</small>
        </span>
      ),
    },
    {
      key: 'value',
      header: 'Value',
      align: 'right',
      render: (row) => (row.ratePercent !== null ? `${row.ratePercent}%` : money(row.amountMinor, row.currency ?? 'NGN')),
    },
    { key: 'description', header: 'Description', render: (row) => row.description ?? '—' },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: PricingRule) => (
              <button type="button" className="console-btn console-btn-secondary" onClick={() => setPricingEdit(row)}>
                Edit
              </button>
            ),
          },
        ]
      : []),
  ];

  const detail = detailQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#4f46e5' } as CSSProperties}>
      <PageHead
        eyebrow="Mixhive"
        title="Bookings"
        subtitle="Booking requests, quotes, active events, completed work, cancellations, disputes and pricing rules."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => (activeTab === 'pricing' ? void pricingQuery.refetch() : void bookingsQuery.refetch())}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      <PeopleTabs basePath="/content/mixhive/bookings" tabs={TABS} />

      {activeTab !== 'pricing' ? (
        <>
          <FilterBar
            onSubmit={() => {
              setSearch(searchDraft);
              setPage(1);
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setPage(1);
            }}
          >
            <label className="ct-field">
              <span>Search</span>
              <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Booking reference, customer, DJ or event" />
            </label>
          </FilterBar>
          <DataTable
            columns={bookingColumns}
            rows={bookingsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={bookingsQuery.isLoading || bookingsQuery.isFetching}
            error={bookingsQuery.isError ? describeApiError(bookingsQuery.error) : null}
            onRetry={() => void bookingsQuery.refetch()}
            emptyTitle="No bookings in this view"
            caption="Mixhive bookings"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(bookingsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="bookings" />
        </>
      ) : null}

      {activeTab === 'pricing' ? (
        pricingQuery.isLoading ? (
          <OverviewLoading label="Loading Mixhive pricing rules…" />
        ) : pricingQuery.isError ? (
          <OverviewError message={describeApiError(pricingQuery.error)} onRetry={() => void pricingQuery.refetch()} />
        ) : (
          <ContentCard title="Pricing and fee rules" subtitle="Rates come from fee_rules and are read by booking and payout flows.">
            <DataTable
              columns={pricingColumns}
              rows={pricingQuery.data?.items ?? []}
              rowKey={(row) => row.id}
              emptyTitle="No pricing rules"
              density="compact"
              caption="Mixhive pricing rules"
            />
          </ContentCard>
        )
      ) : null}

      <ContentDrawer
        open={Boolean(detailId)}
        title={detail?.reference ?? 'Booking detail'}
        subtitle={detail ? `${detail.customerName} · ${detail.djName}` : 'Loading booking…'}
        onClose={() => setDetailId(null)}
      >
        {detailQuery.isLoading ? (
          <OverviewLoading label="Loading booking…" />
        ) : detailQuery.isError ? (
          <OverviewError message={describeApiError(detailQuery.error)} onRetry={() => void detailQuery.refetch()} />
        ) : detail ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <dl className="ct-detail-list">
              <div><dt>Status</dt><dd><ContentStatusBadge status={detail.status} /></dd></div>
              <div><dt>Event date</dt><dd>{detail.eventDate ?? '—'} {detail.startTime ? `${detail.startTime}–${detail.endTime ?? ''}` : ''}</dd></div>
              <div><dt>Venue</dt><dd>{detail.venue ?? '—'}</dd></div>
              <div><dt>Amount</dt><dd>{money(detail.amountMinor, detail.currency)}</dd></div>
              <div><dt>Platform fee</dt><dd>{money(detail.platformFeeMinor, detail.currency)}</dd></div>
              <div><dt>Deposit</dt><dd>{money(detail.depositMinor, detail.currency)} ({detail.depositPercent}%)</dd></div>
              <div><dt>Finance hold</dt><dd>{detail.holdState ?? 'No hold'}</dd></div>
            </dl>
            <ContentCard title="Quotes" subtitle={`${detail.quotes.length} version(s)`}>
              {detail.quotes.length === 0 ? (
                <p className="ct-empty">No quotes</p>
              ) : (
                <DataTable
                  columns={[
                    { key: 'version', header: 'Version', render: (row) => `v${row.version}` },
                    { key: 'totalMinor', header: 'Total', align: 'right', render: (row) => money(row.totalMinor, detail.currency) },
                    { key: 'depositMinor', header: 'Deposit', align: 'right', render: (row) => money(row.depositMinor, detail.currency) },
                    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
                    { key: 'expiresAt', header: 'Expires', render: (row) => when(row.expiresAt) },
                  ]}
                  rows={detail.quotes}
                  rowKey={(row) => row.id}
                  density="compact"
                />
              )}
            </ContentCard>
            <ContentCard title="Agreement" subtitle="Accepted snapshot">
              {detail.agreement ? (
                <dl className="ct-detail-list">
                  <div><dt>Customer accepted</dt><dd>{when(detail.agreement.acceptedByCustomerAt)}</dd></div>
                  <div><dt>DJ accepted</dt><dd>{when(detail.agreement.acceptedByDjAt)}</dd></div>
                  <div><dt>Snapshot</dt><dd><span className="ct-mono">{JSON.stringify(detail.agreement.snapshot)}</span></dd></div>
                </dl>
              ) : (
                <p className="ct-empty">No agreement yet.</p>
              )}
            </ContentCard>
            <ContentCard title="Timeline" subtitle="Status history and notes">
              {detail.events.length === 0 ? (
                <p className="ct-empty">No events</p>
              ) : (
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
          setAction(null);
          if (detailId) void detailQuery.refetch();
        }}
      />

      <FormDialog
        open={Boolean(pricingEdit)}
        title={pricingEdit ? `Edit pricing: ${pricingEdit.name}` : 'Edit pricing'}
        description="Update the percentage or fixed amount used by Mixhive flows."
        onClose={() => setPricingEdit(null)}
        onSubmit={async (form) => {
          if (!pricingEdit) return;
          const isPercent = pricingEdit.ratePercent !== null;
          const value = String(form.get('value') ?? '');
          await actionMutation.mutateAsync({
            url: `/mixhive/bookings/pricing/${encodeURIComponent(pricingEdit.key)}`,
            method: 'PATCH',
            body: {
              ...(isPercent ? { ratePercent: value } : { amountMinor: value }),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setPricingEdit(null);
        }}
      >
        <label className="ct-field">
          <span>{pricingEdit?.ratePercent !== null ? 'Rate (%)' : 'Amount (minor units)'}</span>
          <input name="value" type="number" step={pricingEdit?.ratePercent !== null ? '0.01' : '1'} min={0} defaultValue={pricingEdit?.ratePercent ?? pricingEdit?.amountMinor ?? ''} required />
        </label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
