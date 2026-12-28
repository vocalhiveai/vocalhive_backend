'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  Bell,
  Clock,
  Coins,
  FileText,
  Gift,
  MicVocal,
  Radio,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import type { ActivityItem, DashboardOverview, KpiCard } from '@/lib/contracts';
import { DataTable, type DataTableColumn } from '@/components/data';
import { ChartCard, ChartLegend, LineChart, Sparkline } from './charts';
import { OverviewError, OverviewLoading, PageHead, SEVERITY_TONE, StatusBadge } from './OverviewState';
import { activityTypeLabel, formatCurrencyAxis, formatDay, formatKpiValue, formatMinor, formatNumber, formatTime } from './format';

const KPI_ICONS: Record<string, LucideIcon> = {
  total_users: Users,
  platform_revenue: Wallet,
  financial_transactions: ArrowLeftRight,
  active_creators: MicVocal,
  livestreams_live: Radio,
  coin_wallet_balance: Coins,
  studio_generations: Sparkles,
  pending_withdrawals: Clock,
};

const KPI_COLORS = ['#2f5be0', '#0b815a', '#6d3ee8', '#ff7a00', '#ec4899', '#d97706', '#0891b2', '#4f46e5'];

const QUICK_ACTIONS: Array<{ label: string; href: string; icon: LucideIcon; hint: string }> = [
  { label: 'Add Admin', href: '/people/admins', icon: UserCog, hint: 'Invite a staff account' },
  { label: 'Create Gift', href: '/engagement/gifts', icon: Gift, hint: 'Add a gift to the catalogue' },
  { label: 'Send Notification', href: '/operations/notifications', icon: Bell, hint: 'Compose a campaign' },
  { label: 'New Contest', href: '/engagement/vr-contests', icon: Trophy, hint: 'Create a VR contest' },
  { label: 'Financial Reports', href: '/platform/reports?report=financial', icon: FileText, hint: 'Open the financial report' },
  { label: 'AI Providers', href: '/content/vocal-studio/ai-providers', icon: Sparkles, hint: 'Manage Studio providers' },
];

function deltaTone(value: number | null): 'up' | 'down' | 'flat' {
  if (value === null || value === 0) return 'flat';
  return value > 0 ? 'up' : 'down';
}

function KpiTile({ kpi, index }: { kpi: KpiCard; index: number }) {
  const Icon = KPI_ICONS[kpi.key] ?? Activity;
  const color = KPI_COLORS[index % KPI_COLORS.length];
  const tone = deltaTone(kpi.deltaPercent);
  const displayValue = formatKpiValue(kpi.value, kpi.format, kpi.currency);
  return (
    <Link
      href={kpi.href}
      className="ov-kpi-card"
      style={{ '--kpi-color': color } as CSSProperties}
      aria-label={`${kpi.label}: ${displayValue}. Open ${kpi.label}.`}
    >
      <div className="ov-kpi-top">
        <span className="ov-kpi-icon" aria-hidden="true">
          <Icon size={17} />
        </span>
        <ArrowRight size={15} className="ov-kpi-arrow" aria-hidden="true" />
      </div>
      <span className="ov-kpi-label">{kpi.label}</span>
      <strong className="ov-kpi-value">{displayValue}</strong>
      <div className="ov-kpi-meta">
        {kpi.deltaPercent !== null ? (
          <span className={`ov-delta ov-delta-${tone}`} title={kpi.deltaLabel}>
            {tone === 'up' ? <TrendingUp size={12} aria-hidden="true" /> : tone === 'down' ? <TrendingDown size={12} aria-hidden="true" /> : null}
            {kpi.deltaPercent > 0 ? '+' : ''}
            {kpi.deltaPercent}%
          </span>
        ) : (
          <span className="ov-kpi-note">{kpi.deltaLabel}</span>
        )}
      </div>
      <Sparkline values={kpi.trend} color={color} label={`${kpi.label} trend, last 14 days`} />
    </Link>
  );
}

