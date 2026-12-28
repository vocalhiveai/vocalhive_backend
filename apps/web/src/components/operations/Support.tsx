'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Plus, RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, when } from '@/components/content/ContentUi';
import { OpsTabs, OperationsStatusBadge, totalOf, useOperationsAction, useOperationsList } from './OperationsUi';

const TABS = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'canned-replies', label: 'Canned Replies' },
  { key: 'help-centre', label: 'Help Centre' },
] as const;

interface Overview {
  kpis: {
    openTickets: number;
    pendingTickets: number;
    resolvedTickets: number;
    totalTickets: number;
    urgentOpen: number;
    firstResponseMinutes: number;
    resolutionMinutes: number;
    csatPercent: number | null;
  };
}

interface Ticket {
  id: string;
  reference: string;
  userName: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  assigneeName: string | null;
  ageHours: number;
  createdAt: string;
}

interface CannedReply {
  id: string;
  title: string;
  body: string;
  category: string | null;
  isActive: boolean;
}

interface HelpArticle {
  id: string;
  slug: string;
  title: string;
  category: string;
  excerpt: string | null;
  body: string;
  isFaq: boolean;
  status: string;
  sortOrder: number;
}

interface ActionState {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  body: Record<string, unknown>;
  tone?: 'primary' | 'danger';
}

function duration(minutes: number | undefined): string {
  if (!minutes || minutes <= 0) return '—';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return rest > 0 ? `${hours}h ${rest}m` : `${hours}h`;
}

