'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Plus, RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber, formatPercent } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, money, when } from '@/components/content/ContentUi';
import { OpsTabs, OperationsStatusBadge, totalOf, useOperationsAction, useOperationsList } from './OperationsUi';
import SubscriptionAnalytics from './SubscriptionAnalytics';

const TABS = [
  { key: 'plans', label: 'Plans' },
  { key: 'subscribers', label: 'Subscribers' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'billing-events', label: 'Billing Events' },
  { key: 'coupons', label: 'Coupons' },
] as const;

interface Overview {
  kpis: {
    activeSubscribers: number;
    totalSubscribers: number;
    mrrMinor: string;
    arrMinor: string;
    arpuMinor: string;
    churnPercent: number;
    plans: number;
    publishedPlans: number;
  };
}

interface Plan {
  id: string;
  key: string;
  name: string;
  description: string | null;
  priceMinor: string;
  currency: string;
  interval: string;
  trialDays: number;
  features: Array<{ key?: string; label?: string; included?: boolean }>;
  status: string;
  sortOrder: number;
}

interface Subscriber {
  id: string;
  userName: string;
  userEmail: string | null;
  userHandle: string;
  planName: string;
  planInterval: string;
  priceMinor: string;
  currency: string;
  status: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  cancelledAt: string | null;
}

interface Coupon {
  id: string;
  code: string;
  discountType: string;
  percentOff: number | null;
  amountMinor: string | null;
  maxRedemptions: number | null;
  redemptions: number;
  expiresAt: string | null;
  status: string;
}

interface BillingEvent {
  id: string;
  subscriptionId: string;
  type: string;
  data: Record<string, unknown> | null;
  userName: string;
  userEmail: string | null;
  planName: string;
  createdAt: string;
}

interface ActionState {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  body: Record<string, unknown>;
  stepUp?: boolean;
  method?: 'POST' | 'PATCH';
}

function featureText(features: Plan['features'] | undefined): string {
  return (features ?? [])
    .map((feature, index) => `${feature.key ?? `feature_${index + 1}`}|${feature.label ?? feature.key ?? 'Feature'}|${feature.included === false ? 'no' : 'yes'}`)
    .join('\n');
}

function parseFeatures(value: FormDataEntryValue | null) {
  const raw = typeof value === 'string' ? value : '';
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 30)
    .map((line, index) => {
      const parts = line.split('|').map((part) => part.trim());
      if (parts.length >= 2) {
        return { key: parts[0] || `feature_${index + 1}`, label: parts[1] || parts[0], included: parts[2] !== 'no' };
      }
      return { key: line.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || `feature_${index + 1}`, label: line, included: true };
    });
}

