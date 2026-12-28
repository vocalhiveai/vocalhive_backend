'use client';

import { type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BadgeDollarSign, BarChart3, CheckCircle2, RefreshCw, ReceiptText, TrendingUp } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import type { FinanceBillRevenue as FinanceBillRevenueType } from '@/lib/contracts';
import { DataTable, ExportButton, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatMinor, formatNumber } from '@/components/overview/format';
import { PeopleKpi, PeopleTabs, resolveTab } from '@/components/people/PeopleUi';
import { RevenueBars, serviceLabel } from './FinanceUi';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'daily-revenue', label: 'Daily Revenue' },
  { key: 'provider-margins', label: 'Provider Margins' },
] as const;

const DAILY_EXPORT_COLUMNS = [
  { key: 'date', header: 'Date' },
  { key: 'grossMinor', header: 'Gross bill value (minor units)' },
  { key: 'revenueMinor', header: 'Bill revenue (minor units)' },
  { key: 'marginMinor', header: 'Provider margin (minor units)' },
  { key: 'volumeCount', header: 'Volume' },
];

const PROVIDER_EXPORT_COLUMNS = [
  { key: 'provider', header: 'Provider' },
  { key: 'billCount', header: 'Bills' },
  { key: 'grossMinor', header: 'Gross value (minor units)' },
  { key: 'revenueMinor', header: 'Revenue (minor units)' },
  { key: 'marginMinor', header: 'Margin (minor units)' },
  { key: 'successRate', header: 'Success rate' },
];

const SERVICE_EXPORT_COLUMNS = [
  { key: 'service', header: 'Service' },
  { key: 'billCount', header: 'Bills' },
  { key: 'amountMinor', header: 'Bill value (minor units)' },
  { key: 'revenueMinor', header: 'Revenue (minor units)' },
];