export default function Support() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('operations.support.manage');
  const actionMutation = useOperationsAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [replyDialog, setReplyDialog] = useState<{ mode: 'create' } | { mode: 'edit'; reply: CannedReply } | null>(null);
  const [articleDialog, setArticleDialog] = useState<{ mode: 'create' } | { mode: 'edit'; article: HelpArticle } | null>(null);

  const overview = useQuery({
    queryKey: ['operations', 'support', 'overview'],
    queryFn: () => apiRequest<Overview>('/operations/support/overview'),
  });
  const recentTickets = useOperationsList<Ticket>('/operations/support/tickets', { page: 1, pageSize: 5, enabled: activeTab === 'dashboard' });
  const repliesQuery = useOperationsList<CannedReply>('/operations/support/canned-replies', {
    page,
    pageSize,
    search,
    enabled: activeTab === 'canned-replies',
  });
  const articlesQuery = useOperationsList<HelpArticle>('/operations/support/help-articles', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter },
    enabled: activeTab === 'help-centre',
  });

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setStatusFilter('');
  }, [activeTab]);

  async function saveReply(form: FormData) {
    const payload = {
      title: String(form.get('title') ?? '').trim(),
      body: String(form.get('body') ?? '').trim(),
      category: String(form.get('category') ?? '').trim() || undefined,
      reason: String(form.get('reason') ?? '').trim(),
    };
    if (replyDialog && replyDialog.mode === 'edit') {
      await actionMutation.mutateAsync({ url: `/operations/support/canned-replies/${replyDialog.reply.id}`, method: 'PATCH', body: payload });
      return;
    }
    await actionMutation.mutateAsync({ url: '/operations/support/canned-replies', method: 'POST', body: payload });
  }

  async function saveArticle(form: FormData) {
    const payload = {
      title: String(form.get('title') ?? '').trim(),
      category: String(form.get('category') ?? '').trim(),
      excerpt: String(form.get('excerpt') ?? '').trim() || undefined,
      body: String(form.get('body') ?? '').trim(),
      isFaq: form.get('isFaq') === 'on',
      status: String(form.get('status') ?? 'published'),
      sortOrder: Number(form.get('sortOrder') ?? 0),
      reason: String(form.get('reason') ?? '').trim(),
    };
    if (articleDialog && articleDialog.mode === 'edit') {
      await actionMutation.mutateAsync({ url: `/operations/support/help-articles/${articleDialog.article.id}`, method: 'PATCH', body: payload });
      return;
    }
    await actionMutation.mutateAsync({
      url: '/operations/support/help-articles',
      method: 'POST',
      body: { ...payload, slug: String(form.get('slug') ?? '').trim().toLowerCase() },
    });
  }

  const replyColumns: DataTableColumn<CannedReply>[] = [
    { key: 'title', header: 'Title' },
    { key: 'category', header: 'Category', render: (row) => row.category ?? '—' },
    { key: 'body', header: 'Body', render: (row) => <span className="ov-table-main"><small>{row.body.slice(0, 120)}{row.body.length > 120 ? '…' : ''}</small></span> },
    { key: 'isActive', header: 'Status', render: (row) => <OperationsStatusBadge status={row.isActive ? 'active' : 'disabled'} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: CannedReply) => (
              <span className="ct-row-actions">
                <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit canned reply ${row.title}`} onClick={() => setReplyDialog({ mode: 'edit', reply: row })}>
                  Edit
                </button>
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  aria-label={`${row.isActive ? 'Disable' : 'Enable'} canned reply ${row.title}`}
                  onClick={() =>
                    setAction({
                      url: `/operations/support/canned-replies/${row.id}`,
                      title: `${row.isActive ? 'Disable' : 'Enable'} ${row.title}`,
                      description: 'Inactive replies are hidden from agents.',
                      confirmLabel: row.isActive ? 'Disable reply' : 'Enable reply',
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

  const articleColumns: DataTableColumn<HelpArticle>[] = [
    {
      key: 'title',
      header: 'Article',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.slug}</small>
        </span>
      ),
    },
    { key: 'category', header: 'Category' },
    { key: 'isFaq', header: 'Type', render: (row) => <span className="ops-chip">{row.isFaq ? 'FAQ' : 'Article'}</span> },
    { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
    { key: 'sortOrder', header: 'Order', align: 'right' },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: HelpArticle) => (
              <button type="button" className="console-btn console-btn-secondary" aria-label={`Edit article ${row.title}`} onClick={() => setArticleDialog({ mode: 'edit', article: row })}>
                Edit
              </button>
            ),
          },
        ]
      : []),
  ];

  const tabs = TABS.map((tab) => ({ ...tab, href: `/operations/support?tab=${tab.key}` }));

  return (
    <div className="console-page">
      <PageHead
        eyebrow="Operations · Customer Support"
        title="Customer Support"
        subtitle="Ticket health, canned replies and help centre content for the mobile app and Mixhive."
        actions={
          <>
            {canManage && activeTab === 'canned-replies' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setReplyDialog({ mode: 'create' })}>
                <Plus size={14} aria-hidden="true" /> New canned reply
              </button>
            ) : null}
            {canManage && activeTab === 'help-centre' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setArticleDialog({ mode: 'create' })}>
                <Plus size={14} aria-hidden="true" /> New article
              </button>
            ) : null}
            <Link href="/operations/support/tickets" className="console-btn console-btn-secondary">
              Open tickets
            </Link>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void overview.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />

      {overview.isLoading ? <OverviewLoading label="Loading support overview…" /> : null}
      {overview.isError ? <OverviewError message={describeApiError(overview.error)} onRetry={() => void overview.refetch()} /> : null}
      {overview.data ? (
        <div className="ops-kpi-grid">
          <PeopleKpi label="Open tickets" value={formatNumber(overview.data.kpis.openTickets)} hint={`${overview.data.kpis.pendingTickets} pending · ${overview.data.kpis.urgentOpen} urgent`} color="#0891b2" />
          <PeopleKpi label="First response" value={duration(overview.data.kpis.firstResponseMinutes)} hint="Average" color="#4f46e5" />
          <PeopleKpi label="Resolution time" value={duration(overview.data.kpis.resolutionMinutes)} hint="Average" color="#0b815a" />
          <PeopleKpi label="CSAT" value={overview.data.kpis.csatPercent === null ? 'Not tracked' : `${overview.data.kpis.csatPercent}%`} hint={`${overview.data.kpis.resolvedTickets} resolved`} color="#ff7a00" />
        </div>
      ) : null}

      <OpsTabs tabs={tabs} active={activeTab} />

      {activeTab === 'dashboard' ? (
        <ContentCard
          title="Recent tickets"
          subtitle="Newest support conversations across all queues."
          actions={<Link href="/operations/support/tickets" className="console-btn console-btn-secondary">View all tickets</Link>}
        >
          <DataTable
            columns={[
              { key: 'reference', header: 'Ticket', render: (row: Ticket) => <Link href={`/operations/support/tickets/${row.id}`} className="ct-mono">{row.reference}</Link> },
              { key: 'subject', header: 'Subject' },
              { key: 'userName', header: 'User' },
              { key: 'priority', header: 'Priority', render: (row: Ticket) => <OperationsStatusBadge status={row.priority} /> },
              { key: 'status', header: 'Status', render: (row: Ticket) => <OperationsStatusBadge status={row.status} /> },
              { key: 'assigneeName', header: 'Assignee', render: (row: Ticket) => row.assigneeName ?? 'Unassigned' },
              { key: 'createdAt', header: 'Created', render: (row: Ticket) => when(row.createdAt) },
            ]}
            rows={recentTickets.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={recentTickets.isLoading}
            error={recentTickets.isError ? describeApiError(recentTickets.error) : null}
            onRetry={() => void recentTickets.refetch()}
            emptyTitle="No tickets yet"
            emptyDescription="User support tickets appear here."
          />
        </ContentCard>
      ) : null}

      {activeTab === 'canned-replies' ? (
        <ContentCard title="Canned replies" subtitle="Short answers agents can insert into ticket replies.">
          <FilterBar
            onSubmit={() => {
              setPage(1);
              setSearch(searchDraft.trim());
            }}
            onReset={() => {
              setSearchDraft('');
              setSearch('');
              setPage(1);
            }}
          >
            <input className="console-input" placeholder="Search canned replies…" aria-label="Search canned replies" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
          </FilterBar>
          <DataTable
            columns={replyColumns}
            rows={repliesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={repliesQuery.isLoading}
            error={repliesQuery.isError ? describeApiError(repliesQuery.error) : null}
            onRetry={() => void repliesQuery.refetch()}
            emptyTitle="No canned replies"
            emptyDescription="Create a reply to help agents answer faster."
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(repliesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="replies" />
        </ContentCard>
      ) : null}

      {activeTab === 'help-centre' ? (
        <ContentCard title="Help centre" subtitle="Published articles and FAQs shown in account settings and Mixhive help.">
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
              <select className="console-select" aria-label="Article status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
                <option value="">All statuses</option>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            }
          >
            <input className="console-input" placeholder="Search articles…" aria-label="Search articles" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
          </FilterBar>
          <DataTable
            columns={articleColumns}
            rows={articlesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={articlesQuery.isLoading}
            error={articlesQuery.isError ? describeApiError(articlesQuery.error) : null}
            onRetry={() => void articlesQuery.refetch()}
            emptyTitle="No help articles"
            emptyDescription="Create an article or FAQ to help users resolve issues."
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(articlesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="articles" />
        </ContentCard>
      ) : null}

      <ActionDialog
        open={action !== null}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.tone ?? 'primary'}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason }) => {
          if (!action) return;
          await actionMutation.mutateAsync({ url: action.url, method: 'PATCH', body: { ...action.body, reason } });
        }}
      />

      <FormDialog
        open={replyDialog !== null}
        title={replyDialog?.mode === 'edit' ? `Edit ${replyDialog.reply.title}` : 'New canned reply'}
        confirmLabel={replyDialog?.mode === 'edit' ? 'Save reply' : 'Create reply'}
        onClose={() => setReplyDialog(null)}
        onSubmit={async (form) => saveReply(form)}
      >
        <label className="pp-field">
          <span>Title</span>
          <input name="title" required defaultValue={replyDialog?.mode === 'edit' ? replyDialog.reply.title : ''} />
        </label>
        <label className="pp-field">
          <span>Category</span>
          <input name="category" defaultValue={replyDialog?.mode === 'edit' ? replyDialog.reply.category ?? '' : ''} placeholder="wallet" />
        </label>
        <label className="pp-field">
          <span>Body</span>
          <textarea name="body" required rows={4} defaultValue={replyDialog?.mode === 'edit' ? replyDialog.reply.body : ''} />
        </label>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} placeholder="Why this reply changes" />
        </label>
      </FormDialog>

      <FormDialog
        open={articleDialog !== null}
        title={articleDialog?.mode === 'edit' ? `Edit ${articleDialog.article.title}` : 'New help article'}
        confirmLabel={articleDialog?.mode === 'edit' ? 'Save article' : 'Create article'}
        wide
        onClose={() => setArticleDialog(null)}
        onSubmit={async (form) => saveArticle(form)}
      >
        {articleDialog?.mode !== 'edit' ? (
          <label className="pp-field">
            <span>Slug</span>
            <input name="slug" required placeholder="wallet-refunds" pattern="[a-z0-9-]+" />
          </label>
        ) : null}
        <label className="pp-field">
          <span>Title</span>
          <input name="title" required defaultValue={articleDialog?.mode === 'edit' ? articleDialog.article.title : ''} />
        </label>
        <div className="ops-form-grid">
          <label className="pp-field">
            <span>Category</span>
            <input name="category" required defaultValue={articleDialog?.mode === 'edit' ? articleDialog.article.category : ''} placeholder="Wallets" />
          </label>
          <label className="pp-field">
            <span>Status</span>
            <select name="status" defaultValue={articleDialog?.mode === 'edit' ? articleDialog.article.status : 'published'}>
              <option value="published">Published</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label className="pp-field">
            <span>Sort order</span>
            <input name="sortOrder" type="number" min={0} defaultValue={articleDialog?.mode === 'edit' ? articleDialog.article.sortOrder : 0} />
          </label>
        </div>
        <label className="pp-field">
          <span>Excerpt</span>
          <input name="excerpt" defaultValue={articleDialog?.mode === 'edit' ? articleDialog.article.excerpt ?? '' : ''} />
        </label>
        <label className="pp-field">
          <span>Body</span>
          <textarea name="body" required rows={6} defaultValue={articleDialog?.mode === 'edit' ? articleDialog.article.body : ''} />
        </label>
        <label className="ct-checkbox-row">
          <input type="checkbox" name="isFaq" defaultChecked={articleDialog?.mode === 'edit' ? articleDialog.article.isFaq : false} />
          <span>Show in FAQ lists</span>
        </label>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} placeholder="Why this article changes" />
        </label>
      </FormDialog>
    </div>
  );
}
