'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { ActionDialog, FormDialog } from '@/components/people/PeopleUi';
import {
  PlatformKpi,
  PlatformStatusBadge,
  PlatformTabs,
  resolvePlatformTab,
} from './PlatformUi';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'services', label: 'Services' },
  { key: 'queues', label: 'Queues' },
  { key: 'database', label: 'Database' },
  { key: 'redis', label: 'Redis' },
  { key: 'incidents', label: 'Incidents' },
] as const;

interface ServiceCard {
  key: string;
  label: string;
  status: string;
  latencyMs: number;
  detail: string | null;
}

interface QueueSummary {
  name: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
  paused: number;
}

interface IncidentRow {
  id: string;
  title: string;
  description: string | null;
  severity: string;
  status: string;
  startedAt: string;
  resolvedAt: string | null;
  createdAt: string;
}

interface MonitoringOverview {
  generatedAt: string;
  status: string;
  kpis: {
    servicesUp: number;
    servicesTotal: number;
    queueBacklog: number;
    failedJobs: number;
    openIncidents: number;
    dbConnections: number;
    redisHitRate: number;
  };
  services: ServiceCard[];
  queues: QueueSummary[];
  queueError: string | null;
  database: {
    status: string;
    connections: number;
    maxConnections: number;
    sizeBytes: string;
    sizePretty: string;
    latencyMs: number;
    longRunning: Array<{ pid: number; durationSeconds: number; query: string; state: string | null }>;
    error: string | null;
  };
  redis: {
    status: string;
    version: string;
    usedMemoryHuman: string;
    connectedClients: number;
    hitRatePercent: number;
    uptimeSeconds: number;
    latencyMs: number;
    error: string | null;
  };
  incidents: IncidentRow[];
}

interface QueueJob {
  id: string;
  name: string;
  attemptsMade: number;
  failedReason: string | null;
  data: unknown;
  timestamp: number;
  processedOn: number | null;
  finishedOn: number | null;
}

