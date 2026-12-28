'use client';

import type { CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import type { HealthOverview, HealthServiceCard, IncidentItem, UptimeDay } from '@/lib/contracts';
import { DataTable, type DataTableColumn } from '@/components/data';
import { ChartCard, ChartLegend, LineChart } from './charts';
import { OverviewError, OverviewLoading, PageHead, StatusBadge } from './OverviewState';
import { formatDateTime, formatPercent, formatTime } from './format';

const REFRESH_MS = 15_000;

function statusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'up' || status === 'ok' || status === 'resolved') return 'success';
  if (status === 'degraded' || status === 'open' || status === 'investigating' || status === 'monitoring') return 'warning';
  if (status === 'down') return 'danger';
  return 'neutral';
}

function statusLabel(status: string): string {
  if (status === 'up') return 'Up';
  if (status === 'down') return 'Down';
  if (status === 'degraded') return 'Degraded';
  return status;
}

function ServiceCard({ card }: { card: HealthServiceCard }) {
  const tone = statusTone(card.status);
  return (
    <article className={`ov-health-card ov-health-${tone}`}>
      <header className="ov-health-head">
        <div>
          {tone === 'success' ? (
            <CheckCircle2 size={16} className="ov-health-icon" aria-hidden="true" />
          ) : tone === 'warning' ? (
            <AlertTriangle size={16} className="ov-health-icon" aria-hidden="true" />
          ) : (
            <XCircle size={16} className="ov-health-icon" aria-hidden="true" />
          )}
          <strong>{card.label}</strong>
        </div>
        <StatusBadge tone={tone}>{statusLabel(card.status)}</StatusBadge>
      </header>
      <dl className="ov-health-metrics">
        <div>
          <dt>Latency</dt>
          <dd>{card.latencyMs} ms</dd>
        </div>
        <div>
          <dt>30-day uptime</dt>
          <dd>{card.uptime30d === null ? 'No data' : formatPercent(card.uptime30d)}</dd>
        </div>
      </dl>
      {card.detail ? <p className="ov-health-detail">{card.detail}</p> : null}
    </article>
  );
}

