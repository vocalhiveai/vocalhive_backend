'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Eye, Plus, RefreshCw } from 'lucide-react';
import { apiList, apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, type DataTableColumn } from '@/components/data';
import { PageHead } from '@/components/overview/OverviewState';
import { ActionDialog, FormDialog } from '@/components/people/PeopleUi';
import {
  JsonBlock,
  PlatformDrawer,
  PlatformPagination,
  PlatformStatusBadge,
  PlatformTabs,
  resolvePlatformTab,
} from './PlatformUi';

const TABS = [
  { key: 'issues', label: 'Issues' },
  { key: 'events', label: 'Events' },
  { key: 'alert-rules', label: 'Alert Rules' },
] as const;

interface ErrorIssue {
  id: string;
  fingerprint: string;
  title: string;
  level: string;
  service: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  status: string;
  assigneeId: string | null;
}

interface ErrorEvent {
  id: string;
  issueId: string | null;
  issueTitle: string | null;
  level: string | null;
  service: string | null;
  message: string;
  stackTrace: string | null;
  requestId: string | null;
  userId: string | null;
  url: string | null;
  metadata: unknown;
  createdAt: string;
}

interface AlertRule {
  id: string;
  name: string;
  metric: string;
  condition: string;
  threshold: string | null;
  severity: string;
  isActive: boolean;
  channels: string[];
  updatedAt: string;
}

function when(value: string | null): string {
  return value ? new Date(value).toLocaleString() : '—';
}