function when(value: string | number | null): string {
  if (value === null) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function ServicesPanel({ services }: { services: ServiceCard[] }) {
  return (
    <div className="pf-grid">
      {services.map((service) => (
        <div className="pf-card" key={service.key}>
          <div className="pf-card-head">
            <div>
              <h2>{service.label}</h2>
              <p>{service.detail ?? 'No extra detail'}</p>
            </div>
            <PlatformStatusBadge status={service.status} />
          </div>
          <strong style={{ fontSize: 22 }}>{Math.round(service.latencyMs)} ms</strong>
          <div className="pf-muted">Check latency</div>
        </div>
      ))}
    </div>
  );
}

function QueuesPanel({
  overview,
  onReload,
}: {
  overview: MonitoringOverview;
  onReload: () => void;
}) {
  const queryClient = useQueryClient();
  const [queueName, setQueueName] = useState('');
  const [action, setAction] = useState<{ queue: string; kind: 'retry' | 'drain'; job?: QueueJob } | null>(null);

  useEffect(() => {
    if (queueName) return;
    const preferred = overview.queues.find((queue) => queue.failed > 0) ?? overview.queues[0];
    if (preferred) setQueueName(preferred.name);
  }, [overview.queues, queueName]);

  const jobsQuery = useQuery({
    queryKey: ['governance', 'monitoring', 'queue-jobs', queueName],
    queryFn: () =>
      apiRequest<QueueJob[]>(`/governance/monitoring/queues/${encodeURIComponent(queueName)}/jobs?state=failed&limit=25`),
    enabled: queueName.length > 0,
  });
  const queueMutation = useMutation({
    mutationFn: (input: { queue: string; action: 'retry' | 'drain'; jobId?: string; reason: string }) =>
      apiRequest(`/governance/monitoring/queues/${encodeURIComponent(input.queue)}/action`, {
        method: 'POST',
        body: { action: input.action, ...(input.jobId ? { jobId: input.jobId } : {}), reason: input.reason },
      }),
    onSuccess: () => {
      toast.success('Queue updated');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'monitoring'] });
      onReload();
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  const queueColumns: DataTableColumn<QueueSummary>[] = [
    {
      key: 'name',
      header: 'Queue',
      render: (row) => (
        <button type="button" className="pf-code" style={{ border: 0, cursor: 'pointer' }} onClick={() => setQueueName(row.name)}>
          {row.name}
        </button>
      ),
      sortable: true,
    },
    { key: 'waiting', header: 'Waiting', align: 'right', sortable: true },
    { key: 'active', header: 'Active', align: 'right', sortable: true },
    { key: 'delayed', header: 'Delayed', align: 'right', sortable: true },
    {
      key: 'failed',
      header: 'Failed',
      align: 'right',
      sortable: true,
      render: (row) => <strong style={{ color: row.failed > 0 ? 'var(--danger)' : undefined }}>{row.failed}</strong>,
    },
    { key: 'completed', header: 'Completed', align: 'right', sortable: true },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="pf-actions">
          <button type="button" className="console-btn console-btn-secondary" onClick={() => setQueueName(row.name)}>
            View failed
          </button>
          <button
            type="button"
            className="console-btn console-btn-secondary"
            disabled={row.failed === 0}
            onClick={() => setAction({ queue: row.name, kind: 'drain' })}
          >
            Drain failed
          </button>
        </div>
      ),
    },
  ];

  const jobColumns: DataTableColumn<QueueJob>[] = [
    { key: 'id', header: 'Job ID', render: (row) => <span className="pf-code">{row.id}</span> },
    { key: 'name', header: 'Job name' },
    { key: 'attemptsMade', header: 'Attempts', align: 'right' },
    { key: 'failedReason', header: 'Failure reason', render: (row) => row.failedReason ?? '—' },
    { key: 'timestamp', header: 'Queued', render: (row) => when(row.timestamp) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <button type="button" className="console-btn console-btn-secondary" onClick={() => setAction({ queue: queueName, kind: 'retry', job: row })}>
          Retry
        </button>
      ),
    },
  ];

  return (
    <div className="pf-stack">
      {overview.queueError ? <p className="pf-error-text" role="alert">{overview.queueError}</p> : null}
      <div className="pf-card">
        <div className="pf-card-head">
          <div>
            <h2>BullMQ queues</h2>
            <p>Queue depth for all 26 registered queues. Select a queue to inspect or retry failed jobs.</p>
          </div>
          <button
            type="button"
            className="console-btn console-btn-secondary"
            onClick={() => {
              onReload();
              void jobsQuery.refetch();
            }}
          >
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        </div>
        <DataTable
          columns={queueColumns}
          rows={overview.queues}
          rowKey={(row) => row.name}
          emptyTitle="No queues available"
          emptyDescription="Queue metrics appear when Redis is reachable."
        />
      </div>
      <div className="pf-card">
        <div className="pf-card-head">
          <div>
            <h2>Failed jobs · {queueName || 'No queue selected'}</h2>
            <p>Retry one failed job or drain all failed jobs from this queue. Every action is audited.</p>
          </div>
          <div className="pf-inline">
            <label className="pp-field" style={{ margin: 0 }}>
              <span>Queue</span>
              <select value={queueName} onChange={(event) => setQueueName(event.target.value)}>
                {overview.queues.map((queue) => (
                  <option key={queue.name} value={queue.name}>
                    {queue.name} ({queue.failed} failed)
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <DataTable
          columns={jobColumns}
          rows={jobsQuery.data ?? []}
          rowKey={(row) => row.id}
          loading={jobsQuery.isLoading}
          error={jobsQuery.isError ? describeApiError(jobsQuery.error) : null}
          onRetry={() => void jobsQuery.refetch()}
          emptyTitle="No failed jobs"
          emptyDescription="This queue has no failed jobs in the current window."
        />
      </div>
      <ActionDialog
        open={action !== null}
        title={
          action
            ? action.kind === 'retry'
              ? `Retry job ${action.job?.id ?? ''}`
              : `Drain failed jobs from ${action.queue}`
            : 'Queue action'
        }
        description={
          action?.kind === 'retry'
            ? 'The worker runs this job again. The retry is recorded in the audit log.'
            : 'All failed jobs in this queue are removed. Pending and active jobs are not touched.'
        }
        confirmLabel={action?.kind === 'retry' ? 'Retry job' : 'Drain failed jobs'}
        tone={action?.kind === 'drain' ? 'danger' : 'primary'}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason }) => {
          if (!action) return;
          await queueMutation.mutateAsync({
            queue: action.queue,
            action: action.kind,
            jobId: action.kind === 'retry' ? action.job?.id : undefined,
            reason: reason ?? '',
          });
        }}
      />
    </div>
  );
}