export default function FinanceBillRevenue() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));

  const query = useQuery({
    queryKey: ['finance', 'revenue', 'bill-payments'],
    queryFn: () => apiRequest<FinanceBillRevenueType>('/finance/revenue/bill-payments?range=30'),
  });
  const data = query.data;

  const dailyColumns: DataTableColumn<FinanceBillRevenueType['daily'][number]>[] = [
    { key: 'date', header: 'Date', render: (row) => <span className="ov-mono">{row.date}</span> },
    { key: 'grossMinor', header: 'Gross value', align: 'right', render: (row) => formatMinor(Number(row.grossMinor), 'NGN') },
    { key: 'revenueMinor', header: 'Bill revenue', align: 'right', render: (row) => <strong>{formatMinor(Number(row.revenueMinor), 'NGN')}</strong> },
    { key: 'marginMinor', header: 'Provider margin', align: 'right', render: (row) => formatMinor(Number(row.marginMinor), 'NGN') },
    { key: 'volumeCount', header: 'Volume', align: 'right', render: (row) => formatNumber(row.volumeCount) },
  ];

  const providerColumns: DataTableColumn<FinanceBillRevenueType['providerMargins'][number]>[] = [
    {
      key: 'provider',
      header: 'Provider',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.provider}</strong>
          <small>{formatNumber(row.billCount)} bills</small>
        </span>
      ),
    },
    { key: 'grossMinor', header: 'Gross value', align: 'right', render: (row) => formatMinor(Number(row.grossMinor), 'NGN') },
    { key: 'revenueMinor', header: 'Bill revenue', align: 'right', render: (row) => formatMinor(Number(row.revenueMinor), 'NGN') },
    { key: 'marginMinor', header: 'Provider margin', align: 'right', render: (row) => <strong>{formatMinor(Number(row.marginMinor), 'NGN')}</strong> },
    {
      key: 'successRate',
      header: 'Success rate',
      align: 'right',
      render: (row) => `${row.successRate}%`,
    },
  ];

  const serviceColumns: DataTableColumn<FinanceBillRevenueType['topServices'][number]>[] = [
    { key: 'service', header: 'Service', render: (row) => serviceLabel(row.service) },
    { key: 'billCount', header: 'Bills', align: 'right', render: (row) => formatNumber(row.billCount) },
    { key: 'amountMinor', header: 'Bill value', align: 'right', render: (row) => formatMinor(Number(row.amountMinor), 'NGN') },
    { key: 'revenueMinor', header: 'Revenue', align: 'right', render: (row) => <strong>{formatMinor(Number(row.revenueMinor), 'NGN')}</strong> },
  ];

  const exportColumns =
    activeTab === 'daily-revenue' ? DAILY_EXPORT_COLUMNS : activeTab === 'provider-margins' ? PROVIDER_EXPORT_COLUMNS : SERVICE_EXPORT_COLUMNS;
  const exportRows =
    activeTab === 'daily-revenue'
      ? (data?.daily ?? []).map((row) => ({
          date: row.date,
          grossMinor: row.grossMinor,
          revenueMinor: row.revenueMinor,
          marginMinor: row.marginMinor,
          volumeCount: row.volumeCount,
        }))
      : activeTab === 'provider-margins'
        ? (data?.providerMargins ?? []).map((row) => ({
            provider: row.provider,
            billCount: row.billCount,
            grossMinor: row.grossMinor,
            revenueMinor: row.revenueMinor,
            marginMinor: row.marginMinor,
            successRate: row.successRate,
          }))
        : (data?.topServices ?? []).map((row) => ({
            service: serviceLabel(row.service),
            billCount: row.billCount,
            amountMinor: row.amountMinor,
            revenueMinor: row.revenueMinor,
          }));

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Finance · Revenue"
        title="Revenue Dashboard"
        subtitle="Bill payment revenue, provider margins, daily revenue trend and top services for the last 30 days."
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
              filename={`bill-payment-revenue-${activeTab}.csv`}
              columns={exportColumns}
              rows={exportRows}
              disabled={!data}
            />
          </>
        }
      />
      <PeopleTabs basePath="/finance/revenue/bill-payments" tabs={TABS} />

      {query.isLoading && !data ? (
        <OverviewLoading label="Loading bill payment revenue…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh bill payment revenue: {describeApiError(query.error)}
            </div>
          ) : null}

          <section className="ov-kpi-grid" aria-label="Bill payment revenue indicators">
            <PeopleKpi label="Bill revenue (30d)" value={formatMinor(Number(data?.kpis.billRevenueMinor ?? 0), 'NGN')} icon={BadgeDollarSign} color="#0b815a" />
            <PeopleKpi label="Provider margin (30d)" value={formatMinor(Number(data?.kpis.providerMarginMinor ?? 0), 'NGN')} icon={TrendingUp} color="#2f5be0" />
            <PeopleKpi label="Volume (30d)" value={formatNumber(data?.kpis.volumeCount ?? 0)} hint="Successful bills" icon={ReceiptText} color="#6d3ee8" />
            <PeopleKpi label="Success rate" value={`${data?.kpis.successRate ?? 0}%`} hint="All bills in 30d" icon={CheckCircle2} color="#d97706" />
            <PeopleKpi label="Gross bill value (30d)" value={formatMinor(Number(data?.kpis.grossValueMinor ?? 0), 'NGN')} hint="Successful bills" icon={BarChart3} color="#ec4899" />
          </section>

          {activeTab === 'overview' && data ? (
            <>
              <section className="pp-card">
                <div className="pp-card-head">
                  <div>
                    <h2>Daily bill revenue</h2>
                    <p>Net bill revenue per day for the last 30 days.</p>
                  </div>
                </div>
                <RevenueBars
                  blue
                  items={data.daily.map((row) => ({
                    label: row.date.slice(5),
                    value: row.revenueMinor,
                    display: formatMinor(Number(row.revenueMinor), 'NGN'),
                  }))}
                />
              </section>

              <div className="ff-split">
                <section className="pp-card">
                  <div className="pp-card-head">
                    <div>
                      <h2>Provider margins</h2>
                      <p>Revenue and margin by payment provider.</p>
                    </div>
                  </div>
                  <DataTable
                    columns={providerColumns}
                    rows={data.providerMargins}
                    rowKey={(row) => row.provider}
                    caption="Provider margins"
                    emptyTitle="No provider margins"
                    emptyDescription="Bill payment provider margins appear when bills are paid."
                  />
                </section>

                <section className="pp-card">
                  <div className="pp-card-head">
                    <div>
                      <h2>Top services</h2>
                      <p>Bill services by revenue in the last 30 days.</p>
                    </div>
                  </div>
                  <DataTable
                    columns={serviceColumns}
                    rows={data.topServices}
                    rowKey={(row) => row.service}
                    caption="Top bill services"
                    emptyTitle="No service revenue"
                    emptyDescription="Service revenue appears when bills are paid."
                  />
                </section>
              </div>
            </>
          ) : null}

          {activeTab === 'daily-revenue' ? (
            <div className="pp-card">
              <div className="pp-card-head">
                <div>
                  <h2>Daily revenue</h2>
                  <p>Successful bill payments grouped by day. Margin is 60% of bill revenue.</p>
                </div>
              </div>
              <DataTable
                columns={dailyColumns}
                rows={data?.daily ?? []}
                rowKey={(row) => row.date}
                caption="Daily bill payment revenue"
                emptyTitle="No daily revenue"
                emptyDescription="Daily revenue appears when bills are paid."
              />
            </div>
          ) : null}

          {activeTab === 'provider-margins' ? (
            <div className="pp-card">
              <div className="pp-card-head">
                <div>
                  <h2>Provider margins</h2>
                  <p>Bill count, gross value, revenue, margin and success rate by provider.</p>
                </div>
              </div>
              <DataTable
                columns={providerColumns}
                rows={data?.providerMargins ?? []}
                rowKey={(row) => row.provider}
                caption="Bill payment provider margins"
                emptyTitle="No provider margins"
                emptyDescription="Provider margins appear when bills are paid."
              />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
