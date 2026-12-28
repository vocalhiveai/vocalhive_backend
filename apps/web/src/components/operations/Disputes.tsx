'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, money, when } from '@/components/content/ContentUi';
import { OpsTabs, OperationsStatusBadge, ageLabel, totalOf, useOperationsAction, useOperationsList } from './OperationsUi';

const TABS = [
  { key: 'open', label: 'Open' },
  { key: 'under-review', label: 'Under Review' },
  { key: 'escalated', label: 'Escalated' },
  { key: 'resolved', label: 'Resolved' },
] as const;

interface Overview {
  kpis: { open: number; underReview: number; escalated: number; resolved: number; total: number; openAmountMinor: string };
}

interface Dispute {
  id: string;
  reference: string;
  userName: string;
  userEmail: string | null;
  userHandle: string;
  type: string;
  linkedType: string | null;
  linkedId: string | null;
  amountMinor: string | null;
  currency: string;
  status: string;
  reason: string;
  resolution: string | null;
  resolvedAt: string | null;
  ageHours: number;
  createdAt: string;
}

interface DisputeMessage {
  id: string;
  authorType: string;
  body: string;
  attachments: unknown[];
  createdAt: string;
}

interface DisputeDetail {
  dispute: Dispute;
  messages: DisputeMessage[];
  linked: { type: string; label: string; status: string; amountMinor?: string; currency?: string } | null;
  linkedTransactions: Array<{
    id: string;
    type: string;
    amountMinor: string;
    currency: string;
    status: string;
    reference: string | null;
    description: string | null;
    walletCode: string;
    createdAt: string | null;
  }>;
  evidence: Array<{ id: string; label: string; createdAt: string }>;
}

interface ActionState {
  url: string;
  title: string;
  description: string;
  confirmLabel: string;
  body: Record<string, unknown>;
  tone?: 'primary' | 'danger';
}

const STATUS_BY_TAB: Record<string, string | undefined> = {
  open: 'open',
  'under-review': 'under_review',
  escalated: 'escalated',
  resolved: 'resolved',
};

