'use client';

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Coins, Tags } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentStatusBadge, coins, when } from './ContentUi';
import {
  totalOf,
  useEngagementAction,
  useEngagementList,
  type ActionState,
  type GiftCategoryItem,
  type GiftItem,
  type GiftsOverview,
} from './EngagementUi';

const GIFT_STATUSES = ['active', 'disabled', 'archived'];

export default function EngagementGiftCategories() {
  const { can } = usePermissions();
  const canManage = can('engagement.gifts.manage');
  const actionMutation = useEngagementAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [categoryEdit, setCategoryEdit] = useState<GiftCategoryItem | null>(null);
  const [giftEdit, setGiftEdit] = useState<GiftItem | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['engagement', 'gifts', 'overview'],
    queryFn: () => apiRequest<GiftsOverview>('/engagement/gifts/overview'),
  });
  const categoriesQuery = useQuery({
    queryKey: ['engagement', 'gifts', 'categories'],
    queryFn: () => apiRequest<{ items: GiftCategoryItem[] }>('/engagement/gifts/categories'),
  });
  const giftsQuery = useEngagementList<GiftItem>('/engagement/gifts', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
  });

  const categoryColumns: DataTableColumn<GiftCategoryItem>[] = [
    {
      key: 'name',
      header: 'Category',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.name}</strong>
          <small>/{row.slug}</small>
        </span>
      ),
    },
    { key: 'sortOrder', header: 'Order', align: 'right' },
    { key: 'giftCount', header: 'Gifts', align: 'right', render: (row) => `${row.activeGiftCount} active / ${row.giftCount}` },
    { key: 'averageCoinCost', header: 'Average price', align: 'right', render: (row) => coins(row.averageCoinCost) },
    { key: 'range', header: 'Price range', render: (row) => `${coins(row.minCoinCost)} – ${coins(row.maxCoinCost)}` },
    { key: 'totalSent', header: 'Total sent', align: 'right', render: (row) => formatNumber(Number(row.totalSent)) },
    { key: 'isActive', header: 'Status', render: (row) => <ContentStatusBadge status={row.isActive ? 'active' : 'disabled'} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: GiftCategoryItem) => (
              <span className="ct-row-actions">
                <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit ${row.name}`} onClick={() => setCategoryEdit(row)}>Edit</button>
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/engagement/gifts/categories/${row.id}`,
                      method: 'PATCH',
                      title: `${row.isActive ? 'Disable' : 'Enable'} ${row.name}`,
                      description: row.isActive ? 'The category hides from the mobile gift picker.' : 'The category shows in the mobile gift picker.',
                      confirmLabel: row.isActive ? 'Disable category' : 'Enable category',
                      body: { isActive: !row.isActive },
                    })
                  }
                >
                  {row.isActive ? 'Disable' : 'Enable'}
                </button>
              </span>
            ),
          },
        ]
      : []),
  ];

  const giftColumns: DataTableColumn<GiftItem>[] = [
    {
      key: 'name',
      header: 'Gift pricing',
      render: (row) => (
        <span className="pp-person-cell">
          {row.imageUrl ? (
            <img src={row.imageUrl} alt={`${row.name} preview`} width={34} height={34} style={{ borderRadius: 8, objectFit: 'cover' }} />
          ) : null}
          <span className="ov-table-main"><strong>{row.name}</strong><small>{row.categoryName}</small></span>
        </span>
      ),
    },
    { key: 'coinCost', header: 'Price', align: 'right', render: (row) => coins(row.coinCost) },
    { key: 'sentCount', header: 'Sent', align: 'right', render: (row) => formatNumber(Number(row.sentCount)) },
    { key: 'isFeatured', header: 'Featured', render: (row) => (row.isFeatured ? 'Yes' : 'No') },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'updatedAt', header: 'Updated', render: (row) => when(row.updatedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: GiftItem) => (
              <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit price for ${row.name}`} onClick={() => setGiftEdit(row)}>Edit price</button>
            ),
          },
        ]
      : []),
  ];

  const overview = overviewQuery.data;
  const categories = categoriesQuery.data?.items ?? [];

  return (
    <div className="console-page" style={{ '--module-accent': '#ec4899' } as CSSProperties}>
      <PageHead
        eyebrow="Engagement · Gifts"
        title="Categories & Pricing"
        subtitle="The eight mobile gift categories, order, status and gift coin prices."
        actions={
          <Link href="/engagement/gifts" className="console-btn console-btn-secondary">
            <ArrowLeft size={14} aria-hidden="true" /> Back to gifts
          </Link>
        }
      />

      {overviewQuery.isLoading ? (
        <OverviewLoading label="Loading category summary…" />
      ) : overviewQuery.isError ? (
        <OverviewError message={describeApiError(overviewQuery.error)} onRetry={() => void overviewQuery.refetch()} />
      ) : overview ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="Categories" value={formatNumber(overview.kpis.categories)} hint={`${overview.kpis.activeCategories} active`} icon={Tags} color="#ec4899" />
          <PeopleKpi label="Active gifts" value={formatNumber(overview.kpis.activeGifts)} hint={`${overview.kpis.totalGifts} total`} icon={Coins} color="#f59e0b" />
          <PeopleKpi label="Gifts sent (30 days)" value={formatNumber(overview.kpis.sent30d)} icon={Coins} color="#8b5cf6" />
          <PeopleKpi label="Gift coin volume" value={coins(overview.kpis.coinsVolume)} icon={Coins} color="#0b815a" />
        </div>
      ) : null}

      {categoriesQuery.isLoading ? (
        <OverviewLoading label="Loading categories…" />
      ) : categoriesQuery.isError ? (
        <OverviewError message={describeApiError(categoriesQuery.error)} onRetry={() => void categoriesQuery.refetch()} />
      ) : (
        <ContentCard title="Gift categories" subtitle="Reorder categories and toggle mobile visibility. Prices are set per gift below.">
          <DataTable
            columns={categoryColumns}
            rows={categories}
            rowKey={(row) => row.id}
            density="compact"
            emptyTitle="No categories"
            caption="Gift categories"
          />
        </ContentCard>
      )}

      <ContentCard title="Gift pricing" subtitle="Edit the V-Coin price, media preview and status of each gift.">
        <FilterBar
          onSubmit={() => { setSearch(searchDraft); setPage(1); }}
          onReset={() => { setSearchDraft(''); setSearch(''); setStatusFilter(''); setPage(1); }}
        >
          <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Gift or category" /></label>
          <label className="ct-field">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {GIFT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </label>
        </FilterBar>
        <DataTable
          columns={giftColumns}
          rows={giftsQuery.data?.items ?? []}
          rowKey={(row) => row.id}
          loading={giftsQuery.isLoading || giftsQuery.isFetching}
          error={giftsQuery.isError ? describeApiError(giftsQuery.error) : null}
          onRetry={() => void giftsQuery.refetch()}
          emptyTitle="No gifts"
          caption="Gift pricing"
        />
        <Pagination page={page} pageSize={pageSize} total={totalOf(giftsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="gifts" />
      </ContentCard>

      <ActionDialog
        open={Boolean(action)}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.tone}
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
        open={Boolean(categoryEdit)}
        title={categoryEdit ? `Edit ${categoryEdit.name}` : 'Edit category'}
        description="Change the category name, display order or status."
        onClose={() => setCategoryEdit(null)}
        onSubmit={async (form) => {
          if (!categoryEdit) return;
          await actionMutation.mutateAsync({
            url: `/engagement/gifts/categories/${categoryEdit.id}`,
            method: 'PATCH',
            body: {
              name: String(form.get('name') ?? ''),
              sortOrder: Number(form.get('sortOrder') ?? 0),
              isActive: form.get('isActive') === 'on',
              reason: String(form.get('reason') ?? ''),
            },
          });
          setCategoryEdit(null);
        }}
      >
        <label className="ct-field"><span>Name</span><input name="name" defaultValue={categoryEdit?.name ?? ''} required minLength={2} /></label>
        <label className="ct-field"><span>Sort order</span><input name="sortOrder" type="number" min={0} defaultValue={categoryEdit?.sortOrder ?? 0} required /></label>
        <label className="ct-field"><span>Visible</span><span><input name="isActive" type="checkbox" defaultChecked={categoryEdit?.isActive ?? true} /> Show in the mobile gift picker</span></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={Boolean(giftEdit)}
        title={giftEdit ? `Edit ${giftEdit.name}` : 'Edit gift'}
        description="Update the gift V-Coin price and local media paths."
        onClose={() => setGiftEdit(null)}
        onSubmit={async (form) => {
          if (!giftEdit) return;
          await actionMutation.mutateAsync({
            url: `/engagement/gifts/${giftEdit.id}`,
            method: 'PATCH',
            body: {
              name: String(form.get('name') ?? ''),
              coinCost: String(form.get('coinCost') ?? ''),
              imageUrl: String(form.get('imageUrl') ?? '') || undefined,
              animationUrl: String(form.get('animationUrl') ?? '') || undefined,
              isFeatured: form.get('isFeatured') === 'on',
              status: String(form.get('status') ?? 'active'),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setGiftEdit(null);
        }}
      >
        <label className="ct-field"><span>Name</span><input name="name" defaultValue={giftEdit?.name ?? ''} required minLength={2} /></label>
        <label className="ct-field"><span>Coin cost</span><input name="coinCost" type="number" min={1} defaultValue={giftEdit?.coinCost ?? 10} required /></label>
        <label className="ct-field"><span>Preview image path</span><input name="imageUrl" defaultValue={giftEdit?.imageUrl ?? ''} /></label>
        <label className="ct-field"><span>Animation path</span><input name="animationUrl" defaultValue={giftEdit?.animationUrl ?? ''} /></label>
        <label className="ct-field"><span>Status</span><select name="status" defaultValue={giftEdit?.status ?? 'active'}>{GIFT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
        <label className="ct-field"><span>Featured</span><span><input name="isFeatured" type="checkbox" defaultChecked={giftEdit?.isFeatured ?? false} /> Show as featured gift</span></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>
    </div>
  );
}
