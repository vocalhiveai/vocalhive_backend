'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarDays, Download, FileText, RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatNumber, formatPercent, daysAgoUtc, todayUtc } from '@/components/overview/format';
import { ActionDialog, FormDialog, PeopleKpi } from '@/components/people/PeopleUi';
import { ContentCard, when } from '@/components/content/ContentUi';
import { MiniBarChart, MiniColumnChart, OperationsStatusBadge, opsMoney } from '@/components/operations/OperationsUi';

const REPORT_KEYS = [
  'executive',
  'financial',
  'users',
  'creators',
  'wallets',
  'gifting',
  'livestream',
  'studio',
  'mixhive',
  'music',
  'contest',
] as const;
type ReportKey = (typeof REPORT_KEYS)[number];

const REPORT_LABELS: Record<ReportKey, string> = {
  executive: 'Executive',
  financial: 'Financial',
  users: 'User Analytics',
  creators: 'Creator Analytics',
  wallets: 'Wallet & Coin',
  gifting: 'Gifting',
  livestream: 'Livestream',
  studio: 'Vocal Studio',
  mixhive: 'Mixhive',
  music: 'Music',
  contest: 'Contest',
};

interface ReportKpi {
  label: string;
  value: string | number;
  format?: 'number' | 'currency' | 'minor' | 'percent' | 'text';
  hint?: string;
}

interface ReportResult {
  key: ReportKey;
  name: string;
  description: string;
  range: { from: string; to: string };
  generatedAt: string;
  kpis: ReportKpi[];
  charts: Array<{ title: string; type: 'line' | 'bar' | 'donut'; labels: string[]; series: Array<{ name: string; data: number[] }> }>;
  tables: Array<{ title: string; columns: Array<{ key: string; label: string; align?: 'left' | 'right' }>; rows: Array<Record<string, string | number | null>> }>;
  rowCount: number;
}

interface Schedule {
  id: string;
  reportKey: string;
  reportName: string;
  format: string;
  schedule: string;
  recipients: string[];
  isActive: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
}

function apiOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall through to local defaults.
    }
  }
  if (typeof window !== 'undefined' && window.location.port === '3000') {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

async function downloadExport(downloadUrl: string, fileName: string) {
  const response = await fetch(`${apiOrigin()}${downloadUrl}`, { credentials: 'include', cache: 'no-store' });
  if (!response.ok) throw new Error('The export could not be downloaded.');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function Reports() {
  const searchParams = useSearchParams();
  const rawReport = searchParams.get('report');
  const reportKey: ReportKey = (REPORT_KEYS as readonly string[]).includes(rawReport ?? '') ? (rawReport as ReportKey) : 'executive';
  const queryClient = useQueryClient();

  const [from, setFrom] = useState(daysAgoUtc(29));
  const [to, setTo] = useState(todayUtc());
  const [appliedFrom, setAppliedFrom] = useState(from);
  const [appliedTo, setAppliedTo] = useState(to);
  const [scheduleDialog, setScheduleDialog] = useState(false);
  const [scheduleAction, setScheduleAction] = useState<Schedule | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);

  const reportQuery = useQuery({
    queryKey: ['reports', 'data', reportKey, appliedFrom, appliedTo],
    queryFn: () => apiRequest<ReportResult>(`/reports/${reportKey}?from=${appliedFrom}&to=${appliedTo}`),
    placeholderData: (previous) => previous,
  });
  const schedulesQuery = useQuery({
    queryKey: ['reports', 'schedules'],
    queryFn: () => apiRequest<Schedule[]>('/reports/schedules?pageSize=20'),
  });

  const createSchedule = useMutation({
    mutationFn: (body: Record<string, unknown>) => apiRequest('/reports/schedules', { method: 'POST', body }),
    onSuccess: () => {
      toast.success('Report schedule created');
      void queryClient.invalidateQueries({ queryKey: ['reports', 'schedules'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });
  const toggleSchedule = useMutation({
    mutationFn: (input: { id: string; isActive: boolean; reason: string }) =>
      apiRequest(`/reports/schedules/${input.id}`, { method: 'PATCH', body: { isActive: input.isActive, reason: input.reason } }),
    onSuccess: () => {
      toast.success('Schedule updated');
      void queryClient.invalidateQueries({ queryKey: ['reports', 'schedules'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });

  async function exportReport(format: 'csv' | 'pdf') {
    setExporting(format);
    try {
      const created = await apiRequest<{ fileName: string; downloadUrl: string; rowCount: number }>(`/reports/${reportKey}/export`, {
        method: 'POST',
        body: { format, from: appliedFrom, to: appliedTo },
      });
      await downloadExport(created.downloadUrl, created.fileName);
      toast.success(`Exported ${created.rowCount} row(s) as ${format.toUpperCase()}`);
      void queryClient.invalidateQueries({ queryKey: ['reports', 'exports'] });
    } catch (caught) {
      toast.error(describeApiError(caught));
    } finally {
      setExporting(null);
    }
  }

  const report = reportQuery.data;
  const tabs = REPORT_KEYS.map((key) => ({
    key,
    label: REPORT_LABELS[key],
    href: `/platform/reports?report=${key}`,
  }));

  function kpiValue(kpi: ReportKpi): string {
    if (kpi.format === 'number') return formatNumber(Number(kpi.value));
    if (kpi.format === 'minor' || kpi.format === 'currency') return opsMoney(kpi.value);
    if (kpi.format === 'percent') return formatPercent(Number(kpi.value));
    return String(kpi.value);
  }

  const scheduleColumns: DataTableColumn<Schedule>[] = [
    { key: 'reportName', header: 'Report' },
    { key: 'schedule', header: 'Schedule' },
    { key: 'format', header: 'Format', render: (row) => row.format.toUpperCase() },
    { key: 'recipients', header: 'Recipients', render: (row) => row.recipients.join(', ') },
    { key: 'isActive', header: 'Status', render: (row) => <OperationsStatusBadge status={row.isActive ? 'active' : 'disabled'} /> },
    { key: 'nextRunAt', header: 'Next run', render: (row) => when(row.nextRunAt) },
    { key: 'lastRunAt', header: 'Last run', render: (row) => when(row.lastRunAt) },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <button type="button" className="console-btn console-btn-secondary" aria-label={`${row.isActive ? 'Pause' : 'Resume'} ${row.reportName} schedule`} onClick={() => setScheduleAction(row)}>
          {row.isActive ? 'Pause' : 'Resume'}
        </button>
      ),
    },
  ];

  return (
    <div className="console-page">
      <PageHead
        eyebrow="Platform · Reports & BI"
        title="Reports"
        subtitle={report ? report.description : 'Executive, finance, people, content and engagement reports with CSV and PDF export.'}
        actions={
          <>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => setScheduleDialog(true)}>
              <CalendarDays size={14} aria-hidden="true" /> Schedule email
            </button>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void exportReport('csv')} disabled={exporting !== null || !report}>
              <Download size={14} aria-hidden="true" /> {exporting === 'csv' ? 'Exporting…' : 'Export CSV'}
            </button>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void exportReport('pdf')} disabled={exporting !== null || !report}>
              <FileText size={14} aria-hidden="true" /> {exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}
            </button>
            <button type="button" className="console-btn console-btn-secondary" onClick={() => void reportQuery.refetch()}>
              <RefreshCw size={14} aria-hidden="true" /> Refresh
            </button>
          </>
        }
      />

      <nav className="ops-report-tabs" aria-label="Reports">
        {tabs.map((tab) => (
          <Link key={tab.key} href={tab.href} className={tab.key === reportKey ? 'is-active' : ''} aria-current={tab.key === reportKey ? 'page' : undefined}>
            {tab.label}
          </Link>
        ))}
      </nav>

      <div className="ct-card" style={{ marginBottom: 16 }}>
        <div className="ops-toolbar">
          <label className="ct-field">
            <span>From</span>
            <input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label className="ct-field">
            <span>To</span>
            <input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
          </label>
          <button
            type="button"
            className="console-btn console-btn-primary"
            onClick={() => {
              setAppliedFrom(from);
              setAppliedTo(to);
            }}
          >
            Apply range
          </button>
          <button
            type="button"
            className="console-btn console-btn-secondary"
            onClick={() => {
              const nextFrom = daysAgoUtc(29);
              const nextTo = todayUtc();
              setFrom(nextFrom);
              setTo(nextTo);
              setAppliedFrom(nextFrom);
              setAppliedTo(nextTo);
            }}
          >
            Last 30 days
          </button>
          {report ? <span className="ops-chip">Viewing {report.range.from} to {report.range.to}</span> : null}
        </div>
      </div>

      {reportQuery.isLoading ? <OverviewLoading label="Building report…" /> : null}
      {reportQuery.isError && !report ? <OverviewError message={describeApiError(reportQuery.error)} onRetry={() => void reportQuery.refetch()} /> : null}
      {reportQuery.isError && report ? <p className="ov-inline-error" role="alert">{describeApiError(reportQuery.error)}</p> : null}

      {report ? (
        <>
          <div className="ops-kpi-grid">
            {report.kpis.map((kpi) => (
              <PeopleKpi key={kpi.label} label={kpi.label} value={kpiValue(kpi)} hint={kpi.hint} color="#4f46e5" />
            ))}
          </div>

          <div className="ops-chart-grid">
            {report.charts.map((chart) => {
              const labels = chart.labels;
              const values = chart.series[0]?.data ?? [];
              if (chart.type === 'line') return <MiniColumnChart key={chart.title} title={chart.title} labels={labels} values={values} color="#1b57d0" />;
              if (chart.type === 'donut') return <MiniBarChart key={chart.title} title={chart.title} labels={labels} values={values} color="#6d3ee8" />;
              return <MiniBarChart key={chart.title} title={chart.title} labels={labels} values={values} color="#0891b2" />;
            })}
          </div>

          {report.tables.map((table) => (
            <ContentCard key={table.title} title={table.title} subtitle={`${table.rows.length} row(s) in this table.`}>
              <DataTable
                columns={table.columns.map((column) => ({
                  key: column.key,
                  header: column.label,
                  align: column.align === 'right' ? 'right' : 'left',
                  render: (row: Record<string, string | number | null>) => {
                    const value = row[column.key];
                    if (value === null || value === undefined || value === '') return '—';
                    return String(value);
                  },
                }))}
                rows={table.rows}
                rowKey={(_, index) => `${table.title}-${index}`}
                emptyTitle="No rows in this table"
                emptyDescription="No data was recorded for the selected range."
              />
            </ContentCard>
          ))}
        </>
      ) : null}

      <ContentCard title="Scheduled report emails" subtitle="Due schedules send from the worker with the local brand mark embedded.">
        <DataTable
          columns={scheduleColumns}
          rows={schedulesQuery.data ?? []}
          rowKey={(row) => row.id}
          loading={schedulesQuery.isLoading}
          error={schedulesQuery.isError ? describeApiError(schedulesQuery.error) : null}
          onRetry={() => void schedulesQuery.refetch()}
          emptyTitle="No scheduled emails"
          emptyDescription="Use Schedule email to send a report regularly."
        />
      </ContentCard>

      <FormDialog
        open={scheduleDialog}
        title={`Schedule ${REPORT_LABELS[reportKey]} report`}
        description="The worker sends the email on schedule with a link to this report."
        confirmLabel="Create schedule"
        onClose={() => setScheduleDialog(false)}
        onSubmit={async (form) => {
          const recipients = String(form.get('recipients') ?? '')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
          await createSchedule.mutateAsync({
            reportKey,
            format: String(form.get('format') ?? 'csv'),
            schedule: String(form.get('schedule') ?? 'weekly'),
            recipients,
            params: { from: appliedFrom, to: appliedTo },
            reason: String(form.get('reason') ?? '').trim(),
          });
        }}
      >
        <label className="pp-field">
          <span>Recipients (comma separated emails)</span>
          <input name="recipients" required placeholder="ops@vocalhive.local" />
        </label>
        <div className="ops-form-grid">
          <label className="pp-field">
            <span>Format</span>
            <select name="format" defaultValue="csv">
              <option value="csv">CSV</option>
              <option value="pdf">PDF</option>
            </select>
          </label>
          <label className="pp-field">
            <span>Schedule</span>
            <select name="schedule" defaultValue="weekly">
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </label>
        </div>
        <label className="pp-field">
          <span>Reason</span>
          <input name="reason" required minLength={2} placeholder="Who needs this report and why" />
        </label>
      </FormDialog>

      <ActionDialog
        open={scheduleAction !== null}
        title={scheduleAction ? `${scheduleAction.isActive ? 'Pause' : 'Resume'} ${scheduleAction.reportName}` : ''}
        description={scheduleAction?.isActive ? 'Paused schedules do not send email.' : 'The schedule sends email again from the next run time.'}
        confirmLabel={scheduleAction?.isActive ? 'Pause schedule' : 'Resume schedule'}
        onClose={() => setScheduleAction(null)}
        onConfirm={async ({ reason }) => {
          if (!scheduleAction) return;
          await toggleSchedule.mutateAsync({ id: scheduleAction.id, isActive: !scheduleAction.isActive, reason: reason ?? 'Schedule updated' });
        }}
      />
    </div>
  );
}