function IncidentsPanel({ overview, onReload }: { overview: MonitoringOverview; onReload: () => void }) {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [statusAction, setStatusAction] = useState<{ incident: IncidentRow; status: 'monitoring' | 'resolved' | 'open' } | null>(null);
  const createIncident = useMutation({
    mutationFn: (input: { title: string; description?: string; severity: string; reason: string }) =>
      apiRequest('/governance/monitoring/incidents', {
        method: 'POST',
        body: { title: input.title, description: input.description || undefined, severity: input.severity, reason: input.reason },
      }),
    onSuccess: () => {
      toast.success('Incident opened');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'monitoring'] });
      onReload();
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });
  const updateIncident = useMutation({
    mutationFn: (input: { id: string; status: string; reason: string }) =>
      apiRequest(`/governance/monitoring/incidents/${input.id}`, {
        method: 'PATCH',
        body: { status: input.status, reason: input.reason },
      }),
    onSuccess: () => {
      toast.success('Incident updated');
      void queryClient.invalidateQueries({ queryKey: ['governance', 'monitoring'] });
      onReload();
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });
  const columns: DataTableColumn<IncidentRow>[] = [
    {
      key: 'title',
      header: 'Incident',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small>{row.description ?? 'No description'}</small>
        </span>
      ),
      sortable: true,
    },
    { key: 'severity', header: 'Severity', render: (row) => <PlatformStatusBadge status={row.severity} />, sortable: true },
    { key: 'status', header: 'Status', render: (row) => <PlatformStatusBadge status={row.status} />, sortable: true },
    { key: 'startedAt', header: 'Started', render: (row) => when(row.startedAt), sortable: true },
    { key: 'resolvedAt', header: 'Resolved', render: (row) => when(row.resolvedAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="pf-actions">
          {row.status !== 'resolved' ? (
            <>
              <button type="button" className="console-btn console-btn-secondary" onClick={() => setStatusAction({ incident: row, status: 'monitoring' })}>
                Monitoring
              </button>
              <button type="button" className="console-btn console-btn-secondary" onClick={() => setStatusAction({ incident: row, status: 'resolved' })}>
                Resolve
              </button>
            </>
          ) : (
            <button type="button" className="console-btn console-btn-secondary" onClick={() => setStatusAction({ incident: row, status: 'open' })}>
              Reopen
            </button>
          )}
        </div>
      ),
    },
  ];
  return (
    <div className="pf-card">
      <div className="pf-card-head">
        <div>
          <h2>Incident timeline</h2>
          <p>Track service incidents from open to monitoring and resolved.</p>
        </div>
        <button type="button" className="console-btn console-btn-primary" onClick={() => setCreateOpen(true)}>
          <Plus size={14} aria-hidden="true" /> New incident
        </button>
      </div>
      <DataTable
        columns={columns}
        rows={overview.incidents}
        rowKey={(row) => row.id}
        emptyTitle="No incidents"
        emptyDescription="Open an incident to track a service problem."
      />
      <FormDialog
        open={createOpen}
        title="Open incident"
        confirmLabel="Open incident"
        onClose={() => setCreateOpen(false)}
        onSubmit={async (form) => {
          const title = String(form.get('title') ?? '').trim();
          const description = String(form.get('description') ?? '').trim();
          const severity = String(form.get('severity') ?? 'sev3');
          const reason = String(form.get('reason') ?? '').trim();
          if (title.length < 3) throw new Error('Enter an incident title.');
          if (reason.length < 2) throw new Error('Enter a reason with at least 2 characters.');
          await createIncident.mutateAsync({ title, description, severity, reason });
        }}
      >
        <label className="pp-field">
          <span>Title</span>
          <input name="title" required minLength={3} maxLength={160} placeholder="Elevated API latency" />
        </label>
        <label className="pp-field">
          <span>Description</span>
          <textarea name="description" rows={3} maxLength={2000} placeholder="What is happening and who is affected?" />
        </label>
        <label className="pp-field">
          <span>Severity</span>
          <select name="severity" defaultValue="sev3">
            <option value="sev1">SEV1 · Critical</option>
            <option value="sev2">SEV2 · High</option>
            <option value="sev3">SEV3 · Medium</option>
            <option value="sev4">SEV4 · Low</option>
          </select>
        </label>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} maxLength={300} placeholder="Why is this incident being opened?" />
        </label>
      </FormDialog>
      <ActionDialog
        open={statusAction !== null}
        title={statusAction ? `Set ${statusAction.incident.title} to ${statusAction.status}` : 'Update incident'}
        description="The status change is written to the audit log and incident timeline."
        confirmLabel="Update incident"
        onClose={() => setStatusAction(null)}
        onConfirm={async ({ reason }) => {
          if (!statusAction) return;
          await updateIncident.mutateAsync({ id: statusAction.incident.id, status: statusAction.status, reason: reason ?? '' });
        }}
      />
    </div>
  );
}

