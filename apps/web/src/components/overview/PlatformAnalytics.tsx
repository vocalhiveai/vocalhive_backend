'use client';

import { useState, type CSSProperties, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import type { AnalyticsOverview, TopCreator, TopTrack } from '@/lib/contracts';
import { DataTable, ExportButton, type DataTableColumn } from '@/components/data';
import { BarList, ChartCard, ChartLegend, LineChart, RetentionHeatmap } from './charts';
import { OverviewError, OverviewLoading, PageHead, StatusBadge } from './OverviewState';
import { daysAgoUtc, formatCurrencyAxis, formatDay, formatKpiValue, formatMinor, formatNumber, todayUtc } from './format';

interface AppliedRange {
  from: string;
  to: string;
  compare: boolean;
}

const PRESETS = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
] as const;

const EXPORT_COLUMNS = [
  { key: 'metric', header: 'Metric' },
  { key: 'value', header: 'Value' },
  { key: 'delta', header: 'Delta vs previous period (%)' },
];

export default function PlatformAnalytics() {
  const [from, setFrom] = useState(() => daysAgoUtc(29));
  const [to, setTo] = useState(() => todayUtc());
  const [compare, setCompare] = useState(true);
  const [applied, setApplied] = useState<AppliedRange>(() => ({ from: daysAgoUtc(29), to: todayUtc(), compare: true }));
  const [formError, setFormError] = useState<string | null>(null);

  const params = new URLSearchParams({ from: applied.from, to: applied.to, compare: String(applied.compare) });
  const query = useQuery({
    queryKey: ['overview', 'analytics', applied],
    queryFn: () => apiRequest<AnalyticsOverview>(`/overview/analytics?${params.toString()}`),
    placeholderData: (previous) => previous,
  });

  function applyForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!from || !to) {
      setFormError('Choose a start date and an end date.');
      return;
    }
    if (from > to) {
      setFormError('The start date must be on or before the end date.');
      return;
    }
    setFormError(null);
    setApplied({ from, to, compare });
  }

  function applyPreset(days: number) {
    const nextFrom = daysAgoUtc(days - 1);
    const nextTo = todayUtc();
    setFrom(nextFrom);
    setTo(nextTo);
    setFormError(null);
    setApplied({ from: nextFrom, to: nextTo, compare });
  }

  const data = query.data;
  const isActivePreset = (days: number) => applied.from === daysAgoUtc(days - 1) && applied.to === todayUtc();

  const creatorColumns: DataTableColumn<TopCreator>[] = [
    {
      key: 'displayName',
      header: 'Creator',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.displayName}</strong>
          <small>@{row.handle}</small>
        </span>
      ),
    },
    { key: 'creatorType', header: 'Type', width: '110px' },
    { key: 'followers', header: 'Followers', width: '110px', align: 'right', render: (row) => formatNumber(row.followers) },
    {
      key: 'totalEarningsMinor',
      header: 'Earnings',
      width: '150px',
      align: 'right',
      render: (row) => formatMinor(row.totalEarningsMinor, row.currency),
    },
    {
      key: 'status',
      header: 'Status',
      width: '110px',
      render: (row) => <StatusBadge tone={row.status === 'verified' ? 'success' : row.status === 'pending' ? 'warning' : 'neutral'}>{row.status}</StatusBadge>,
    },
  ];

  const trackColumns: DataTableColumn<TopTrack>[] = [
    {
      key: 'title',
      header: 'Track',
      render: (row) => <strong>{row.title}</strong>,
    },
    { key: 'artistName', header: 'Artist', render: (row) => row.artistName ?? '—' },
    { key: 'streamCount', header: 'Streams', width: '120px', align: 'right', render: (row) => formatNumber(row.streamCount) },
    {
      key: 'status',
      header: 'Status',
      width: '110px',
      render: (row) => <StatusBadge tone={row.status === 'published' ? 'success' : 'neutral'}>{row.status}</StatusBadge>,
    },
  ];

  return (
    <div className="console-page" style={{ '--module-accent': '#2f5be0' } as CSSProperties}>
      <PageHead
        title="Platform Analytics"
        subtitle="Growth, engagement, retention, geography and feature usage for a chosen date range."
        actions={
          <>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {query.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <ExportButton
              filename={data ? `platform-analytics-${data.range.from}-${data.range.to}.csv` : 'platform-analytics.csv'}
              columns={EXPORT_COLUMNS}
              rows={(data?.kpis ?? []).map((kpi) => ({
                metric: kpi.label,
                value: kpi.value === null ? '' : kpi.value,
                delta: kpi.deltaPercent === null ? '' : kpi.deltaPercent,
              }))}
              disabled={!data}
            />
          </>
        }
      />

      <form className="ov-range-bar" onSubmit={applyForm} aria-label="Analytics date range">
        <div className="ov-range-presets" role="group" aria-label="Quick date ranges">
          {PRESETS.map((preset) => (
            <button
              key={preset.days}
              type="button"
              className={`ov-chip-btn ${isActivePreset(preset.days) ? 'is-active' : ''}`}
              onClick={() => applyPreset(preset.days)}
              aria-pressed={isActivePreset(preset.days)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <label className="ov-field">
          <span>From</span>
          <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="ov-field">
          <span>To</span>
          <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </label>
        <label className="ov-check">
          <input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} />
          <span>Compare with previous period</span>
        </label>
        <button type="submit" className="console-btn console-btn-primary">
          Apply range
        </button>
        {formError ? (
          <span className="ov-form-error" role="alert">
            {formError}
          </span>
        ) : null}
      </form>

      {query.isLoading && !data ? (
        <OverviewLoading label="Loading platform analytics…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : !data ? null : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh analytics: {describeApiError(query.error)}
            </div>
          ) : null}
          <section className="ov-kpi-grid ov-kpi-grid-small" aria-label="Analytics indicators">
            {data.kpis.map((kpi) => (
              <div key={kpi.key} className="ov-kpi-card ov-kpi-static">
                <span className="ov-kpi-label">{kpi.label}</span>
                <strong className="ov-kpi-value">{formatKpiValue(kpi.value, kpi.format)}</strong>
                {data.range.compare && kpi.deltaPercent !== null ? (
                  <span className={`ov-delta ${kpi.deltaPercent === 0 ? 'ov-delta-flat' : kpi.deltaPercent > 0 ? 'ov-delta-up' : 'ov-delta-down'}`}>
                    {kpi.deltaPercent > 0 ? <TrendingUp size={12} aria-hidden="true" /> : kpi.deltaPercent < 0 ? <TrendingDown size={12} aria-hidden="true" /> : null}
                    {kpi.deltaPercent > 0 ? '+' : ''}
                    {kpi.deltaPercent}% vs previous
                  </span>
                ) : (
                  <span className="ov-kpi-note">No comparison</span>
                )}
              </div>
            ))}
          </section>

          <section className="ov-grid-2">
            <ChartCard title="Signups and active users" subtitle={`${formatDay(data.range.from)} – ${formatDay(data.range.to)}`}>
              <ChartLegend
                items={[
                  { name: 'Signups', color: '#2f5be0' },
                  { name: 'Active users', color: '#ff7a00' },
                  ...(data.range.compare
                    ? [
                        { name: 'Previous signups', color: '#8ea4d4', dashed: true },
                        { name: 'Previous active', color: '#f0a868', dashed: true },
                      ]
                    : []),
                ]}
              />
              <LineChart
                labels={data.signupSeries.map((point) => formatDay(point.date))}
                series={[
                  { name: 'Signups', color: '#2f5be0', values: data.signupSeries.map((point) => point.signups) },
                  { name: 'Active users', color: '#ff7a00', values: data.signupSeries.map((point) => point.activeUsers) },
                  ...(data.range.compare
                    ? [
                        { name: 'Previous signups', color: '#8ea4d4', values: data.signupSeries.map((point) => point.previousSignups), dashed: true },
                        { name: 'Previous active', color: '#f0a868', values: data.signupSeries.map((point) => point.previousActiveUsers), dashed: true },
                      ]
                    : []),
                ]}
                valueFormatter={formatNumber}
                axisFormatter={(value) => formatNumber(value)}
                ariaLabel="Signups and active users over the selected range"
              />
            </ChartCard>

            <ChartCard title="Revenue trend" subtitle="Net platform revenue in NGN">
              <ChartLegend
                items={[
                  { name: 'Net revenue', color: '#0b815a' },
                  ...(data.range.compare ? [{ name: 'Previous period', color: '#8ea4d4', dashed: true }] : []),
                ]}
              />
              <LineChart
                area
                labels={data.revenueTrend.map((point) => formatDay(point.date))}
                series={[
                  { name: 'Net revenue', color: '#0b815a', values: data.revenueTrend.map((point) => point.revenueMinor) },
                  ...(data.range.compare
                    ? [{ name: 'Previous period', color: '#8ea4d4', values: data.revenueTrend.map((point) => point.previousRevenueMinor), dashed: true }]
                    : []),
                ]}
                valueFormatter={(value) => formatMinor(value, 'NGN')}
                axisFormatter={formatCurrencyAxis}
                ariaLabel="Revenue trend over the selected range"
              />
            </ChartCard>
          </section>

          <ChartCard title="Retention cohorts" subtitle="Weekly signup cohorts and return rate after 1, 7, 14 and 30 days">
            <RetentionHeatmap
              columns={['D1', 'D7', 'D14', 'D30']}
              rows={data.retentionCohorts.map((cohort) => ({
                label: formatDay(cohort.cohort),
                size: cohort.size,
                values: [cohort.d1, cohort.d7, cohort.d14, cohort.d30],
              }))}
            />
          </ChartCard>

          <section className="ov-grid-3">
            <ChartCard title="Top regions" subtitle="Users by country profile">
              <BarList
                items={data.topRegions.map((region, _index, all) => {
                  const total = all.reduce((sum, item) => sum + item.users, 0);
                  return {
                    label: region.country,
                    value: region.users,
                    meta: total > 0 ? `${Math.round((region.users / total) * 100)}%` : undefined,
                  };
                })}
                formatValue={(value) => formatNumber(value)}
                emptyText="No user regions recorded yet."
              />
            </ChartCard>
            <ChartCard title="Device split" subtitle="Activity events by device">
              <BarList
                items={data.deviceSplit.map((slice, _index, all) => {
                  const total = all.reduce((sum, item) => sum + item.events, 0);
                  return {
                    label: slice.device === 'unknown' ? 'Not recorded' : slice.device,
                    value: slice.events,
                    meta: total > 0 ? `${Math.round((slice.events / total) * 100)}%` : undefined,
                  };
                })}
                formatValue={(value) => formatNumber(value)}
                emptyText="No device data in this range."
              />
            </ChartCard>
            <ChartCard title="Feature usage" subtitle="Activity counts in the selected range">
              <BarList
                items={data.featureUsage.map((feature) => ({ label: feature.label, value: feature.events }))}
                formatValue={(value) => formatNumber(value)}
                emptyText="No feature activity in this range."
              />
            </ChartCard>
          </section>

          <section className="ov-grid-2">
            <ChartCard title="Top creators" subtitle="Ranked by total earnings">
              <DataTable
                columns={creatorColumns}
                rows={data.topCreators}
                rowKey={(row) => row.id}
                density="compact"
                caption="Top creators by earnings"
                emptyTitle="No creators yet"
                emptyDescription="Creators appear here after they create a profile."
              />
            </ChartCard>
            <ChartCard title="Top tracks" subtitle="Ranked by stream count">
              <DataTable
                columns={trackColumns}
                rows={data.topTracks}
                rowKey={(row) => row.id}
                density="compact"
                caption="Top tracks by streams"
                emptyTitle="No tracks yet"
                emptyDescription="Published tracks appear here with their stream counts."
              />
            </ChartCard>
          </section>
        </>
      )}
    </div>
  );
}