function IssuesTab() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [level, setLevel] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusAction, setStatusAction] = useState<{ issue: ErrorIssue; status: 'resolved' | 'unresolved' | 'ignored' } | null>(null);

  const query = useQuery({
    queryKey: ['governance', 'errors', 'issues', page, search, status, level],
    queryFn: () =>
      apiList<ErrorIssue>('/governance/errors/issues', {
        page,
        pageSize: 15,
        filters: { search: search || undefined, status: status || undefined, level: level || undefined },
      }),
  });
  const detail = useQuery({
    queryKey: ['governance', 'errors', 'issue', selectedId],
    queryFn: () => apiRequest<{ issue: ErrorIssue; events: ErrorEvent[] }>(`/governance/errors/issues/${selectedId}`),
    enabled: selectedId !== null,
  });
  const updateIssue = useMutation({
    mutationFn: (input: { id: string; status: string; reason: string }) =>
      apiRequest(`/governance/errors/issues/${input.id}`, {
        method: 'PATCH',
        body: { status: input.status, reason: input.reason },
      }),
    onSuccess: () => {
      toast.success('Error issue updated');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'errors'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  const columns: DataTableColumn<ErrorIssue>[] = [
    {
      key: 'title',
      header: 'Issue',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.fingerprint}</small>
        </span>
      ),
      sortable: true,
    },
    { key: 'level', header: 'Level', render: (row) => <PlatformStatusBadge status={row.level} />, sortable: true },
    { key: 'service', header: 'Service', render: (row) => <span className="pf-code">{row.service}</span>, sortable: true },
    { key: 'count', header: 'Count', align: 'right', sortable: true },
    { key: 'firstSeenAt', header: 'First seen', render: (row) => when(row.firstSeenAt), sortable: true },
    { key: 'lastSeenAt', header: 'Last seen', render: (row) => when(row.lastSeenAt), sortable: true },
    { key: 'status', header: 'Status', render: (row) => <PlatformStatusBadge status={row.status} />, sortable: true },
    { key: 'assigneeId', header: 'Assignee', render: (row) => (row.assigneeId ? row.assigneeId.slice(0, 8) : 'Unassigned') },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="pf-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setSelectedId(row.id)}>
            <Eye size={14} aria-hidden="true" /> View
          </button>
          {row.status !== 'resolved' ? (
            <button type="button" className="console-btn console-btn-secondary" onClick={() => setStatusAction({ issue: row, status: 'resolved' })}>
              Resolve
            </button>
          ) : (
            <button type="button" className="console-btn console-btn-secondary" onClick={() => setStatusAction({ issue: row, status: 'unresolved' })}>
              Reopen
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="pf-toolbar">
        <label className="pp-field">
          <span>Search</span>
          <input value={search} placeholder="Title, fingerprint or service" onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
        </label>
        <label className="pp-field">
          <span>Status</span>
          <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
            <option value="">All</option>
            <option value="unresolved">Unresolved</option>
            <option value="resolved">Resolved</option>
            <option value="ignored">Ignored</option>
          </select>
        </label>
        <label className="pp-field">
          <span>Level</span>
          <select value={level} onChange={(event) => { setLevel(event.target.value); setPage(1); }}>
            <option value="">All</option>
            <option value="fatal">Fatal</option>
            <option value="error">Error</option>
            <option value="warning">Warning</option>
            <option value="info">Info</option>
          </select>
        </label>
        <div className="pf-toolbar-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void query.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>
      <div className="pf-card">
        <div className="pf-card-head">
          <div>
            <h2>Error issues</h2>
            <p>Grouped from Sentry when configured, or from the local error_issues store.</p>
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={query.data?.items ?? []}
          rowKey={(row) => row.id}
          loading={query.isLoading}
          error={query.isError ? describeApiError(query.error) : null}
          onRetry={() => void query.refetch()}
          emptyTitle="No error issues"
          emptyDescription="No issues match the filters."
        />
        <PlatformPagination meta={query.data?.meta} page={page} onPage={setPage} />
      </div>

      <PlatformDrawer
        open={selectedId !== null}
        title={detail.data?.issue.title ?? 'Error issue'}
        subtitle={detail.data ? `${detail.data.issue.service} · ${detail.data.issue.level} · ${detail.data.issue.count} event(s)` : 'Loading issue…'}
        onClose={() => setSelectedId(null)}
      >
        {detail.isLoading ? <p className="pf-muted">Loading issue events…</p> : null}
        {detail.isError ? <p className="pf-error-text">{describeApiError(detail.error)}</p> : null}
        {detail.data ? (
          <>
            <dl className="pf-kv">
              <dt>Fingerprint</dt>
              <dd>{detail.data.issue.fingerprint}</dd>
              <dt>Status</dt>
              <dd><PlatformStatusBadge status={detail.data.issue.status} /></dd>
              <dt>First seen</dt>
              <dd>{when(detail.data.issue.firstSeenAt)}</dd>
              <dt>Last seen</dt>
              <dd>{when(detail.data.issue.lastSeenAt)}</dd>
              <dt>Assignee</dt>
              <dd>{detail.data.issue.assigneeId ?? 'Unassigned'}</dd>
            </dl>
            {detail.data.events.map((event) => (
              <div className="pf-card" key={event.id}>
                <div className="pf-card-head">
                  <div>
                    <h3>{event.message}</h3>
                    <p>{when(event.createdAt)} · Request {event.requestId ?? '—'}</p>
                  </div>
                </div>
                <dl className="pf-kv" style={{ marginBottom: 10 }}>
                  <dt>URL</dt>
                  <dd>{event.url ?? '—'}</dd>
                  <dt>User</dt>
                  <dd>{event.userId ?? '—'}</dd>
                </dl>
                <JsonBlock value={event.stackTrace ?? 'No stack trace captured'} />
              </div>
            ))}
          </>
        ) : null}
      </PlatformDrawer>

      <ActionDialog
        open={statusAction !== null}
        title={statusAction ? `${statusAction.status === 'resolved' ? 'Resolve' : 'Reopen'} ${statusAction.issue.title}` : 'Update issue'}
        description="The issue status change is written to the audit log."
        confirmLabel={statusAction?.status === 'resolved' ? 'Resolve issue' : 'Reopen issue'}
        onClose={() => setStatusAction(null)}
        onConfirm={async ({ reason }) => {
          if (!statusAction) return;
          await updateIssue.mutateAsync({ id: statusAction.issue.id, status: statusAction.status, reason: reason ?? '' });
        }}
      />
    </>
  );
}

function EventsTab() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ErrorEvent | null>(null);
  const query = useQuery({
    queryKey: ['governance', 'errors', 'events', page, search],
    queryFn: () =>
      apiList<ErrorEvent>('/governance/errors/events', {
        page,
        pageSize: 15,
        filters: { search: search || undefined },
      }),
  });
  const columns: DataTableColumn<ErrorEvent>[] = [
    { key: 'createdAt', header: 'Time', render: (row) => when(row.createdAt), sortable: true },
    {
      key: 'issueTitle',
      header: 'Issue',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.issueTitle ?? 'Detached event'}</strong>
          <small>{row.service ?? 'unknown service'}</small>
        </span>
      ),
    },
    { key: 'level', header: 'Level', render: (row) => <PlatformStatusBadge status={row.level ?? 'error'} /> },
    { key: 'message', header: 'Message', render: (row) => row.message },
    { key: 'requestId', header: 'Request ID', render: (row) => <span className="pf-code">{row.requestId ?? '—'}</span> },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <button type="button" className="console-btn console-btn-secondary" onClick={() => setSelected(row)}>
          <Eye size={14} aria-hidden="true" /> View
        </button>
      ),
    },
  ];
  return (
    <>
      <div className="pf-toolbar">
        <label className="pp-field">
          <span>Search</span>
          <input value={search} placeholder="Message, request ID or URL" onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
        </label>
        <div className="pf-toolbar-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void query.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        </div>
      </div>
      <div className="pf-card">
        <div className="pf-card-head">
          <div>
            <h2>Error events</h2>
            <p>Individual error occurrences with stack traces, request IDs and request URLs.</p>
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={query.data?.items ?? []}
          rowKey={(row) => row.id}
          loading={query.isLoading}
          error={query.isError ? describeApiError(query.error) : null}
          onRetry={() => void query.refetch()}
          emptyTitle="No error events"
          emptyDescription="Error events appear here when the API, worker or web app reports an error."
        />
        <PlatformPagination meta={query.data?.meta} page={page} onPage={setPage} />
      </div>
      <PlatformDrawer
        open={selected !== null}
        title={selected?.message ?? 'Error event'}
        subtitle={selected ? `${when(selected.createdAt)} · ${selected.service ?? 'unknown service'}` : undefined}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <>
            <dl className="pf-kv">
              <dt>Issue</dt>
              <dd>{selected.issueTitle ?? 'Detached event'}</dd>
              <dt>Level</dt>
              <dd><PlatformStatusBadge status={selected.level ?? 'error'} /></dd>
              <dt>Request ID</dt>
              <dd>{selected.requestId ?? '—'}</dd>
              <dt>URL</dt>
              <dd>{selected.url ?? '—'}</dd>
              <dt>User</dt>
              <dd>{selected.userId ?? '—'}</dd>
            </dl>
            <div>
              <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>Stack trace</h3>
              <JsonBlock value={selected.stackTrace ?? 'No stack trace captured'} />
            </div>
            <div>
              <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>Metadata</h3>
              <JsonBlock value={selected.metadata} />
            </div>
          </>
        ) : null}
      </PlatformDrawer>
    </>
  );
}