export default function PlatformMonitoring() {
  const searchParams = useSearchParams();
  const activeTab = resolvePlatformTab(TABS, searchParams.get('tab'));
  const query = useQuery({
    queryKey: ['governance', 'monitoring'],
    queryFn: () => apiRequest<MonitoringOverview>('/governance/monitoring'),
    refetchInterval: 15000,
  });

  if (query.isLoading) return <OverviewLoading label="Loading live system monitoring…" />;
  if (query.isError || !query.data) {
    return <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />;
  }
  const data = query.data;
  const longRunningColumns: DataTableColumn<MonitoringOverview['database']['longRunning'][number]>[] = [
    { key: 'pid', header: 'PID', render: (row) => String(row.pid) },
    { key: 'durationSeconds', header: 'Duration', align: 'right', render: (row) => `${row.durationSeconds}s` },
    { key: 'state', header: 'State', render: (row) => row.state ?? '—' },
    { key: 'query', header: 'Query', render: (row) => <span className="pf-code">{row.query}</span> },
  ];

  return (
    <div className="console-page pf-page">
      <PageHead
        eyebrow="Platform · System Monitoring"
        title="System Monitoring"
        subtitle={`Live service metrics, BullMQ queues, PostgreSQL, Redis and incidents. Snapshot ${new Date(data.generatedAt).toLocaleTimeString()}.`}
        actions={
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void query.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />
      <PlatformTabs basePath="/platform/monitoring" tabs={TABS} />

      {activeTab === 'overview' ? (
        <div className="pf-page">
          <div className="ops-kpi-grid">
            <PlatformKpi label="Services up" value={`${data.kpis.servicesUp} / ${data.kpis.servicesTotal}`} hint={`Overall status: ${data.status}`} tone="green" />
            <PlatformKpi label="Queue backlog" value={data.kpis.queueBacklog} hint={`${data.kpis.failedJobs} failed job(s)`} tone={data.kpis.failedJobs > 0 ? 'red' : 'cyan'} />
            <PlatformKpi label="Open incidents" value={data.kpis.openIncidents} hint={`${data.incidents.length} total incidents`} tone={data.kpis.openIncidents > 0 ? 'amber' : 'indigo'} />
            <PlatformKpi label="Database connections" value={data.kpis.dbConnections} hint={data.database.error ?? `Latency ${data.database.latencyMs} ms`} tone="indigo" />
            <PlatformKpi label="Redis hit rate" value={`${data.kpis.redisHitRate}%`} hint={data.redis.error ?? `Version ${data.redis.version}`} tone="pink" />
          </div>
          <ServicesPanel services={data.services} />
        </div>
      ) : null}
      {activeTab === 'services' ? <ServicesPanel services={data.services} /> : null}
      {activeTab === 'queues' ? <QueuesPanel overview={data} onReload={() => void query.refetch()} /> : null}
      {activeTab === 'database' ? (
        <div className="pf-stack">
          <div className="ops-kpi-grid">
            <PlatformKpi label="Status" value={data.database.status} hint={data.database.error ?? 'PostgreSQL reachable'} tone={data.database.status === 'up' ? 'green' : 'red'} />
            <PlatformKpi label="Connections" value={`${data.database.connections} / ${data.database.maxConnections}`} tone="indigo" />
            <PlatformKpi label="Database size" value={data.database.sizePretty} tone="cyan" />
            <PlatformKpi label="Query latency" value={`${data.database.latencyMs} ms`} tone="amber" />
          </div>
          <div className="pf-card">
            <div className="pf-card-head">
              <div>
                <h2>Long-running queries</h2>
                <p>Active queries running for more than 2 seconds, excluding this monitoring query.</p>
              </div>
            </div>
            <DataTable
              columns={longRunningColumns}
              rows={data.database.longRunning}
              rowKey={(row) => String(row.pid)}
              emptyTitle="No long-running queries"
              emptyDescription="No active query has run for more than 2 seconds."
            />
          </div>
        </div>
      ) : null}
      {activeTab === 'redis' ? (
        <div className="ops-kpi-grid">
          <PlatformKpi label="Status" value={data.redis.status} hint={data.redis.error ?? `Version ${data.redis.version}`} tone={data.redis.status === 'up' ? 'green' : 'red'} />
          <PlatformKpi label="Memory used" value={data.redis.usedMemoryHuman} tone="pink" />
          <PlatformKpi label="Connected clients" value={data.redis.connectedClients} tone="indigo" />
          <PlatformKpi label="Cache hit rate" value={`${data.redis.hitRatePercent}%`} tone="cyan" />
          <PlatformKpi label="Uptime" value={`${Math.floor(data.redis.uptimeSeconds / 3600)}h ${Math.floor((data.redis.uptimeSeconds % 3600) / 60)}m`} tone="amber" />
          <PlatformKpi label="Ping latency" value={`${data.redis.latencyMs} ms`} tone="green" />
        </div>
      ) : null}
      {activeTab === 'incidents' ? <IncidentsPanel overview={data} onReload={() => void query.refetch()} /> : null}
    </div>
  );
}
