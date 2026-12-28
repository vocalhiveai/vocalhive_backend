'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentStatusBadge, money, when } from './ContentUi';
import {
  totalOf,
  useMixhiveAction,
  useMixhiveList,
  type ActionState,
  type OrderItem,
  type PayoutData,
  type ProductItem,
  type SellerItem,
} from './MixhiveUi';

const TABS = [
  { key: 'products', label: 'Products' },
  { key: 'orders', label: 'Orders' },
  { key: 'sellers', label: 'Sellers' },
  { key: 'payouts', label: 'Payouts' },
  { key: 'disputes', label: 'Disputes' },
] as const;

const PRODUCT_STATUSES = ['pending', 'active', 'paused', 'rejected'];
const ORDER_STATUSES = ['pending', 'confirmed', 'tracking', 'delivered', 'disputed', 'refunded', 'cancelled'];
const SELLER_STATUSES = ['pending', 'approved', 'suspended'];
const REFUNDABLE = ['confirmed', 'tracking', 'delivered', 'disputed'];

export default function MixhiveMarketplace() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('content.mixhive.manage');
  const actionMutation = useMixhiveAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);

  const productsQuery = useMixhiveList<ProductItem>('/mixhive/marketplace/products', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined, category: categoryFilter || undefined },
    enabled: activeTab === 'products',
  });
  const ordersQuery = useMixhiveList<OrderItem>('/mixhive/marketplace/orders', {
    page,
    pageSize,
    search,
    filters: {
      status: activeTab === 'orders' ? statusFilter || undefined : undefined,
      view: activeTab === 'disputes' ? 'disputes' : 'all',
    },
    enabled: activeTab === 'orders' || activeTab === 'disputes',
  });
  const sellersQuery = useMixhiveList<SellerItem>('/mixhive/marketplace/sellers', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'sellers',
  });
  const payoutsQuery = useQuery({
    queryKey: ['content', 'mixhive', 'marketplace', 'payouts'],
    queryFn: () => apiRequest<PayoutData>('/mixhive/marketplace/payouts'),
    enabled: activeTab === 'payouts',
  });

  const productColumns: DataTableColumn<ProductItem>[] = [
    {
      key: 'name',
      header: 'Product',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small>{row.category} · {row.sellerName}</small>
        </span>
      ),
    },
    { key: 'priceMinor', header: 'Price', align: 'right', render: (row) => money(row.priceMinor, row.currency) },
    { key: 'stock', header: 'Stock', align: 'right' },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: ProductItem) => (
              <span className="ct-row-actions">
                {row.status !== 'active' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/marketplace/products/${row.id}`,
                        title: `Approve ${row.name}`,
                        description: 'The product becomes active in the marketplace.',
                        confirmLabel: 'Set active',
                        method: 'PATCH',
                        body: { status: 'active' },
                      })
                    }
                  >
                    Approve
                  </button>
                ) : null}
                {row.status === 'active' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/marketplace/products/${row.id}`,
                        title: `Pause ${row.name}`,
                        description: 'Paused products are hidden from shoppers.',
                        confirmLabel: 'Pause product',
                        method: 'PATCH',
                        body: { status: 'paused' },
                      })
                    }
                  >
                    Pause
                  </button>
                ) : null}
                {!['rejected', 'paused'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/marketplace/products/${row.id}`,
                        title: `Reject ${row.name}`,
                        description: 'Rejected products cannot be sold until resubmitted.',
                        confirmLabel: 'Reject product',
                        method: 'PATCH',
                        tone: 'danger',
                        body: { status: 'rejected' },
                      })
                    }
                  >
                    Reject
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const orderColumns: DataTableColumn<OrderItem>[] = [
    {
      key: 'reference',
      header: 'Order',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.reference}</strong>
          <small>{row.items.map((item) => `${item.productName} ×${item.quantity}`).join(', ') || 'No items'}</small>
        </span>
      ),
    },
    { key: 'customerName', header: 'Customer' },
    { key: 'totalMinor', header: 'Total', align: 'right', render: (row) => money(row.totalMinor, row.currency) },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <span className="ct-row-actions">
          {canManage && row.status === 'pending' ? (
            <button
              type="button"
              className="console-btn console-btn-primary"
              onClick={() =>
                setAction({
                  url: `/mixhive/marketplace/orders/${row.id}/status`,
                  title: `Confirm ${row.reference}`,
                  description: 'The order moves to confirmed.',
                  confirmLabel: 'Confirm order',
                  method: 'PATCH',
                  body: { status: 'confirmed' },
                })
              }
            >
              Confirm
            </button>
          ) : null}
          {canManage && row.status === 'confirmed' ? (
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() =>
                setAction({
                  url: `/mixhive/marketplace/orders/${row.id}/status`,
                  title: `Track ${row.reference}`,
                  description: 'The order moves to tracking.',
                  confirmLabel: 'Mark tracking',
                  method: 'PATCH',
                  body: { status: 'tracking' },
                })
              }
            >
              Tracking
            </button>
          ) : null}
          {canManage && ['confirmed', 'tracking'].includes(row.status) ? (
            <>
              <button
                type="button"
                className="console-btn console-btn-primary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/marketplace/orders/${row.id}/status`,
                    title: `Deliver ${row.reference}`,
                    description: 'The order moves to delivered and seller payout becomes eligible.',
                    confirmLabel: 'Mark delivered',
                    method: 'PATCH',
                    body: { status: 'delivered' },
                  })
                }
              >
                Delivered
              </button>
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/marketplace/orders/${row.id}/status`,
                    title: `Cancel ${row.reference}`,
                    description: 'The order is cancelled before delivery.',
                    confirmLabel: 'Cancel order',
                    method: 'PATCH',
                    tone: 'danger',
                    body: { status: 'cancelled' },
                  })
                }
              >
                Cancel
              </button>
            </>
          ) : null}
          {canManage && REFUNDABLE.includes(row.status) ? (
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() =>
                setAction({
                  url: `/mixhive/marketplace/orders/${row.id}/refund`,
                  title: `Refund ${row.reference}`,
                  description: `Refund ${money(row.totalMinor, row.currency)} through finance and return stock.`,
                  confirmLabel: 'Refund order',
                  stepUp: true,
                  tone: 'danger',
                  body: {},
                })
              }
            >
              Refund
            </button>
          ) : null}
          {canManage && row.status === 'disputed' ? (
            <>
              <button
                type="button"
                className="console-btn console-btn-primary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/marketplace/orders/${row.id}/resolve-dispute`,
                    title: `Resolve dispute in favour of delivery`,
                    description: 'The order is marked delivered and the dispute closes.',
                    confirmLabel: 'Resolve as delivered',
                    stepUp: true,
                    body: { outcome: 'completed' },
                  })
                }
              >
                Resolve delivered
              </button>
              <button
                type="button"
                className="console-btn console-btn-secondary"
                onClick={() =>
                  setAction({
                    url: `/mixhive/marketplace/orders/${row.id}/resolve-dispute`,
                    title: `Resolve dispute with refund`,
                    description: 'The customer receives a full refund through finance.',
                    confirmLabel: 'Resolve with refund',
                    stepUp: true,
                    tone: 'danger',
                    body: { outcome: 'refunded' },
                  })
                }
              >
                Resolve refund
              </button>
            </>
          ) : null}
        </span>
      ),
    },
  ];

  const sellerColumns: DataTableColumn<SellerItem>[] = [
    {
      key: 'businessName',
      header: 'Seller',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.businessName}</strong>
          <small>{row.ownerName} · {row.ownerEmail ?? '—'}</small>
        </span>
      ),
    },
    { key: 'productCount', header: 'Products', align: 'right' },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Joined', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: SellerItem) => (
              <span className="ct-row-actions">
                {row.status !== 'approved' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/marketplace/sellers/${row.id}`,
                        title: `Approve ${row.businessName}`,
                        description: 'The seller can list products and receive payouts.',
                        confirmLabel: 'Approve seller',
                        method: 'PATCH',
                        body: { status: 'approved' },
                      })
                    }
                  >
                    Approve
                  </button>
                ) : null}
                {row.status !== 'suspended' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/marketplace/sellers/${row.id}`,
                        title: `Suspend ${row.businessName}`,
                        description: 'Suspended sellers cannot receive payouts or list new products.',
                        confirmLabel: 'Suspend seller',
                        method: 'PATCH',
                        tone: 'danger',
                        body: { status: 'suspended' },
                      })
                    }
                  >
                    Suspend
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const payouts = payoutsQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#4f46e5' } as CSSProperties}>
      <PageHead
        eyebrow="Mixhive"
        title="Marketplace"
        subtitle="Product approvals, orders, refunds, sellers, payouts and disputes."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void (activeTab === 'payouts' ? payoutsQuery.refetch() : activeTab === 'products' ? productsQuery.refetch() : activeTab === 'sellers' ? sellersQuery.refetch() : ordersQuery.refetch())}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      <PeopleTabs basePath="/content/mixhive/marketplace" tabs={TABS} />

      {['products', 'orders', 'sellers'].includes(activeTab) ? (
        <FilterBar
          onSubmit={() => {
            setSearch(searchDraft);
            setPage(1);
          }}
          onReset={() => {
            setSearchDraft('');
            setSearch('');
            setStatusFilter('');
            setCategoryFilter('');
            setPage(1);
          }}
        >
          <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Product, order, seller or customer" /></label>
          {activeTab !== 'disputes' ? (
            <label className="ct-field">
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option>
                {(activeTab === 'products' ? PRODUCT_STATUSES : activeTab === 'orders' ? ORDER_STATUSES : SELLER_STATUSES).map((status) => (
                  <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </label>
          ) : null}
          {activeTab === 'products' ? (
            <label className="ct-field"><span>Category</span><input value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} placeholder="microphones" /></label>
          ) : null}
        </FilterBar>
      ) : null}

      {activeTab === 'products' ? (
        <>
          <DataTable
            columns={productColumns}
            rows={productsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={productsQuery.isLoading || productsQuery.isFetching}
            error={productsQuery.isError ? describeApiError(productsQuery.error) : null}
            onRetry={() => void productsQuery.refetch()}
            emptyTitle="No products"
            caption="Marketplace products"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(productsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="products" />
        </>
      ) : null}

      {activeTab === 'orders' || activeTab === 'disputes' ? (
        <>
          {activeTab === 'disputes' ? (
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
              <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Order reference or customer" /></label>
            </FilterBar>
          ) : null}
          <DataTable
            columns={orderColumns}
            rows={ordersQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={ordersQuery.isLoading || ordersQuery.isFetching}
            error={ordersQuery.isError ? describeApiError(ordersQuery.error) : null}
            onRetry={() => void ordersQuery.refetch()}
            emptyTitle={activeTab === 'disputes' ? 'No disputed orders' : 'No orders'}
            caption="Marketplace orders"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(ordersQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="orders" />
        </>
      ) : null}

      {activeTab === 'sellers' ? (
        <>
          <DataTable
            columns={sellerColumns}
            rows={sellersQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={sellersQuery.isLoading || sellersQuery.isFetching}
            error={sellersQuery.isError ? describeApiError(sellersQuery.error) : null}
            onRetry={() => void sellersQuery.refetch()}
            emptyTitle="No sellers"
            caption="Marketplace sellers"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(sellersQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="sellers" />
        </>
      ) : null}

      {activeTab === 'payouts' ? (
        payoutsQuery.isLoading ? (
          <OverviewLoading label="Loading seller payouts…" />
        ) : payoutsQuery.isError ? (
          <OverviewError message={describeApiError(payoutsQuery.error)} onRetry={() => void payoutsQuery.refetch()} />
        ) : payouts ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <div className="ov-kpi-grid">
              <PeopleKpi label="Pending payouts" value={formatNumber(payouts.summary.pendingCount)} color="#f59e0b" />
              <PeopleKpi label="Pending net" value={money(payouts.summary.pendingNetMinor)} color="#4f46e5" />
              <PeopleKpi label="Paid payouts" value={formatNumber(payouts.summary.paidCount)} color="#0b815a" />
              <PeopleKpi label="Paid net" value={money(payouts.summary.paidNetMinor)} color="#0b815a" />
            </div>
            <ContentCard title="Pending seller payouts" subtitle="Delivered orders not yet paid out, after commission">
              <DataTable
                columns={[
                  { key: 'sellerName', header: 'Seller', render: (row) => <span className="ov-table-main"><strong>{row.sellerName}</strong><small>{row.ownerName}</small></span> },
                  { key: 'orderCount', header: 'Orders', align: 'right' },
                  { key: 'grossMinor', header: 'Gross', align: 'right', render: (row) => money(row.grossMinor, row.currency) },
                  { key: 'commission', header: 'Commission', align: 'right', render: (row) => `${money(row.commissionMinor, row.currency)} (${row.commissionPercent}%)` },
                  { key: 'netMinor', header: 'Net', align: 'right', render: (row) => money(row.netMinor, row.currency) },
                  ...(canManage
                    ? [
                        {
                          key: 'actions',
                          header: 'Actions',
                          render: (row: PayoutData['items'][number]) => (
                            <button
                              type="button"
                              className="console-btn console-btn-primary"
                              onClick={() =>
                                setAction({
                                  url: `/mixhive/marketplace/sellers/${row.sellerId}/payout`,
                                  title: `Release payout to ${row.sellerName}`,
                                  description: `Release net ${money(row.netMinor, row.currency)} for ${row.orderCount} order(s).`,
                                  confirmLabel: 'Release payout',
                                  stepUp: true,
                                  body: {},
                                })
                              }
                            >
                              Release payout
                            </button>
                          ),
                        },
                      ]
                    : []),
                ]}
                rows={payouts.items}
                rowKey={(row) => row.sellerId}
                density="compact"
                emptyTitle="No pending payouts"
                caption="Pending seller payouts"
              />
            </ContentCard>
            <ContentCard title="Payout history" subtitle="Recorded seller payout releases">
              <DataTable
                columns={[
                  { key: 'sellerName', header: 'Seller' },
                  { key: 'orderCount', header: 'Orders', align: 'right' },
                  { key: 'grossMinor', header: 'Gross', align: 'right', render: (row) => money(row.grossMinor, row.currency) },
                  { key: 'commissionMinor', header: 'Commission', align: 'right', render: (row) => money(row.commissionMinor, row.currency) },
                  { key: 'netMinor', header: 'Net', align: 'right', render: (row) => money(row.netMinor, row.currency) },
                  { key: 'reason', header: 'Reason' },
                  { key: 'completedAt', header: 'Released', render: (row) => when(row.completedAt) },
                ]}
                rows={payouts.history}
                rowKey={(row) => row.id}
                density="compact"
                emptyTitle="No payout history"
                caption="Seller payout history"
              />
            </ContentCard>
          </div>
        ) : null
      ) : null}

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
        }}
      />
    </div>
  );
}
