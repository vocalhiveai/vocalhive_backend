'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, ExportButton, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { PeopleKpi } from '@/components/people/PeopleUi';
import { ContentCard, money, when } from '@/components/content/ContentUi';
import { formatNumber, formatPercent } from '@/components/overview/format';
import { MiniBarChart, MiniColumnChart } from './OperationsUi';

interface FailedPayment {
  id: string;
  createdAt: string | null;
  userName: string;
  userEmail: string | null;
  planName: string;
  amountMinor: string;
  reason: string;
}

interface Analytics {
  range: { days: number };
  kpis: {
    activeSubscribers: number;
    mrrMinor: string;
    arpuMinor: string;
    churnPercent: number;
    upgrades: number;
    downgrades: number;
    failedPayments: number;
  };
  charts: {
    mrrGrowth: { labels: string[]; series: Array<{ name: string; data: number[] }> };
    churnTrend: { labels: string[]; series: Array<{ name: string; data: number[] }> };
    planMix: { labels: string[]; series: Array<{ name: string; data: number[] }> };
    cohortRevenue: { labels: string[]; series: Array<{ name: string; data: number[] }> };
  };
  tables: { failedPayments: FailedPayment[] };
}

export default function SubscriptionAnalytics({ embedded = false }: { embedded?: boolean }) {
  const [days, setDays] = useState(90);
  const query = useQuery({
    queryKey: ['operations', 'subscription-analytics', days],
    queryFn: () => apiRequest<Analytics>(`/operations/subscriptions/analytics?days=${days}`),
  });

  const failedColumns: DataTableColumn<FailedPayment>[] = [
    { key: 'createdAt', header: 'Time', render: (row) => when(row.createdAt) },
    {
      key: 'userName',
      header: 'User',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.userName}</strong>
          <small>{row.userEmail ?? '—'}</small>
        </span>
      ),
    },
    { key: 'planName', header: 'Plan' },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => money(row.amountMinor) },
    { key: 'reason', header: 'Failure reason' },
  ];

  if (query.isLoading) return <OverviewLoading label="Loading subscription analytics…" />;
  if (query.isError || !query.data) {
    return <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />;
  }
  const data = query.data;
  const chart = (item: { labels: string[]; series: Array<{ data: number[] }> }) => ({
    labels: item.labels,
    values: item.series[0]?.data ?? [],
  });

  return (
    <div className="ops-inline-form">
      {!embedded ? (
        <PageHead
          eyebrow="Operations · Subscriptions"
          title="Subscription analytics"
          subtitle="MRR growth, churn, plan mix, cohort revenue and failed payments."
          actions={
            <>
              <select
                className="console-select"
                aria-label="Analytics range"
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
              >
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
                <option value={180}>Last 180 days</option>
              </select>
              <button type="button" className="console-btn console-btn-secondary" onClick={() => void query.refetch()}>
                <RefreshCw size={14} aria-hidden="true" /> Refresh
              </button>
            </>
          }
        />
      ) : (
        <div className="ops-toolbar">
          <label className="ct-field">
            <span>Range</span>
            <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
              <option value={180}>Last 180 days</option>
            </select>
          </label>
          <button type="button" className="console-btn console-btn-secondary" onClick={() => void query.refetch()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        </div>
      )}

      <div className="ops-kpi-grid">
        <PeopleKpi label="Active subscribers" value={formatNumber(data.kpis.activeSubscribers)} color="#0891b2" />
        <PeopleKpi label="MRR" value={money(data.kpis.mrrMinor)} color="#0b815a" />
        <PeopleKpi label="ARPU" value={money(data.kpis.arpuMinor)} color="#4f46e5" />
        <PeopleKpi label="Churn" value={formatPercent(data.kpis.churnPercent)} hint="Last 30 days" color="#ec4899" />
        <PeopleKpi label="Upgrades / downgrades" value={`${formatNumber(data.kpis.upgrades)} / ${formatNumber(data.kpis.downgrades)}`} color="#ff7a00" />
      </div>

      <div className="ops-chart-grid">
        <MiniBarChart title="MRR growth by month" {...chart(data.charts.mrrGrowth)} color="#0891b2" />
        <MiniColumnChart title="Churn trend" {...chart(data.charts.churnTrend)} color="#ec4899" />
        <MiniBarChart title="Plan mix" {...chart(data.charts.planMix)} color="#4f46e5" />
        <MiniBarChart title="Cohort revenue" {...chart(data.charts.cohortRevenue)} color="#0b815a" />
      </div>

      <ContentCard
        title="Failed payments"
        subtitle={`${data.kpis.failedPayments} failed payment event(s) in the selected range.`}
        actions={
          <ExportButton
            filename={`failed-payments-${days}d`}
            rows={data.tables.failedPayments.map((row) => ({
              time: row.createdAt ?? '',
              user: row.userName,
              email: row.userEmail ?? '',
              plan: row.planName,
              amountMinor: row.amountMinor,
              reason: row.reason,
            }))}
            columns={[
              { key: 'time', header: 'Time' },
              { key: 'user', header: 'User' },
              { key: 'email', header: 'Email' },
              { key: 'plan', header: 'Plan' },
              { key: 'amountMinor', header: 'Amount (minor)' },
              { key: 'reason', header: 'Reason' },
            ]}
          />
        }
      >
        <DataTable
          columns={failedColumns}
          rows={data.tables.failedPayments}
          rowKey={(row) => row.id}
          emptyTitle="No failed payments"
          emptyDescription="No failed subscription payments were recorded in this range."
        />
      </ContentCard>
    </div>
  );
}

