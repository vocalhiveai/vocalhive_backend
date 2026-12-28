'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Clock, Flag, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import type { ModerationActionName, ModerationCaseDetail, ModerationCaseItem, ModerationStats } from '@/lib/contracts';
import { DataTable, ExportButton, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber } from '@/components/overview/format';
import { ActionDialog, PeopleKpi, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentDrawer, ContentStatusBadge, when } from './ContentUi';

const TABS = [
  { key: 'open-queue', label: 'Open Queue', status: 'open' },
  { key: 'under-review', label: 'Under Review', status: 'under_review' },
  { key: 'resolved', label: 'Resolved', status: 'resolved' },
  { key: 'appeals', label: 'Appeals', status: 'appealed' },
] as const;

const ACTIONS: Array<{ key: ModerationActionName; label: string; tone?: 'primary' | 'danger' }> = [
  { key: 'approve', label: 'Approve' },
  { key: 'remove', label: 'Remove', tone: 'danger' },
  { key: 'warn', label: 'Warn' },
  { key: 'suspend', label: 'Suspend', tone: 'danger' },
  { key: 'escalate', label: 'Escalate' },
];

type SingleAction = { caseId: string; caseNumber: string; action: ModerationActionName; tone?: 'primary' | 'danger' };
type BulkAction = { caseIds: string[]; action: ModerationActionName; tone?: 'primary' | 'danger' };