export default function Disputes() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('operations.disputes.manage');
  const actionMutation = useOperationsAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [action, setAction] = useState<ActionState | null>(null);
  const [messageDialog, setMessageDialog] = useState(false);
  const [decisionDialog, setDecisionDialog] = useState(false);

  useEffect(() => {
    setPage(1);
    setSearchDraft('');
    setSearch('');
    setTypeFilter('');
    setSelectedId(null);
  }, [activeTab]);

  const overview = useQuery({
    queryKey: ['operations', 'disputes', 'overview'],
    queryFn: () => apiRequest<Overview>('/operations/disputes/overview'),
  });
  const listQuery = useOperationsList<Dispute>('/operations/disputes', {
    page,
    pageSize,
    search,
    filters: { status: STATUS_BY_TAB[activeTab], type: typeFilter || undefined },
  });
  const detailQuery = useQuery({
    queryKey: ['operations', 'dispute', selectedId],
    queryFn: () => apiRequest<DisputeDetail>(`/operations/disputes/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const columns: DataTableColumn<Dispute>[] = [
    {
      key: 'reference',
      header: 'Dispute',
      render: (row) => (
        <span className="ov-table-main">
          <button type="button" className="ct-mono ops-link-btn" aria-label={`View dispute ${row.reference}`} onClick={() => setSelectedId(row.id)}>
            {row.reference}
          </button>
          <small>{row.reason.slice(0, 80)}{row.reason.length > 80 ? '…' : ''}</small>
        </span>
      ),
    },
    {
      key: 'userName',
      header: 'User',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>@{row.userHandle} · {row.userEmail ?? 'no email'}</small>
        </span>
      ),
    },
    { key: 'type', header: 'Type', render: (row) => <span className="ops-chip">{row.type}</span> },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => money(row.amountMinor, row.currency) },
    { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
    { key: 'ageHours', header: 'Age', render: (row) => ageLabel(row.ageHours) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <button type="button" className="console-btn console-btn-secondary" aria-label={`View dispute ${row.reference}`} onClick={() => setSelectedId(row.id)}>
          View
        </button>
      ),
    },
  ];

  const detail = detailQuery.data;
  const tabs = TABS.map((tab) => ({ ...tab, href: `/operations/disputes?tab=${tab.key}` }));

  return (
    <div className="console-page">
      <PageHead
        eyebrow="Operations · Dispute Centre"
        title="Disputes"
        subtitle="Investigate evidence, review linked transactions and decide refunds or reversals."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void overview.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />

      {overview.isLoading ? <OverviewLoading label="Loading dispute overview…" /> : null}
      {overview.isError ? <OverviewError message={describeApiError(overview.error)} onRetry={() => void overview.refetch()} /> : null}
      {overview.data ? (
        <div className="ops-kpi-grid">
          <PeopleKpi label="Open" value={formatNumber(overview.data.kpis.open)} color="#d97706" />
          <PeopleKpi label="Under review" value={formatNumber(overview.data.kpis.underReview)} color="#1b57d0" />
          <PeopleKpi label="Escalated" value={formatNumber(overview.data.kpis.escalated)} color="#d92d2d" />
          <PeopleKpi label="Resolved" value={formatNumber(overview.data.kpis.resolved)} hint={`${overview.data.kpis.total} total`} color="#0b815a" />
          <PeopleKpi label="Open disputed value" value={money(overview.data.kpis.openAmountMinor)} color="#6d3ee8" />
        </div>
      ) : null}

      <OpsTabs tabs={tabs} active={activeTab} />

      {selectedId ? (
        <ContentCard
          title={detail ? `Dispute ${detail.dispute.reference}` : 'Dispute detail'}
          subtitle={detail ? `${detail.dispute.type} · ${detail.dispute.userName} · ${money(detail.dispute.amountMinor, detail.dispute.currency)}` : undefined}
          actions={
            <>
              <button type="button" className="console-btn console-btn-secondary" onClick={() => setSelectedId(null)}>
                Close detail
              </button>
              {detail && canManage && detail.dispute.status === 'open' ? (
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/operations/disputes/${detail.dispute.id}/action`,
                      title: `Start review for ${detail.dispute.reference}`,
                      description: 'The dispute moves to the Under Review queue.',
                      confirmLabel: 'Start review',
                      body: { action: 'start_review' },
                    })
                  }
                >
                  Start review
                </button>
              ) : null}
              {detail && canManage && ['open', 'under_review'].includes(detail.dispute.status) ? (
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/operations/disputes/${detail.dispute.id}/action`,
                      title: `Escalate ${detail.dispute.reference}`,
                      description: 'The dispute moves to the escalated queue for a senior decision.',
                      confirmLabel: 'Escalate dispute',
                      body: { action: 'escalate' },
                      tone: 'danger',
                    })
                  }
                >
                  Escalate
                </button>
              ) : null}
              {detail && canManage && detail.dispute.status !== 'resolved' ? (
                <>
                  <button type="button" className="console-btn console-btn-secondary" onClick={() => setMessageDialog(true)}>
                    Add message
                  </button>
                  <button type="button" className="console-btn console-btn-primary" onClick={() => setDecisionDialog(true)}>
                    Decide dispute
                  </button>
                </>
              ) : null}
            </>
          }
        >
          {detailQuery.isLoading ? <OverviewLoading label="Loading dispute detail…" /> : null}
          {detailQuery.isError ? <OverviewError message={describeApiError(detailQuery.error)} onRetry={() => void detailQuery.refetch()} /> : null}
          {detail ? (
            <div className="ops-detail-grid">
              <div className="ops-inline-form">
                <div className="ops-thread">
                  {detail.messages.map((message) => (
                    <article key={message.id} className="ops-message">
                      <header className="ops-message-head">
                        <strong>{message.authorType === 'admin' ? 'Admin' : message.authorType === 'system' ? 'System' : detail.dispute.userName}</strong>
                        <span>{when(message.createdAt)}</span>
                      </header>
                      <p>{message.body}</p>
                      {message.attachments.length > 0 ? (
                        <div className="ct-row-actions" style={{ marginTop: 8 }}>
                          {message.attachments.map((item, index) => (
                            <span className="ops-chip" key={`${message.id}-${index}`}>{typeof item === 'string' ? item : JSON.stringify(item)}</span>
                          ))}
                        </div>
                      ) : null}
                    </article>
                  ))}
                </div>
                <dl className="ct-detail-list">
                  <div><dt>Status</dt><dd><OperationsStatusBadge status={detail.dispute.status} /></dd></div>
                  <div><dt>Reason</dt><dd>{detail.dispute.reason}</dd></div>
                  <div><dt>Resolution</dt><dd>{detail.dispute.resolution ?? '—'}</dd></div>
                  <div><dt>Resolved at</dt><dd>{when(detail.dispute.resolvedAt)}</dd></div>
                  <div><dt>Opened</dt><dd>{when(detail.dispute.createdAt)}</dd></div>
                </dl>
              </div>
              <div className="ops-inline-form">
                <div>
                  <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Evidence</h3>
                  {detail.evidence.length > 0 ? (
                    <div className="ct-row-actions">
                      {detail.evidence.map((item) => <span className="ops-chip" key={item.id}>{item.label}</span>)}
                    </div>
                  ) : (
                    <p className="ct-empty">No attachments were added as evidence.</p>
                  )}
                </div>
                <div>
                  <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Linked record</h3>
                  {detail.linked ? (
                    <dl className="ct-detail-list">
                      <div><dt>Type</dt><dd>{detail.linked.type}</dd></div>
                      <div><dt>Reference</dt><dd>{detail.linked.label}</dd></div>
                      <div><dt>Status</dt><dd><OperationsStatusBadge status={detail.linked.status} /></dd></div>
                      {detail.linked.amountMinor ? <div><dt>Amount</dt><dd>{money(detail.linked.amountMinor, detail.linked.currency ?? 'NGN')}</dd></div> : null}
                    </dl>
                  ) : (
                    <p className="ct-empty">No linked booking, withdrawal or bill payment.</p>
                  )}
                </div>
                <div>
                  <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Linked transactions</h3>
                  {detail.linkedTransactions.length > 0 ? (
                    <DataTable
                      columns={[
                        { key: 'createdAt', header: 'Time', render: (row) => when(row.createdAt) },
                        { key: 'type', header: 'Type' },
                        { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => money(row.amountMinor, row.currency) },
                        { key: 'status', header: 'Status', render: (row) => <OperationsStatusBadge status={row.status} /> },
                      ]}
                      rows={detail.linkedTransactions}
                      rowKey={(row) => row.id}
                      density="compact"
                    />
                  ) : (
                    <p className="ct-empty">No wallet transactions found for this user.</p>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </ContentCard>
      ) : null}

      <ContentCard title="Dispute queue" subtitle="Filter by status tab, type or search text.">
        <FilterBar
          onSubmit={() => {
            setPage(1);
            setSearch(searchDraft.trim());
          }}
          onReset={() => {
            setSearchDraft('');
            setSearch('');
            setTypeFilter('');
            setPage(1);
          }}
          actions={
            <select className="console-select" aria-label="Dispute type" value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setPage(1); }}>
              <option value="">All types</option>
              {['bill', 'withdrawal', 'booking', 'marketplace'].map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          }
        >
          <input className="console-input" placeholder="Search reference, reason or user…" aria-label="Search disputes" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} />
        </FilterBar>
        <DataTable
          columns={columns}
          rows={listQuery.data?.items ?? []}
          rowKey={(row) => row.id}
          loading={listQuery.isLoading}
          error={listQuery.isError ? describeApiError(listQuery.error) : null}
          onRetry={() => void listQuery.refetch()}
          emptyTitle="No disputes in this queue"
          emptyDescription="No disputes match this status and filter set."
        />
        <Pagination page={page} pageSize={pageSize} total={totalOf(listQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="disputes" />
      </ContentCard>

      <ActionDialog
        open={action !== null}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.tone ?? 'primary'}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason }) => {
          if (!action) return;
          await actionMutation.mutateAsync({ url: action.url, body: { ...action.body, reason } });
        }}
      />

      <FormDialog
        open={messageDialog}
        title="Add dispute message"
        confirmLabel="Add message"
        onClose={() => setMessageDialog(false)}
        onSubmit={async (form) => {
          if (!selectedId) return;
          const attachment = String(form.get('attachment') ?? '').trim();
          await actionMutation.mutateAsync({
            url: `/operations/disputes/${selectedId}/messages`,
            body: { body: String(form.get('body') ?? '').trim(), ...(attachment ? { attachments: [attachment] } : {}) },
          });
        }}
      >
        <label className="pp-field">
          <span>Message</span>
          <textarea name="body" rows={4} required minLength={2} placeholder="Write a note for the dispute thread…" />
        </label>
        <label className="pp-field">
          <span>Evidence path or link (optional)</span>
          <input name="attachment" placeholder="/assets/illustrations/onboarding.svg" />
        </label>
      </FormDialog>

      <FormDialog
        open={decisionDialog}
        title={detail ? `Decide ${detail.dispute.reference}` : 'Decide dispute'}
        description="A refund or partial refund posts a reversal through finance. This action needs step-up verification."
        confirmLabel="Record decision"
        requireStepUp
        onClose={() => setDecisionDialog(false)}
        onSubmit={async (form, { stepUpToken }) => {
          if (!selectedId) return;
          const decision = String(form.get('decision') ?? 'reject');
          const amount = String(form.get('amountMinor') ?? '').trim();
          await actionMutation.mutateAsync({
            url: `/operations/disputes/${selectedId}/decision`,
            body: {
              decision,
              ...(decision !== 'reject' && amount ? { amountMinor: amount } : {}),
              reason: String(form.get('reason') ?? '').trim(),
            },
            stepUpToken,
          });
        }}
      >
        <label className="pp-field">
          <span>Decision</span>
          <select name="decision" defaultValue="refund">
            <option value="refund">Refund full amount</option>
            <option value="partial_refund">Partial refund</option>
            <option value="reject">Reject dispute</option>
          </select>
        </label>
        <label className="pp-field">
          <span>Partial refund amount (minor units, only for partial refund)</span>
          <input name="amountMinor" inputMode="numeric" placeholder={detail?.dispute.amountMinor ?? '50000'} />
        </label>
        <label className="pp-field">
          <span>Decision reason</span>
          <textarea name="reason" rows={3} required minLength={2} placeholder="Explain the decision for the audit trail" />
        </label>
      </FormDialog>
    </div>
  );
}