export default function DashboardOverview() {
  const query = useQuery({
    queryKey: ['overview', 'dashboard'],
    queryFn: () => apiRequest<DashboardOverview>('/overview/dashboard'),
    refetchInterval: 60_000,
  });

  const feedColumns: DataTableColumn<ActivityItem>[] = [
    {
      key: 'createdAt',
      header: 'Time',
      width: '120px',
      render: (row) => <span className="ov-mono">{formatTime(row.createdAt)}</span>,
    },
    {
      key: 'title',
      header: 'Event',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          {row.description ? <small>{row.description}</small> : null}
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      width: '150px',
      render: (row) => activityTypeLabel(row.type),
    },
    {
      key: 'severity',
      header: 'Severity',
      width: '110px',
      render: (row) => <StatusBadge tone={SEVERITY_TONE[row.severity] ?? 'neutral'}>{row.severity}</StatusBadge>,
    },
  ];

  return (
    <div className="console-page" style={{ '--module-accent': '#2f5be0' } as CSSProperties}>
      <PageHead
        title="Dashboard Overview"
        subtitle="Live platform totals, revenue, growth, activity and pending work across VocalHive."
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
            <Link href="/analytics" className="console-btn console-btn-primary">
              Open analytics <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </>
        }
      />

      {query.isLoading ? (
        <OverviewLoading label="Loading dashboard data…" />
      ) : query.isError || !query.data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <section aria-label="Key performance indicators" className="ov-kpi-grid">
            {query.data.kpis.map((kpi, index) => (
              <KpiTile key={kpi.key} kpi={kpi} index={index} />
            ))}
          </section>

          <section className="ov-grid-2" aria-label="Revenue and user growth">
            <ChartCard title="Revenue trend" subtitle="Net platform revenue in NGN · last 30 days">
              <ChartLegend items={[{ name: 'Net revenue', color: '#0b815a' }]} />
              <LineChart
                area
                labels={query.data.revenueSeries.map((point) => formatDay(point.date))}
                series={[{ name: 'Net revenue', color: '#0b815a', values: query.data.revenueSeries.map((point) => point.revenueMinor) }]}
                valueFormatter={(value) => formatMinor(value, 'NGN')}
                axisFormatter={formatCurrencyAxis}
                ariaLabel="Revenue trend for the last 30 days"
              />
            </ChartCard>
            <ChartCard title="User growth" subtitle="Total users, daily active users and new signups · last 30 days">
              <ChartLegend
                items={[
                  { name: 'Total users', color: '#2f5be0' },
                  { name: 'Active users', color: '#ff7a00' },
                  { name: 'Signups', color: '#ec4899' },
                ]}
              />
              <LineChart
                labels={query.data.growthSeries.map((point) => formatDay(point.date))}
                series={[
                  { name: 'Total users', color: '#2f5be0', values: query.data.growthSeries.map((point) => point.totalUsers) },
                  { name: 'Active users', color: '#ff7a00', values: query.data.growthSeries.map((point) => point.activeUsers) },
                  { name: 'Signups', color: '#ec4899', values: query.data.growthSeries.map((point) => point.signups) },
                ]}
                valueFormatter={formatNumber}
                axisFormatter={(value) => formatNumber(value)}
                ariaLabel="User growth for the last 30 days"
              />
            </ChartCard>
          </section>

          <section className="ov-grid-2" aria-label="Activity and attention">
            <ChartCard
              title="Live feed"
              subtitle="Last 10 events on the platform"
              actions={
                <Link href="/activity" className="ov-inline-link">
                  Open activity <ArrowRight size={13} aria-hidden="true" />
                </Link>
              }
            >
              <DataTable
                columns={feedColumns}
                rows={query.data.liveFeed}
                rowKey={(row) => row.id}
                density="compact"
                caption="Latest platform events"
                emptyTitle="No activity yet"
                emptyDescription="Events appear here as users sign up, generate music, send gifts and start livestreams."
              />
            </ChartCard>

            <div className="ov-side-stack">
              <ChartCard title="Pending actions" subtitle="Work that needs a decision">
                <ul className="ov-pending-list">
                  {query.data.pendingActions.map((action) => (
                    <li key={action.key}>
                      <Link href={action.href} className="ov-pending-row">
                        <span>{action.label}</span>
                        <span className={`ov-count-pill ${action.count === 0 ? 'is-zero' : ''}`}>{formatNumber(action.count)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </ChartCard>

              <ChartCard title="Quick actions" subtitle="Shortcuts to common admin tasks">
                <div className="ov-quick-grid">
                  {QUICK_ACTIONS.map((action) => {
                    const Icon = action.icon;
                    return (
                      <Link key={action.label} href={action.href} className="ov-quick-action" title={action.hint}>
                        <span className="ov-quick-icon" aria-hidden="true">
                          <Icon size={16} />
                        </span>
                        <span>
                          <strong>{action.label}</strong>
                          <small>{action.hint}</small>
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </ChartCard>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