export default function ContentModeration() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const status = TABS.find((tab) => tab.key === activeTab)?.status ?? 'open';
  const { can } = usePermissions();
  const canManage = can('content.moderation.manage');
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [singleAction, setSingleAction] = useState<SingleAction | null>(null);
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null);

  const statsQuery = useQuery({
    queryKey: ['content', 'moderation', 'stats'],
    queryFn: () => apiRequest<ModerationStats>('/moderation/stats'),
  });
  const listQuery = useQuery({
    queryKey: ['content', 'moderation', 'cases', status, page, pageSize, search, source],
    queryFn: () =>
      apiList<ModerationCaseItem>('/moderation/cases', {
        page,
        pageSize,
        search: search || undefined,
        filters: { status, source: source || undefined },
      }),
    placeholderData: (previous) => previous,
  });
  const detailQuery = useQuery({
    queryKey: ['content', 'moderation', 'case', detailId],
    queryFn: () => apiRequest<ModerationCaseDetail>(`/moderation/cases/${detailId}`),
    enabled: Boolean(detailId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['content', 'moderation'] });
  const singleMutation = useMutation({
    mutationFn: ({ caseId, action, reason }: { caseId: string; action: ModerationActionName; reason: string }) =>
      apiRequest(`/moderation/cases/${caseId}/action`, { method: 'POST', body: { action, reason } }),
    onSuccess: () => {
      toast.success('Moderation decision saved');
      setSingleAction(null);
      void invalidate();
    },
  });
  const bulkMutation = useMutation({
    mutationFn: ({ caseIds, action, reason }: { caseIds: string[]; action: ModerationActionName; reason: string }) =>
      apiRequest('/moderation/bulk', { method: 'POST', body: { caseIds, action, reason } }),
    onSuccess: (_data, variables) => {
      toast.success(`${variables.caseIds.length} case(s) updated`);
      setBulkAction(null);
      void invalidate();
    },
  });

  const columns: DataTableColumn<ModerationCaseItem>[] = [
    {
      key: 'caseNumber',
      header: 'Case',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.caseNumber}</strong>
          <small>
            {row.contentType} · {row.source === 'auto_flag' ? 'Auto flag' : 'User report'}
          </small>
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason and preview',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.reason}</strong>
          <small>{row.contentPreview ?? `Content ${row.contentId.slice(0, 8)}…`}</small>
        </span>
      ),
    },
    {
      key: 'reporterName',
      header: 'Reporter',
      render: (row) => (row.reporterName ? `${row.reporterName} (@${row.reporterHandle ?? 'unknown'})` : 'System'),
    },
    { key: 'reportCount', header: 'Reports', align: 'right', render: (row) => formatNumber(row.reportCount) },
    { key: 'riskScore', header: 'Risk', align: 'right', render: (row) => (row.riskScore === null ? '—' : formatNumber(row.riskScore)) },
    { key: 'priority', header: 'Priority', render: (row) => <span className="ct-pill">{row.priority}</span> },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Opened', render: (row) => when(row.createdAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <span className="ct-row-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setDetailId(row.id)}>
            View
          </button>
          {canManage && row.status !== 'resolved'
            ? ACTIONS.map((action) => (
                <button
                  key={action.key}
                  type="button"
                  className={`console-btn ${action.tone === 'danger' ? 'console-btn-danger' : 'console-btn-secondary'}`}
                  onClick={() => setSingleAction({ caseId: row.id, caseNumber: row.caseNumber, action: action.key, tone: action.tone })}
                >
                  {action.label}
                </button>
              ))
            : null}
        </span>
      ),
    },
  ];

  const stats = statsQuery.data;
  const meta = listQuery.data?.meta as ListMeta | undefined;
  const rows = listQuery.data?.items ?? [];
  const detail = detailQuery.data;

  return (
    <div className="console-page" style={{ '--module-accent': '#4f46e5' } as CSSProperties}>
      <PageHead
        eyebrow="Content"
        title="Content Moderation"
        subtitle="Review reports, decide cases, handle appeals and send decisions to users."
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void invalidate()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      {stats ? (
        <div className="ov-kpi-grid">
          <PeopleKpi label="Open queue" value={formatNumber(stats.openQueue)} icon={ShieldAlert} color="#4f46e5" />
          <PeopleKpi label="Under review" value={formatNumber(stats.underReview)} icon={Clock} color="#f59e0b" />
          <PeopleKpi label="Resolved today" value={formatNumber(stats.resolvedToday)} icon={ShieldCheck} color="#0b815a" />
          <PeopleKpi label="Auto-flagged" value={formatNumber(stats.autoFlagged)} hint={`Average review ${stats.averageReviewHours}h`} icon={Flag} color="#c2410c" />
        </div>
      ) : null}
      <PeopleTabs basePath="/content/moderation" tabs={TABS} />

      <FilterBar
        onSubmit={() => {
          setSearch(searchDraft);
          setPage(1);
        }}
        onReset={() => {
          setSearchDraft('');
          setSearch('');
          setSource('');
          setPage(1);
        }}
        actions={
          <ExportButton
            filename="moderation-cases"
            columns={[
              { key: 'caseNumber', header: 'Case' },
              { key: 'contentType', header: 'Content type' },
              { key: 'reason', header: 'Reason' },
              { key: 'status', header: 'Status' },
              { key: 'priority', header: 'Priority' },
              { key: 'riskScore', header: 'Risk score' },
            ]}
            rows={rows.map((row) => ({ ...row }))}
          />
        }
      >
        <label className="ct-field">
          <span>Search</span>
          <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Case number, reason or reporter" />
        </label>
        <label className="ct-field">
          <span>Source</span>
          <select value={source} onChange={(event) => setSource(event.target.value)}>
            <option value="">All sources</option>
            <option value="report">User report</option>
            <option value="auto_flag">Auto flag</option>
          </select>
        </label>
      </FilterBar>

      {listQuery.isLoading && rows.length === 0 ? (
        <OverviewLoading label="Loading moderation queue…" />
      ) : listQuery.isError ? (
        <OverviewError message={describeApiError(listQuery.error)} onRetry={() => void listQuery.refetch()} />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            loading={listQuery.isLoading || listQuery.isFetching}
            onRetry={() => void listQuery.refetch()}
            emptyTitle="No moderation cases in this view"
            caption="Moderation cases"
            selectable={canManage}
            bulkActions={(selectedKeys) => (
              <>
                {ACTIONS.map((action) => (
                  <button
                    key={action.key}
                    type="button"
                    className={`console-btn ${action.tone === 'danger' ? 'console-btn-danger' : 'console-btn-primary'}`}
                    onClick={() => setBulkAction({ caseIds: [...selectedKeys], action: action.key, tone: action.tone })}
                  >
                    {action.label}
                  </button>
                ))}
              </>
            )}
          />
          <Pagination
            page={page}
            pageSize={pageSize}
            total={Number(meta?.total ?? 0)}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="cases"
          />
        </>
      )}

      <ContentDrawer
        open={Boolean(detailId)}
        title={detail?.caseNumber ?? 'Case detail'}
        subtitle={detail ? `${detail.contentType} · ${detail.reason}` : 'Loading case…'}
        onClose={() => setDetailId(null)}
      >
              {detailQuery.isLoading ? (
                <OverviewLoading label="Loading case…" />
              ) : detailQuery.isError ? (
                <OverviewError message={describeApiError(detailQuery.error)} onRetry={() => void detailQuery.refetch()} />
              ) : detail ? (
                <div style={{ display: 'grid', gap: 16 }}>
                  <dl className="ct-detail-list">
                    <div><dt>Status</dt><dd><ContentStatusBadge status={detail.status} /></dd></div>
                    <div><dt>Content</dt><dd>{detail.contentType} · <span className="ct-mono">{detail.contentId}</span></dd></div>
                    <div><dt>Content preview</dt><dd>{detail.contentPreview ?? 'No preview available'}</dd></div>
                    <div><dt>Reporter</dt><dd>{detail.reporterName ? `${detail.reporterName} (@${detail.reporterHandle ?? 'unknown'})` : 'System'}</dd></div>
                    <div><dt>Risk / priority</dt><dd>{detail.riskScore ?? '—'} · {detail.priority}</dd></div>
                    <div><dt>Resolution</dt><dd>{detail.resolution ?? 'Not resolved'}</dd></div>
                    <div><dt>Resolved</dt><dd>{when(detail.resolvedAt)}</dd></div>
                  </dl>
                  <ContentCard title="Reports" subtitle={`${detail.reports.length} report(s) on this case`}>
                    {detail.reports.length === 0 ? <p className="ct-empty">No reports attached.</p> : (
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: 'grid', gap: 8 }}>
                        {detail.reports.map((report) => (
                          <li key={report.id}>
                            <strong>{report.reason}</strong> — {report.reporterName ?? 'System'} · {when(report.createdAt)}
                            {report.details ? <div style={{ color: 'var(--text-muted)' }}>{report.details}</div> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </ContentCard>
                  <ContentCard title="Action history" subtitle="Decisions and notes">
                    {detail.actions.length === 0 ? <p className="ct-empty">No actions yet.</p> : (
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: 'grid', gap: 8 }}>
                        {detail.actions.map((action) => (
                          <li key={action.id}>
                            <strong>{action.action.replace(/_/g, ' ')}</strong> — {action.actorEmail ?? 'System'} · {when(action.createdAt)}
                            {action.reason ? <div style={{ color: 'var(--text-muted)' }}>{action.reason}</div> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </ContentCard>
                </div>
              ) : null}
      </ContentDrawer>

      <ActionDialog
        open={Boolean(singleAction)}
        title={singleAction ? `${ACTIONS.find((item) => item.key === singleAction.action)?.label ?? singleAction.action} case ${singleAction.caseNumber}` : ''}
        description="The decision updates the case, writes an audit row and queues a notification for the reporter."
        confirmLabel="Save decision"
        tone={singleAction?.tone}
        onClose={() => setSingleAction(null)}
        onConfirm={async ({ reason }) => {
          if (!singleAction) return;
          await singleMutation.mutateAsync({
            caseId: singleAction.caseId,
            action: singleAction.action,
            reason: reason ?? 'Decision from console',
          });
        }}
      />

      <ActionDialog
        open={Boolean(bulkAction)}
        title={bulkAction ? `Bulk ${bulkAction.action} (${bulkAction.caseIds.length} cases)` : ''}
        description="The same decision applies to every selected case. Each case gets its own history row and notification."
        confirmLabel="Apply to selected cases"
        tone={bulkAction?.tone}
        onClose={() => setBulkAction(null)}
        onConfirm={async ({ reason }) => {
          if (!bulkAction) return;
          await bulkMutation.mutateAsync({
            caseIds: bulkAction.caseIds,
            action: bulkAction.action,
            reason: reason ?? 'Bulk decision from console',
          });
        }}
      />
      <p style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', fontSize: 12 }}>
        <AlertTriangle size={14} aria-hidden="true" /> Resolved cases cannot receive another decision. Appeals reopen the review flow.
      </p>
    </div>
  );
}
