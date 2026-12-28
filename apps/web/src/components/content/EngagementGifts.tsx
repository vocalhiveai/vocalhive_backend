'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Coins, Gift, RefreshCw, Tags } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentStatusBadge, coins, when } from './ContentUi';
import {
  totalOf,
  useEngagementAction,
  useEngagementList,
  type ActionState,
  type GiftCategoryItem,
  type GiftItem,
  type GiftTransactionItem,
  type GiftsOverview,
} from './EngagementUi';

const TABS = [
  { key: 'gift-catalogue', label: 'Gift Catalogue' },
  { key: 'gift-transactions', label: 'Gift Transactions' },
] as const;

const GIFT_STATUSES = ['active', 'disabled', 'archived'];
const TXN_STATUSES = ['completed', 'flagged', 'refunded', 'failed'];

export default function EngagementGifts() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('engagement.gifts.manage');
  const actionMutation = useEngagementAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftEdit, setGiftEdit] = useState<GiftItem | null>(null);

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setStatusFilter('');
  }, [activeTab]);

  const overviewQuery = useQuery({
    queryKey: ['engagement', 'gifts', 'overview'],
    queryFn: () => apiRequest<GiftsOverview>('/engagement/gifts/overview'),
  });
  const categoriesQuery = useQuery({
    queryKey: ['engagement', 'gifts', 'categories'],
    queryFn: () => apiRequest<{ items: GiftCategoryItem[] }>('/engagement/gifts/categories'),
    enabled: canManage,
  });
  const giftsQuery = useEngagementList<GiftItem>('/engagement/gifts', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'gift-catalogue' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'gift-catalogue',
  });
  const txnQuery = useEngagementList<GiftTransactionItem>('/engagement/gifts/transactions', {
    page,
    pageSize,
    search,
    filters: { status: activeTab === 'gift-transactions' ? statusFilter || undefined : undefined },
    enabled: activeTab === 'gift-transactions',
  });

  const giftColumns: DataTableColumn<GiftItem>[] = [
    {
      key: 'name',
      header: 'Gift',
      render: (row) => (
        <span className="pp-person-cell">
          {row.imageUrl ? (
            <img src={row.imageUrl} alt={`${row.name} preview`} width={38} height={38} style={{ borderRadius: 9, objectFit: 'cover' }} />
          ) : (
            <span className="ov-kpi-icon" aria-hidden="true"><Gift size={16} /></span>
          )}
          <span className="ov-table-main">
            <strong>{row.name}{row.isFeatured ? ' · Featured' : ''}</strong>
            <small>{row.description ?? 'No description'}</small>
          </span>
        </span>
      ),
    },
    { key: 'categoryName', header: 'Category' },
    { key: 'coinCost', header: 'Price', align: 'right', render: (row) => coins(row.coinCost) },
    { key: 'sentCount', header: 'Sent', align: 'right', render: (row) => formatNumber(Number(row.sentCount)) },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'sortOrder', header: 'Order', align: 'right' },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: GiftItem) => (
              <span className="ct-row-actions">
                <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit ${row.name}`} onClick={() => setGiftEdit(row)}>Edit</button>
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  aria-label={`Clone ${row.name}`}
                  onClick={() =>
                    setAction({
                      url: `/engagement/gifts/${row.id}/clone`,
                      title: `Clone ${row.name}`,
                      description: 'The copy starts disabled and keeps the same media and price.',
                      confirmLabel: 'Clone gift',
                      body: {},
                    })
                  }
                >
                  Clone
                </button>
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/engagement/gifts/${row.id}`,
                      method: 'PATCH',
                      title: `${row.status === 'active' ? 'Disable' : 'Enable'} ${row.name}`,
                      description: row.status === 'active' ? 'The gift leaves the mobile catalogue.' : 'The gift returns to the mobile catalogue.',
                      confirmLabel: row.status === 'active' ? 'Disable gift' : 'Enable gift',
                      body: { status: row.status === 'active' ? 'disabled' : 'active' },
                    })
                  }
                >
                  {row.status === 'active' ? 'Disable' : 'Enable'}
                </button>
              </span>
            ),
          },
        ]
      : []),
  ];

  const txnColumns: DataTableColumn<GiftTransactionItem>[] = [
    {
      key: 'giftName',
      header: 'Gift transaction',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.giftName} × {row.quantity}</strong>
          <small>{row.senderName} (@{row.senderHandle}) → {row.receiverName} (@{row.receiverHandle})</small>
        </span>
      ),
    },
    { key: 'coinsTotal', header: 'Coins', align: 'right', render: (row) => coins(row.coinsTotal) },
    { key: 'context', header: 'Context' },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'flaggedReason', header: 'Flag reason', render: (row) => row.flaggedReason ?? '—' },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: GiftTransactionItem) => (
              <span className="ct-row-actions">
                {row.status === 'completed' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/engagement/gifts/transactions/${row.id}/flag`,
                        title: `Flag ${row.giftName} transaction`,
                        description: 'Flag the transaction for finance or trust review.',
                        confirmLabel: 'Flag transaction',
                        body: {},
                      })
                    }
                  >
                    Flag
                  </button>
                ) : null}
                {['completed', 'flagged'].includes(row.status) ? (
                  <button
                    type="button"
                    className="console-btn console-btn-danger"
                    onClick={() =>
                      setAction({
                        url: `/engagement/gifts/transactions/${row.id}/refund`,
                        title: `Refund ${row.giftName} transaction`,
                        description: `${coins(row.coinsTotal)} return to @${row.senderHandle} through the V-Coin ledger.`,
                        confirmLabel: 'Refund through finance',
                        stepUp: true,
                        tone: 'danger',
                        body: {},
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

  const activeList = activeTab === 'gift-transactions' ? txnQuery : giftsQuery;
  const statusOptions = activeTab === 'gift-transactions' ? TXN_STATUSES : GIFT_STATUSES;
  const overview = overviewQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#ec4899' } as CSSProperties}>
      <PageHead
        eyebrow="Engagement · Gifts"
        title="Gifts"
        subtitle="Gift catalogue, local media previews, pricing and V-Coin gift transactions."
        actions={
          <>
            <Link href="/engagement/gifts/categories" className="console-btn console-btn-secondary">
              <Tags size={14} aria-hidden="true" /> Categories & pricing
            </Link>
            {canManage && activeTab === 'gift-catalogue' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setGiftOpen(true)}>
                New gift
              </button>
            ) : null}
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void activeList.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />
      <PeopleTabs basePath="/engagement/gifts" tabs={TABS} />

      {overviewQuery.isLoading ? (
        <OverviewLoading label="Loading gift overview…" />
      ) : overviewQuery.isError ? (
        <OverviewError message={describeApiError(overviewQuery.error)} onRetry={() => void overviewQuery.refetch()} />
      ) : overview ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="Active gifts" value={formatNumber(overview.kpis.activeGifts)} hint={`${overview.kpis.totalGifts} total`} icon={Gift} color="#ec4899" />
          <PeopleKpi label="Categories" value={formatNumber(overview.kpis.activeCategories)} hint={`${overview.kpis.categories} total`} icon={Tags} color="#8b5cf6" />
          <PeopleKpi label="Gifts sent (30 days)" value={formatNumber(overview.kpis.sent30d)} icon={Coins} color="#f59e0b" />
          <PeopleKpi label="Gift coin volume" value={coins(overview.kpis.coinsVolume)} hint={`${overview.kpis.flaggedTransactions} flagged · ${overview.kpis.refundedTransactions} refunded`} icon={Coins} color="#0b815a" />
        </div>
      ) : null}

      <FilterBar
        onSubmit={() => {
          setSearch(searchDraft);
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setStatusFilter('');
          setPage(1);
        }}
      >
        <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder={activeTab === 'gift-transactions' ? 'Gift, user or context' : 'Gift or category'} /></label>
        <label className="ct-field">
          <span>Status</span>
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {statusOptions.map((status) => <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>)}
          </select>
        </label>
      </FilterBar>

      {activeTab === 'gift-catalogue' ? (
        <>
          <DataTable
            columns={giftColumns}
            rows={giftsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={giftsQuery.isLoading || giftsQuery.isFetching}
            error={giftsQuery.isError ? describeApiError(giftsQuery.error) : null}
            onRetry={() => void giftsQuery.refetch()}
            emptyTitle="No gifts"
            caption="Gift catalogue"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(giftsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="gifts" />
        </>
      ) : (
        <>
          <DataTable
            columns={txnColumns}
            rows={txnQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={txnQuery.isLoading || txnQuery.isFetching}
            error={txnQuery.isError ? describeApiError(txnQuery.error) : null}
            onRetry={() => void txnQuery.refetch()}
            emptyTitle="No gift transactions"
            caption="Gift transactions"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(txnQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="transactions" />
        </>
      )}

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

      <FormDialog
        open={giftOpen}
        title="New gift"
        description="Add a gift to one of the eight mobile categories."
        onClose={() => setGiftOpen(false)}
        onSubmit={async (form) => {
          await actionMutation.mutateAsync({
            url: '/engagement/gifts',
            body: {
              name: String(form.get('name') ?? ''),
              categoryId: String(form.get('categoryId') ?? ''),
              description: String(form.get('description') ?? ''),
              coinCost: String(form.get('coinCost') ?? ''),
              imageUrl: String(form.get('imageUrl') ?? '') || undefined,
              animationUrl: String(form.get('animationUrl') ?? '') || undefined,
              isFeatured: form.get('isFeatured') === 'on',
              status: String(form.get('status') ?? 'active'),
              sortOrder: Number(form.get('sortOrder') ?? 0),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setGiftOpen(false);
        }}
      >
        <label className="ct-field"><span>Name</span><input name="name" required minLength={2} /></label>
        <label className="ct-field">
          <span>Category</span>
          <select name="categoryId" required defaultValue="">
            <option value="" disabled>Select category</option>
            {(categoriesQuery.data?.items ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Description</span><input name="description" /></label>
        <label className="ct-field"><span>Coin cost</span><input name="coinCost" type="number" min={1} defaultValue={10} required /></label>
        <label className="ct-field"><span>Preview image path</span><input name="imageUrl" placeholder="/assets/illustrations/gift-crown.svg" /></label>
        <label className="ct-field"><span>Animation path (optional)</span><input name="animationUrl" placeholder="/assets/illustrations/gift-crown.svg" /></label>
        <label className="ct-field"><span>Sort order</span><input name="sortOrder" type="number" min={0} defaultValue={0} /></label>
        <label className="ct-field"><span>Status</span><select name="status" defaultValue="active">{GIFT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="ct-field"><span>Featured</span><span><input name="isFeatured" type="checkbox" /> Show as featured gift</span></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={Boolean(giftEdit)}
        title={giftEdit ? `Edit ${giftEdit.name}` : 'Edit gift'}
        description="Update pricing, media paths, category or status."
        onClose={() => setGiftEdit(null)}
        onSubmit={async (form) => {
          if (!giftEdit) return;
          await actionMutation.mutateAsync({
            url: `/engagement/gifts/${giftEdit.id}`,
            method: 'PATCH',
            body: {
              name: String(form.get('name') ?? ''),
              categoryId: String(form.get('categoryId') ?? ''),
              description: String(form.get('description') ?? ''),
              coinCost: String(form.get('coinCost') ?? ''),
              imageUrl: String(form.get('imageUrl') ?? '') || undefined,
              animationUrl: String(form.get('animationUrl') ?? '') || undefined,
              isFeatured: form.get('isFeatured') === 'on',
              status: String(form.get('status') ?? 'active'),
              sortOrder: Number(form.get('sortOrder') ?? 0),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setGiftEdit(null);
        }}
      >
        <label className="ct-field"><span>Name</span><input name="name" defaultValue={giftEdit?.name ?? ''} required minLength={2} /></label>
        <label className="ct-field">
          <span>Category</span>
          <select name="categoryId" defaultValue={giftEdit?.categoryId ?? ''} required>
            {(categoriesQuery.data?.items ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Description</span><input name="description" defaultValue={giftEdit?.description ?? ''} /></label>
        <label className="ct-field"><span>Coin cost</span><input name="coinCost" type="number" min={1} defaultValue={giftEdit?.coinCost ?? 10} required /></label>
        <label className="ct-field"><span>Preview image path</span><input name="imageUrl" defaultValue={giftEdit?.imageUrl ?? ''} /></label>
        <label className="ct-field"><span>Animation path (optional)</span><input name="animationUrl" defaultValue={giftEdit?.animationUrl ?? ''} /></label>
        <label className="ct-field"><span>Sort order</span><input name="sortOrder" type="number" min={0} defaultValue={giftEdit?.sortOrder ?? 0} /></label>
        <label className="ct-field"><span>Status</span><select name="status" defaultValue={giftEdit?.status ?? 'active'}>{GIFT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="ct-field"><span>Featured</span><span><input name="isFeatured" type="checkbox" defaultChecked={giftEdit?.isFeatured ?? false} /> Show as featured gift</span></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