function AlertRulesTab() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AlertRule | null>(null);
  const [ruleAction, setRuleAction] = useState<{ rule: AlertRule; kind: 'toggle' | 'delete' } | null>(null);

  const query = useQuery({
    queryKey: ['governance', 'errors', 'alert-rules', page, search, active],
    queryFn: () =>
      apiList<AlertRule>('/governance/errors/alert-rules', {
        page,
        pageSize: 15,
        filters: { search: search || undefined, active: active || undefined },
      }),
  });

  const saveRule = useMutation({
    mutationFn: (input: {
      id?: string;
      name: string;
      metric: string;
      condition: string;
      threshold: string;
      severity: string;
      isActive: boolean;
      channels: string[];
      reason: string;
    }) => {
      const body: Record<string, unknown> = {
        name: input.name,
        metric: input.metric,
        condition: input.condition,
        threshold: input.threshold,
        severity: input.severity,
        isActive: input.isActive,
        channels: input.channels,
        reason: input.reason,
      };
      return input.id
        ? apiRequest(`/governance/errors/alert-rules/${input.id}`, { method: 'PATCH', body })
        : apiRequest('/governance/errors/alert-rules', { method: 'POST', body });
    },
    onSuccess: () => {
      toast.success('Alert rule saved');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'errors'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  const ruleMutation = useMutation({
    mutationFn: (input: { rule: AlertRule; kind: 'toggle' | 'delete'; reason: string }) =>
      input.kind === 'delete'
        ? apiRequest(`/governance/errors/alert-rules/${input.rule.id}?reason=${encodeURIComponent(input.reason)}`, { method: 'DELETE' })
        : apiRequest(`/governance/errors/alert-rules/${input.rule.id}`, {
            method: 'PATCH',
            body: { isActive: !input.rule.isActive, reason: input.reason },
          }),
    onSuccess: () => {
      toast.success('Alert rule updated');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'errors'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  const columns: DataTableColumn<AlertRule>[] = [
    { key: 'name', header: 'Alert rule', sortable: true },
    { key: 'metric', header: 'Metric', render: (row) => <span className="pf-code">{row.metric}</span> },
    {
      key: 'threshold',
      header: 'Condition',
      render: (row) => (
        <span className="pf-code">
          {row.condition} {row.threshold ?? '—'}
        </span>
      ),
    },
    { key: 'severity', header: 'Severity', render: (row) => <PlatformStatusBadge status={row.severity} /> },
    { key: 'channels', header: 'Channels', render: (row) => (row.channels.length > 0 ? row.channels.join(', ') : '—') },
    { key: 'isActive', header: 'Status', render: (row) => <PlatformStatusBadge status={row.isActive ? 'active' : 'disabled'} /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="pf-actions">
          <button
            type="button"
            className="console-btn console-btn-secondary"
            onClick={() => {
              setEditing(row);
              setFormOpen(true);
            }}
          >
            Edit
          </button>
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setRuleAction({ rule: row, kind: 'toggle' })}>
            {row.isActive ? 'Disable' : 'Enable'}
          </button>
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setRuleAction({ rule: row, kind: 'delete' })}>
            Delete
          </button>
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="pf-toolbar">
        <label className="pp-field">
          <span>Search</span>
          <input value={search} placeholder="Rule name or metric" onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
        </label>
        <label className="pp-field">
          <span>Status</span>
          <select value={active} onChange={(event) => { setActive(event.target.value); setPage(1); }}>
            <option value="">All</option>
            <option value="true">Active</option>
            <option value="false">Disabled</option>
          </select>
        </label>
        <div className="pf-toolbar-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void query.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
          <button
            type="button"
            className="console-btn console-btn-primary"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus size={14} aria-hidden="true" /> New alert rule
          </button>
        </div>
      </div>
      <div className="pf-card">
        <div className="pf-card-head">
          <div>
            <h2>Error alert rules</h2>
            <p>Local alert rules evaluated by monitoring and aligned with the Prometheus alert rules file.</p>
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={query.data?.items ?? []}
          rowKey={(row) => row.id}
          loading={query.isLoading}
          error={query.isError ? describeApiError(query.error) : null}
          onRetry={() => void query.refetch()}
          emptyTitle="No alert rules"
          emptyDescription="Create an alert rule to watch error rate, queue backlog or outbox lag."
        />
        <PlatformPagination meta={query.data?.meta} page={page} onPage={setPage} />
      </div>

      <FormDialog
        key={editing?.id ?? 'new-rule'}
        open={formOpen}
        title={editing ? `Edit ${editing.name}` : 'New alert rule'}
        confirmLabel={editing ? 'Save alert rule' : 'Create alert rule'}
        onClose={() => setFormOpen(false)}
        onSubmit={async (form) => {
          const name = String(form.get('name') ?? '').trim();
          const metric = String(form.get('metric') ?? '').trim();
          const condition = String(form.get('condition') ?? 'gt');
          const threshold = String(form.get('threshold') ?? '').trim();
          const severity = String(form.get('severity') ?? 'warning');
          const channels = String(form.get('channels') ?? 'in_app')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
          const isActive = form.get('isActive') === 'on';
          const reason = String(form.get('reason') ?? '').trim();
          if (name.length < 3) throw new Error('Enter an alert rule name.');
          if (!metric) throw new Error('Enter a Prometheus metric name.');
          if (!threshold) throw new Error('Enter a threshold.');
          if (reason.length < 2) throw new Error('Enter a reason with at least 2 characters.');
          await saveRule.mutateAsync({
            id: editing?.id,
            name,
            metric,
            condition,
            threshold,
            severity,
            isActive,
            channels: channels.length > 0 ? channels : ['in_app'],
            reason,
          });
        }}
      >
        <label className="pp-field">
          <span>Name</span>
          <input name="name" required minLength={3} maxLength={120} defaultValue={editing?.name ?? ''} placeholder="Queue backlog above 500" />
        </label>
        <div className="ops-form-grid">
          <label className="pp-field">
            <span>Metric</span>
            <input name="metric" required defaultValue={editing?.metric ?? ''} placeholder="queue_depth" />
          </label>
          <label className="pp-field">
            <span>Condition</span>
            <select name="condition" defaultValue={editing?.condition ?? 'gt'}>
              <option value="gt">&gt;</option>
              <option value="gte">&gt;=</option>
              <option value="lt">&lt;</option>
              <option value="lte">&lt;=</option>
              <option value="eq">=</option>
            </select>
          </label>
        </div>
        <div className="ops-form-grid">
          <label className="pp-field">
            <span>Threshold</span>
            <input name="threshold" required maxLength={40} defaultValue={editing?.threshold ?? ''} placeholder="500" />
          </label>
          <label className="pp-field">
            <span>Severity</span>
            <select name="severity" defaultValue={editing?.severity ?? 'warning'}>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
              <option value="info">Info</option>
            </select>
          </label>
        </div>
        <label className="pp-field">
          <span>Channels (comma separated)</span>
          <input name="channels" defaultValue={editing?.channels.join(', ') ?? 'in_app'} placeholder="in_app, email" />
        </label>
        <label className="pf-check-row">
          <input type="checkbox" name="isActive" defaultChecked={editing?.isActive ?? true} />
          <span>Rule is active</span>
        </label>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} maxLength={300} placeholder="Why is this alert rule changing?" />
        </label>
      </FormDialog>

      <ActionDialog
        open={ruleAction !== null}
        title={
          ruleAction
            ? ruleAction.kind === 'delete'
              ? `Delete ${ruleAction.rule.name}`
              : `${ruleAction.rule.isActive ? 'Disable' : 'Enable'} ${ruleAction.rule.name}`
            : 'Update alert rule'
        }
        description="Alert rule changes are written to the audit log."
        confirmLabel={ruleAction?.kind === 'delete' ? 'Delete rule' : 'Save rule'}
        tone={ruleAction?.kind === 'delete' ? 'danger' : 'primary'}
        onClose={() => setRuleAction(null)}
        onConfirm={async ({ reason }) => {
          if (!ruleAction) return;
          await ruleMutation.mutateAsync({ ...ruleAction, reason: reason ?? '' });
        }}
      />
    </>
  );
}

export default function PlatformErrorLogs() {
  const searchParams = useSearchParams();
  const activeTab = resolvePlatformTab(TABS, searchParams.get('tab'));
  return (
    <div className="console-page pf-page">
      <PageHead
        eyebrow="Platform · Error Logs"
        title="Error Logs"
        subtitle="Grouped issues, error events with stack traces and alert rules from Sentry or the local error store."
      />
      <PlatformTabs basePath="/platform/error-logs" tabs={TABS} />
      {activeTab === 'issues' ? <IssuesTab /> : null}
      {activeTab === 'events' ? <EventsTab /> : null}
      {activeTab === 'alert-rules' ? <AlertRulesTab /> : null}
    </div>
  );
}