export default function SystemHealth() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['overview', 'health'],
    queryFn: () => apiRequest<HealthOverview>('/overview/health'),
    refetchInterval: REFRESH_MS,
    refetchIntervalInBackground: true,
  });

  const runChecks = useMutation({
    mutationFn: () => apiRequest<HealthOverview>('/overview/health/run', { method: 'POST' }),
    onSuccess: (data) => {
      queryClient.setQueryData(['overview', 'health'], data);
      toast.success('Health checks completed.');
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  const data = query.data;
  const busy = runChecks.isPending || query.isFetching;

  const incidentColumns: DataTableColumn<IncidentItem>[] = [
    {
      key: 'title',
      header: 'Incident',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          {row.description ? <small>{row.description}</small> : null}
        </span>
      ),
    },
    {
      key: 'severity',
      header: 'Severity',
      width: '100px',
      render: (row) => <StatusBadge tone={row.severity === 'sev1' || row.severity === 'sev2' ? 'danger' : 'warning'}>{row.severity}</StatusBadge>,
    },
    {
      key: 'status',
      header: 'Status',
      width: '110px',
      render: (row) => <StatusBadge tone={statusTone(row.status)}>{row.status}</StatusBadge>,
    },
    { key: 'startedAt', header: 'Started', width: '170px', render: (row) => formatDateTime(row.startedAt) },
    {
      key: 'resolvedAt',
      header: 'Resolved',
      width: '170px',
      render: (row) => (row.resolvedAt ? formatDateTime(row.resolvedAt) : '—'),
    },
  ];

  const uptime: UptimeDay[] = data?.uptime ?? [];
  const recordedDays = uptime.filter((day) => day.status !== 'unknown');
  const fullUpDays = uptime.filter((day) => day.status === 'up');
  const uptimeSummary =
    recordedDays.length === 0
      ? 'No uptime checks recorded yet.'
      : `${fullUpDays.length} of ${recordedDays.length} recorded days at full uptime.`;

  return (
    <div className="console-page" style={{ '--module-accent': '#2f5be0' } as CSSProperties}>
      <PageHead
        title="System Health"
        subtitle="Live checks for every service, 30-day uptime, response times and incidents. This page refreshes every 15 seconds."
        actions={
          <>
            {data ? (
              <span className={`ov-status-pill ov-status-${statusTone(data.status)}`}>
                {data.status === 'ok' ? <CheckCircle2 size={14} aria-hidden="true" /> : data.status === 'degraded' ? <AlertTriangle size={14} aria-hidden="true" /> : <XCircle size={14} aria-hidden="true" />}
                {data.status === 'ok' ? 'All systems operational' : data.status === 'degraded' ? 'Degraded service' : 'Service outage'}
              </span>
            ) : null}
            <button
              type="button"
              className="console-btn console-btn-primary"
              onClick={() => runChecks.mutate()}
              disabled={runChecks.isPending}
            >
              <RefreshCw size={14} aria-hidden="true" className={runChecks.isPending ? 'ov-spin' : undefined} />
              {runChecks.isPending ? 'Running checks…' : 'Run checks'}
            </button>
          </>
        }
      />

      {query.isLoading && !data ? (
        <OverviewLoading label="Running health checks…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : !data ? null : (
        <>
          <div className="ov-health-meta">
            <span>
              <Clock size={13} aria-hidden="true" /> Updated {formatTime(data.generatedAt)}
              {query.isFetching && !runChecks.isPending ? ' · refreshing…' : ''}
            </span>
            {query.isError ? <span className="ov-inline-error">Could not refresh: {describeApiError(query.error)}</span> : null}
          </div>

          <section className="ov-health-grid" aria-label="Service health">
            {data.services.map((card) => (
              <ServiceCard key={card.key} card={card} />
            ))}
          </section>

          <section className="ov-grid-2">
            <ChartCard title="30-day uptime" subtitle="API availability from recorded health checks">
              <p className="ov-uptime-summary">{uptimeSummary}</p>
              <div className="ov-uptime-bar" role="img" aria-label={`30-day uptime: ${uptimeSummary}`}>
                {uptime.map((day) => (
                  <span
                    key={day.date}
                    className={`ov-uptime-seg is-${day.status}`}
                    title={`${day.date}: ${day.uptimePercent === null ? 'no checks' : `${formatPercent(day.uptimePercent)} uptime`}`}
                  />
                ))}
              </div>
              <ChartLegend
                items={[
                  { name: 'Full uptime', color: '#0b815a' },
                  { name: 'Degraded', color: '#d97706' },
                  { name: 'Down', color: '#d92d2d' },
                  { name: 'No checks', color: '#cbd6e8' },
                ]}
              />
              <div className="ov-uptime-dates">
                <span>{uptime[0]?.date ?? ''}</span>
                <span>{uptime[uptime.length - 1]?.date ?? ''}</span>
              </div>
            </ChartCard>

            <ChartCard title="Response times" subtitle="Average latency per hour · last 24 hours">
              <ChartLegend
                items={[
                  { name: 'API', color: '#2f5be0' },
                  { name: 'PostgreSQL', color: '#0b815a' },
                  { name: 'Redis', color: '#ff7a00' },
                ]}
              />
              <LineChart
                labels={data.responseTimes.map((point) => formatTime(point.time).slice(0, 5))}
                series={[
                  { name: 'API', color: '#2f5be0', values: data.responseTimes.map((point) => point.apiMs) },
                  { name: 'PostgreSQL', color: '#0b815a', values: data.responseTimes.map((point) => point.databaseMs) },
                  { name: 'Redis', color: '#ff7a00', values: data.responseTimes.map((point) => point.redisMs) },
                ]}
                valueFormatter={(value) => `${Math.round(value)} ms`}
                axisFormatter={(value) => `${Math.round(value)} ms`}
                ariaLabel="Response times for the last 24 hours"
              />
            </ChartCard>
          </section>

          <ChartCard title="Incidents" subtitle="Recent platform incidents and maintenance windows">
            <DataTable
              columns={incidentColumns}
              rows={data.incidents}
              rowKey={(row) => row.id}
              density="compact"
              caption="Recent incidents"
              emptyTitle="No incidents recorded"
              emptyDescription="Incidents appear here when a service problem is logged."
            />
          </ChartCard>
          <p className="ov-footnote">
            Checks cover the API, PostgreSQL, Redis, queues, S3 storage, email, payment gateways, AI providers and the socket gateway. Last updated{' '}
            {formatDateTime(data.generatedAt)}
            {busy ? ' · working…' : ''}.
          </p>
        </>
      )}
    </div>
  );
}
