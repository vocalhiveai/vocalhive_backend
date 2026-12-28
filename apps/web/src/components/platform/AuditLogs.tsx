'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Eye, RefreshCw } from 'lucide-react';
import { apiList, describeApiError } from '@/lib/api-client';
import { DataTable, ExportButton, type DataTableColumn } from '@/components/data';
import { PageHead } from '@/components/overview/OverviewState';
import {
  JsonBlock,
  PlatformDrawer,
  PlatformPagination,
  PlatformTabs,
  resolvePlatformTab,
} from './PlatformUi';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'security', label: 'Security' },
  { key: 'finance', label: 'Finance' },
  { key: 'content', label: 'Content' },
] as const;

interface AuditRow {
  id: string;
  actorType: string;
  actorEmail: string | null;
  action: string;
  module: string | null;
  targetType: string | null;
  targetId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: string;
}

function when(value: string | null): string {
  return value ? new Date(value).toLocaleString() : '—';
}

function toIsoStart(value: string): string | undefined {
  return value ? new Date(`${value}T00:00:00.000Z`).toISOString() : undefined;
}

function toIsoEnd(value: string): string | undefined {
  return value ? new Date(`${value}T23:59:59.999Z`).toISOString() : undefined;
}

export default function PlatformAuditLogs() {
  const searchParams = useSearchParams();
  const activeTab = resolvePlatformTab(TABS, searchParams.get('tab'));
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [actorEmail, setActorEmail] = useState('');
  const [action, setAction] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selected, setSelected] = useState<AuditRow | null>(null);

  useEffect(() => {
    setPage(1);
  }, [activeTab]);

  const query = useQuery({
    queryKey: ['governance', 'audit', activeTab, page, search, actorEmail, action, fromDate, toDate],
    queryFn: () =>
      apiList<AuditRow>('/audit-logs', {
        page,
        pageSize: 20,
        search: search || undefined,
        filters: {
          category: activeTab,
          actorEmail: actorEmail || undefined,
          action: action || undefined,
          from: toIsoStart(fromDate),
          to: toIsoEnd(toDate),
        },
      }),
  });

  const rows = query.data?.items ?? [];
  const columns: DataTableColumn<AuditRow>[] = [
    { key: 'createdAt', header: 'Time', render: (row) => when(row.createdAt), sortable: true },
    {
      key: 'actorEmail',
      header: 'Actor',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.actorEmail ?? row.actorType}</strong>
          <small>{row.actorType}</small>
        </span>
      ),
    },
    { key: 'action', header: 'Action', render: (row) => <span className="pf-code">{row.action}</span>, sortable: true },
    { key: 'module', header: 'Module', render: (row) => row.module ?? '—' },
    {
      key: 'target',
      header: 'Target',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.targetType ?? '—'}</strong>
          <small>{row.targetId ?? '—'}</small>
        </span>
      ),
    },
    { key: 'ip', header: 'IP', render: (row) => row.ip ?? '—' },
    { key: 'requestId', header: 'Request ID', render: (row) => <span className="pf-muted">{row.requestId ?? '—'}</span> },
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

  const exportRows = rows.map((row) => ({
    time: row.createdAt,
    actor: row.actorEmail ?? row.actorType,
    action: row.action,
    module: row.module ?? '',
    targetType: row.targetType ?? '',
    targetId: row.targetId ?? '',
    ip: row.ip ?? '',
    requestId: row.requestId ?? '',
  }));

  return (
    <div className="console-page pf-page">
      <PageHead
        eyebrow="Platform · Audit Logs"
        title="Audit Logs"
        subtitle="Append-only record of every mutating admin action, with actor, IP, request ID and redacted before/after values."
        actions={
          <>
            <ExportButton
              filename={`audit-logs-${activeTab}`}
              rows={exportRows}
              columns={[
                { key: 'time', header: 'Time' },
                { key: 'actor', header: 'Actor' },
                { key: 'action', header: 'Action' },
                { key: 'module', header: 'Module' },
                { key: 'targetType', header: 'Target type' },
                { key: 'targetId', header: 'Target ID' },
                { key: 'ip', header: 'IP' },
                { key: 'requestId', header: 'Request ID' },
              ]}
            />
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void query.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />
      <PlatformTabs basePath="/platform/audit-logs" tabs={TABS} />

      <div className="pf-toolbar">
        <label className="pp-field">
          <span>Search</span>
          <input
            value={search}
            placeholder="Action, target, request ID"
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="pp-field">
          <span>Actor email</span>
          <input
            value={actorEmail}
            placeholder="admin@vocalhive.test"
            onChange={(event) => {
              setActorEmail(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="pp-field">
          <span>Action contains</span>
          <input
            value={action}
            placeholder="finance.withdrawal"
            onChange={(event) => {
              setAction(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="pp-field">
          <span>From</span>
          <input type="date" value={fromDate} max={toDate || undefined} onChange={(event) => { setFromDate(event.target.value); setPage(1); }} />
        </label>
        <label className="pp-field">
          <span>To</span>
          <input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => { setToDate(event.target.value); setPage(1); }} />
        </label>
        <div className="pf-toolbar-actions">
          <button
            type="button"
            className="console-btn console-btn-secondary"
            onClick={() => {
              setSearch('');
              setActorEmail('');
              setAction('');
              setFromDate('');
              setToDate('');
              setPage(1);
            }}
          >
            Reset filters
          </button>
        </div>
      </div>

      <div className="pf-card">
        <div className="pf-card-head">
          <div>
            <h2>{TABS.find((tab) => tab.key === activeTab)?.label} audit entries</h2>
            <p>Audit records cannot be edited or deleted from the console. Secrets are stored as [REDACTED].</p>
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          loading={query.isLoading}
          error={query.isError ? describeApiError(query.error) : null}
          onRetry={() => void query.refetch()}
          emptyTitle="No audit entries"
          emptyDescription="No audit records match the current filters."
        />
        <PlatformPagination meta={query.data?.meta} page={page} onPage={setPage} />
      </div>

      <PlatformDrawer
        open={selected !== null}
        title={selected?.action ?? 'Audit entry'}
        subtitle={selected ? `${when(selected.createdAt)} · ${selected.actorEmail ?? selected.actorType}` : undefined}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <>
            <dl className="pf-kv">
              <dt>Actor</dt>
              <dd>{selected.actorEmail ?? '—'} ({selected.actorType})</dd>
              <dt>Module</dt>
              <dd>{selected.module ?? '—'}</dd>
              <dt>Target</dt>
              <dd>{selected.targetType ?? '—'} · {selected.targetId ?? '—'}</dd>
              <dt>IP</dt>
              <dd>{selected.ip ?? '—'}</dd>
              <dt>Request ID</dt>
              <dd>{selected.requestId ?? '—'}</dd>
              <dt>User agent</dt>
              <dd>{selected.userAgent ?? '—'}</dd>
            </dl>
            <div>
              <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>Before</h3>
              <JsonBlock value={selected.before} />
            </div>
            <div>
              <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>After</h3>
              <JsonBlock value={selected.after} />
            </div>
          </>
        ) : null}
      </PlatformDrawer>
    </div>
  );
}