export default function Subscriptions({ initialTab }: { initialTab?: string }) {
  const searchParams = useSearchParams();
  const activeTab = initialTab ?? resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('operations.subscriptions.manage');
  const actionMutation = useOperationsAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [planDialog, setPlanDialog] = useState<{ mode: 'create' } | { mode: 'edit'; plan: Plan } | null>(null);
  const [couponDialog, setCouponDialog] = useState(false);
  const [extendDialog, setExtendDialog] = useState<Subscriber | null>(null);

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setStatusFilter('');
  }, [activeTab]);

  const overview = useQuery({
    queryKey: ['operations', 'subscriptions', 'overview'],
    queryFn: () => apiRequest<Overview>('/operations/subscriptions/overview'),
  });
  const plansQuery = useOperationsList<Plan>('/operations/subscriptions/plans', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter },
    enabled: activeTab === 'plans',
  });
  const subscribersQuery = useOperationsList<Subscriber>('/operations/subscriptions/subscribers', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter },
    enabled: activeTab === 'subscribers',
  });
  const couponsQuery = useOperationsList<Coupon>('/operations/subscriptions/coupons', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter },
    enabled: activeTab === 'coupons',
  });
  const eventsQuery = useOperationsList<BillingEvent>('/operations/subscriptions/billing-events', {
    page,
    pageSize,
    search,
    filters: { type: statusFilter },
    enabled: activeTab === 'billing-events',
  });

  const tabs = TABS.map((tab) => ({
    ...tab,
    href: tab.key === 'analytics' ? '/operations/subscriptions/analytics' : `/operations/subscriptions?tab=${tab.key}`,
  }));

  async function savePlan(form: FormData) {
    const features = parseFeatures(form.get('features'));
    const base = {
      name: String(form.get('name') ?? '').trim(),
      description: String(form.get('description') ?? '').trim() || undefined,
      priceMinor: String(form.get('priceMinor') ?? '').trim(),
      currency: String(form.get('currency') ?? 'NGN').trim().toUpperCase(),
      interval: String(form.get('interval') ?? 'monthly'),
      trialDays: Number(form.get('trialDays') ?? 0),
      sortOrder: Number(form.get('sortOrder') ?? 0),
      features,
      reason: String(form.get('reason') ?? '').trim(),
    };
    if (planDialog && planDialog.mode === 'edit') {
      await actionMutation.mutateAsync({ url: `/operations/subscriptions/plans/${planDialog.plan.id}`, method: 'PATCH', body: base });
      return;
    }
    await actionMutation.mutateAsync({
      url: '/operations/subscriptions/plans',
      method: 'POST',
      body: { ...base, key: String(form.get('key') ?? '').trim().toLowerCase() },
    });
  }

  async function saveCoupon(form: FormData) {
    const discountType = String(form.get('discountType') ?? 'percent');
    const expires = String(form.get('expiresAt') ?? '').trim();
    const maxRedemptions = String(form.get('maxRedemptions') ?? '').trim();
    await actionMutation.mutateAsync({
      url: '/operations/subscriptions/coupons',
      method: 'POST',
      body: {
        code: String(form.get('code') ?? '').trim().toUpperCase(),
        discountType,
        ...(discountType === 'percent'
          ? { percentOff: Number(form.get('percentOff') ?? 0) }
          : { amountMinor: String(form.get('amountMinor') ?? '').trim() }),
        ...(maxRedemptions ? { maxRedemptions: Number(maxRedemptions) } : {}),
        ...(expires ? { expiresAt: new Date(`${expires}T23:59:59.000Z`).toISOString() } : {}),
        reason: String(form.get('reason') ?? '').trim(),
      },
    });
  }

  const planColumns: DataTableColumn<Plan>[] = [
    {
      key: 'name',
      header: 'Plan',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small>{row.key}</small>
        </span>
      ),
    },
    { key: 'priceMinor', header: 'Price', align: 'right', render: (row) => `${money(row.priceMinor, row.currency)} / ${row.interval}` },
    { key: 'trialDays', header: 'Trial days', align: 'right' },
    {
      key: 'features',
      header: 'Features',
      render: (row) => (
        <span className="ct-row-actions">
          {(row.features ?? []).filter((feature) => feature.included !== false).slice(0, 3).map((feature, index) => (
            <span className="ops-chip" key={`${row.id}-${index}`}>{feature.label ?? feature.key ?? 'Feature'}</span>
          ))}
          {(row.features ?? []).length === 0 ? '—' : null}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: Plan) => (
              <span className="ct-row-actions">
                <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit plan ${row.name}`} onClick={() => setPlanDialog({ mode: 'edit', plan: row })}>
                  Edit
                </button>
                {row.status !== 'published' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/operations/subscriptions/plans/${row.id}/action`,
                        title: `Publish ${row.name}`,
                        description: 'The plan becomes available for new subscribers.',
                        confirmLabel: 'Publish plan',
                        body: { action: 'publish' },
                      })
                    }
                  >
                    Publish
                  </button>
                ) : (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/operations/subscriptions/plans/${row.id}/action`,
                        title: `Archive ${row.name}`,
                        description: 'The plan is hidden from new subscribers. Existing subscribers stay on it.',
                        confirmLabel: 'Archive plan',
                        body: { action: 'archive' },
                      })
                    }
                  >
                    Archive
                  </button>
                )}
              </span>
            ),
          },
        ]
      : []),
  ];

  const subscriberColumns: DataTableColumn<Subscriber>[] = [
    {
      key: 'userName',
      header: 'Subscriber',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>@{row.userHandle} · {row.userEmail ?? 'no email'}</small>
        </span>
      ),
    },
    { key: 'planName', header: 'Plan', render: (row) => `${row.planName} · ${money(row.priceMinor, row.currency)}/${row.planInterval}` },
    { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
    { key: 'currentPeriodEnd', header: 'Period end', render: (row) => when(row.currentPeriodEnd) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: Subscriber) => (
              <span className="ct-row-actions">
                {['active', 'trialing', 'past_due'].includes(row.status) ? (
                  <>
                    <button type="button" className="console-btn console-btn-secondary" aria-label={`Extend ${row.userName}'s subscription`} onClick={() => setExtendDialog(row)}>
                      Extend
                    </button>
                    <button
                      type="button"
                      className="console-btn console-btn-secondary"
                      onClick={() =>
                        setAction({
                          url: `/operations/subscriptions/subscribers/${row.id}/action`,
                          title: `Cancel ${row.userName}'s subscription`,
                          description: 'The subscription is cancelled and the user is notified.',
                          confirmLabel: 'Cancel subscription',
                          body: { action: 'cancel' },
                        })
                      }
                    >
                      Cancel
                    </button>
                  </>
                ) : null}
                {row.status !== 'trialing' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/operations/subscriptions/subscribers/${row.id}/refund`,
                        title: `Refund ${row.userName}`,
                        description: 'The full plan price is returned to the user wallet through finance.',
                        confirmLabel: 'Refund subscription',
                        body: {},
                        stepUp: true,
                      })
                    }
                  >
                    Refund
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const couponColumns: DataTableColumn<Coupon>[] = [
    { key: 'code', header: 'Code', render: (row) => <span className="ct-mono">{row.code}</span> },
    {
      key: 'discount',
      header: 'Discount',
      render: (row) => (row.discountType === 'percent' ? `${row.percentOff ?? 0}% off` : `${money(row.amountMinor)} off`),
    },
    { key: 'redemptions', header: 'Redemptions', align: 'right', render: (row) => `${row.redemptions}${row.maxRedemptions ? ` / ${row.maxRedemptions}` : ''}` },
    { key: 'expiresAt', header: 'Expires', render: (row) => when(row.expiresAt) },
    { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: Coupon) => (
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/operations/subscriptions/coupons/${row.id}`,
                    method: 'PATCH',
                    title: `${row.status === 'active' ? 'Disable' : 'Enable'} coupon ${row.code}`,
                    description: 'This changes whether the coupon can be redeemed.',
                    confirmLabel: row.status === 'active' ? 'Disable coupon' : 'Enable coupon',
                    body: { status: row.status === 'active' ? 'disabled' : 'active' },
                  })
                }
              >
                {row.status === 'active' ? 'Disable' : 'Enable'}
              </button>
            ),
          },
        ]
      : []),
  ];

  const eventColumns: DataTableColumn<BillingEvent>[] = [
    { key: 'createdAt', header: 'Time', render: (row) => when(row.createdAt) },
    {
      key: 'userName',
      header: 'User',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>{row.userEmail ?? '—'}</small>
        </span>
      ),
    },
    { key: 'planName', header: 'Plan' },
    { key: 'type', header: 'Event', render: (row) => <OperationsStatusBadge status={row.type} /> },
    { key: 'data', header: 'Details', render: (row) => (row.data ? JSON.stringify(row.data) : '—') },
  ];

  return (
    <div className="console-page">
      <PageHead
        eyebrow="Operations · Subscription Plans"
        title="Subscriptions"
        subtitle="Plans, subscribers, coupons, billing events and revenue analytics."
        actions={
          <>
            {canManage && activeTab === 'plans' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setPlanDialog({ mode: 'create' })}>
                <Plus size={14} aria-hidden="true" /> New plan
              </button>
            ) : null}
            {canManage && activeTab === 'coupons' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setCouponDialog(true)}>
                <Plus size={14} aria-hidden="true" /> New coupon
              </button>
            ) : null}
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void overview.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />

      {overview.isLoading ? <OverviewLoading label="Loading subscription overview…" /> : null}
      {overview.isError ? <OverviewError message={describeApiError(overview.error)} onRetry={() => void overview.refetch()} /> : null}
      {overview.data ? (
        <div className="ops-kpi-grid">
          <PeopleKpi label="Active subscribers" value={formatNumber(overview.data.kpis.activeSubscribers)} hint={`${overview.data.kpis.totalSubscribers} total`} color="#0891b2" />
          <PeopleKpi label="MRR" value={money(overview.data.kpis.mrrMinor)} color="#0b815a" />
          <PeopleKpi label="ARR" value={money(overview.data.kpis.arrMinor)} color="#4f46e5" />
          <PeopleKpi label="Churn" value={formatPercent(overview.data.kpis.churnPercent)} hint="Last 30 days" color="#ec4899" />
          <PeopleKpi label="ARPU" value={money(overview.data.kpis.arpuMinor)} hint={`${overview.data.kpis.publishedPlans} published plans`} color="#ff7a00" />
        </div>
      ) : null}

      <OpsTabs tabs={tabs} active={activeTab} />

      {activeTab === 'analytics' ? <SubscriptionAnalytics embedded /> : null}

      {activeTab === 'plans' ? (
        <ContentCard title="Subscription plans" subtitle="Feature matrix, trial days and publishing state.">
          <FilterBar
            onSubmit={() => {
              setPage(1);
              setSearch(searchDraft.trim());
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setStatusFilter('');
              setPage(1);
            }}
            actions={
              <select className="console-select" aria-label="Plan status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                <option value="">All statuses</option>
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </select>
            }
          >
            <input className="console-input" placeholder="Search plans…" aria-label="Search plans" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
          </FilterBar>
          <DataTable
            columns={planColumns}
            rows={plansQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={plansQuery.isLoading}
            error={plansQuery.isError ? describeApiError(plansQuery.error) : null}
            onRetry={() => void plansQuery.refetch()}
            emptyTitle="No plans found"
            emptyDescription="Create a plan or clear the filters."
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(plansQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="plans" />
        </ContentCard>
      ) : null}

      {activeTab === 'subscribers' ? (
        <ContentCard title="Subscribers" subtitle="Active, trialing, cancelled and expired subscribers.">
          <FilterBar
            onSubmit={() => {
              setPage(1);
              setSearch(searchDraft.trim());
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setStatusFilter('');
              setPage(1);
            }}
            actions={
              <select className="console-select" aria-label="Subscriber status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                <option value="">All statuses</option>
                {['trialing', 'active', 'past_due', 'cancelled', 'expired'].map((status) => (
                  <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                ))}
              </select>
            }
          >
            <input className="console-input" placeholder="Search subscribers…" aria-label="Search subscribers" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
          </FilterBar>
          <DataTable
            columns={subscriberColumns}
            rows={subscribersQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={subscribersQuery.isLoading}
            error={subscribersQuery.isError ? describeApiError(subscribersQuery.error) : null}
            onRetry={() => void subscribersQuery.refetch()}
            emptyTitle="No subscribers found"
            emptyDescription="Subscribers appear here after they choose a plan."
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(subscribersQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="subscribers" />
        </ContentCard>
      ) : null}

      {activeTab === 'billing-events' ? (
        <ContentCard title="Billing events" subtitle="Subscriptions, renewals, cancellations and failed payments.">
          <FilterBar
            onSubmit={() => {
              setPage(1);
              setSearch(searchDraft.trim());
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setStatusFilter('');
              setPage(1);
            }}
            actions={
              <select className="console-select" aria-label="Event type" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                <option value="">All event types</option>
                {['created', 'upgraded', 'downgraded', 'extended', 'cancelled', 'refunded', 'payment_failed'].map((type) => (
                  <option key={type} value={type}>{type.replace(/_/g, ' ')}</option>
                ))}
              </select>
            }
          >
            <input className="console-input" placeholder="Search billing events…" aria-label="Search billing events" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
          </FilterBar>
          <DataTable
            columns={eventColumns}
            rows={eventsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={eventsQuery.isLoading}
            error={eventsQuery.isError ? describeApiError(eventsQuery.error) : null}
            onRetry={() => void eventsQuery.refetch()}
            emptyTitle="No billing events"
            emptyDescription="Billing events appear here when subscriptions change."
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(eventsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="events" />
        </ContentCard>
      ) : null}

      {activeTab === 'coupons' ? (
        <ContentCard title="Coupons" subtitle="Discount codes for subscription checkout.">
          <FilterBar
            onSubmit={() => {
              setPage(1);
              setSearch(searchDraft.trim());
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setStatusFilter('');
              setPage(1);
            }}
            actions={
              <select className="console-select" aria-label="Coupon status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                <option value="">All statuses</option>
                {['active', 'disabled', 'expired'].map((status) => (
                  <option key={status} value={status}>{status}</option>
                ))}
              </select>
            }
          >
            <input className="console-input" placeholder="Search coupon code…" aria-label="Search coupons" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
          </FilterBar>
          <DataTable
            columns={couponColumns}
            rows={couponsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={couponsQuery.isLoading}
            error={couponsQuery.isError ? describeApiError(couponsQuery.error) : null}
            onRetry={() => void couponsQuery.refetch()}
            emptyTitle="No coupons"
            emptyDescription="Create a coupon to offer a subscription discount."
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(couponsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="coupons" />
        </ContentCard>
      ) : null}

      <ActionDialog
        open={action !== null}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.stepUp ? 'danger' : 'primary'}
        requireStepUp={action?.stepUp}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!action) return;
          await actionMutation.mutateAsync({ url: action.url, method: action.method, body: { ...action.body, reason }, stepUpToken });
        }}
      />

      <FormDialog
        open={planDialog !== null}
        title={planDialog?.mode === 'edit' ? `Edit ${planDialog.plan.name}` : 'New subscription plan'}
        confirmLabel={planDialog?.mode === 'edit' ? 'Save plan' : 'Create plan'}
        wide
        onClose={() => setPlanDialog(null)}
        onSubmit={async (form) => savePlan(form)}
      >
        {planDialog?.mode !== 'edit' ? (
          <label className="pp-field">
            <span>Plan key</span>
            <input name="key" required placeholder="starter-plus" pattern="[a-z0-9_-]+" />
          </label>
        ) : null}
        <label className="pp-field">
          <span>Name</span>
          <input name="name" required defaultValue={planDialog?.mode === 'edit' ? planDialog.plan.name : ''} />
        </label>
        <label className="pp-field">
          <span>Description</span>
          <textarea name="description" rows={2} defaultValue={planDialog?.mode === 'edit' ? planDialog.plan.description ?? '' : ''} />
        </label>
        <div className="ops-form-grid">
          <label className="pp-field">
            <span>Price (minor units)</span>
            <input name="priceMinor" required inputMode="numeric" defaultValue={planDialog?.mode === 'edit' ? planDialog.plan.priceMinor : '150000'} />
          </label>
          <label className="pp-field">
            <span>Currency</span>
            <input name="currency" defaultValue={planDialog?.mode === 'edit' ? planDialog.plan.currency : 'NGN'} maxLength={3} />
          </label>
          <label className="pp-field">
            <span>Interval</span>
            <select name="interval" defaultValue={planDialog?.mode === 'edit' ? planDialog.plan.interval : 'monthly'}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          <label className="pp-field">
            <span>Trial days</span>
            <input name="trialDays" type="number" min={0} max={365} defaultValue={planDialog?.mode === 'edit' ? planDialog.plan.trialDays : 7} />
          </label>
          <label className="pp-field">
            <span>Sort order</span>
            <input name="sortOrder" type="number" min={0} defaultValue={planDialog?.mode === 'edit' ? planDialog.plan.sortOrder : 0} />
          </label>
        </div>
        <label className="pp-field">
          <span>Features (one per line: key|label|yes or no)</span>
          <textarea
            name="features"
            rows={5}
            defaultValue={featureText(planDialog?.mode === 'edit' ? planDialog.plan.features : [{ key: 'studio_basic', label: 'Studio basic tools', included: true }])}
          />
        </label>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} placeholder="Why this plan changes" />
        </label>
      </FormDialog>

      <FormDialog
        open={couponDialog}
        title="New coupon"
        confirmLabel="Create coupon"
        onClose={() => setCouponDialog(false)}
        onSubmit={async (form) => saveCoupon(form)}
      >
        <label className="pp-field">
          <span>Code</span>
          <input name="code" required placeholder="WELCOME15" />
        </label>
        <div className="ops-form-grid">
          <label className="pp-field">
            <span>Discount type</span>
            <select name="discountType" defaultValue="percent">
              <option value="percent">Percent</option>
              <option value="fixed">Fixed amount</option>
            </select>
          </label>
          <label className="pp-field">
            <span>Percent off (1–100)</span>
            <input name="percentOff" type="number" min={1} max={100} defaultValue={10} />
          </label>
          <label className="pp-field">
            <span>Fixed amount (minor units)</span>
            <input name="amountMinor" inputMode="numeric" placeholder="500000" />
          </label>
          <label className="pp-field">
            <span>Max redemptions</span>
            <input name="maxRedemptions" type="number" min={1} placeholder="100" />
          </label>
          <label className="pp-field">
            <span>Expiry date</span>
            <input name="expiresAt" type="date" />
          </label>
        </div>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} placeholder="Why this coupon is created" />
        </label>
      </FormDialog>

      <FormDialog
        open={extendDialog !== null}
        title={extendDialog ? `Extend ${extendDialog.userName}'s subscription` : 'Extend subscription'}
        confirmLabel="Extend subscription"
        onClose={() => setExtendDialog(null)}
        onSubmit={async (form) => {
          if (!extendDialog) return;
          await actionMutation.mutateAsync({
            url: `/operations/subscriptions/subscribers/${extendDialog.id}/action`,
            body: { action: 'extend', days: Number(form.get('days') ?? 0), reason: String(form.get('reason') ?? '').trim() },
          });
        }}
      >
        <label className="pp-field">
          <span>Extra days</span>
          <input name="days" type="number" min={1} max={365} required defaultValue={30} />
        </label>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} placeholder="Why the subscription is extended" />
        </label>
      </FormDialog>
    </div>
  );
}
