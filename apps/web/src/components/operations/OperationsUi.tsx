'use client';

import Link from 'next/link';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiList, apiRequest, describeApiError, type ListMeta } from '@/lib/api-client';
import { StatusBadge, type BadgeTone } from '@/components/overview/OverviewState';
import { formatDateTime, formatMinor, formatNumber } from '@/components/overview/format';

export const OPS_STATUS_TONE: Record<string, BadgeTone> = {
  published: 'success',
  active: 'success',
  sent: 'success',
  delivered: 'success',
  resolved: 'success',
  paid: 'success',
  in_app: 'info',
  scheduled: 'info',
  draft: 'neutral',
  archived: 'neutral',
  disabled: 'neutral',
  cancelled: 'neutral',
  expired: 'neutral',
  failed: 'danger',
  urgent: 'danger',
  high: 'warning',
  normal: 'info',
  low: 'neutral',
  open: 'warning',
  pending: 'warning',
  under_review: 'info',
  escalated: 'danger',
  closed: 'neutral',
};

export function OperationsStatusBadge({ status }: { status: string }) {
  return <StatusBadge tone={OPS_STATUS_TONE[status] ?? 'neutral'}>{status.replace(/_/g, ' ')}</StatusBadge>;
}

export function opsMoney(value: string | number | null | undefined, currency = 'NGN'): string {
  if (value === null || value === undefined) return '—';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  if (currency === 'VCOIN') return `${formatNumber(amount)} V-Coins`;
  return formatMinor(amount, currency === 'NGN' ? 'NGN' : currency);
}

export function ageLabel(hours: number | undefined): string {
  if (!hours || hours < 1) return 'Just now';
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export function useOperationsList<T>(
  path: string,
  options: {
    page?: number;
    pageSize?: number;
    search?: string;
    filters?: Record<string, string | number | boolean | undefined | null>;
    enabled?: boolean;
  } = {},
) {
  return useQuery({
    queryKey: ['operations', path, options.page, options.pageSize, options.search ?? '', options.filters ?? {}],
    queryFn: () =>
      apiList<T>(path, {
        page: options.page,
        pageSize: options.pageSize,
        search: options.search || undefined,
        filters: options.filters,
      }),
    enabled: options.enabled ?? true,
    placeholderData: (previous) => previous,
  });
}

export function useOperationsAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { url: string; method?: 'POST' | 'PATCH'; body: Record<string, unknown>; stepUpToken?: string }) =>
      apiRequest(payload.url, { method: payload.method ?? 'POST', body: payload.body, stepUpToken: payload.stepUpToken }),
    onSuccess: () => {
      toast.success('Saved');
      void queryClient.invalidateQueries({ queryKey: ['operations'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (caught) => toast.error(describeApiError(caught)),
  });
}

export function totalOf(meta: ListMeta | undefined): number {
  return Number(meta?.total ?? 0);
}

export function when(value: string | null | undefined): string {
  return value ? formatDateTime(value) : '—';
}

export function OpsTabs({
  tabs,
  active,
}: {
  tabs: ReadonlyArray<{ key: string; label: string; href: string }>;
  active: string;
}) {
  return (
    <nav className="console-tabs" aria-label="Page tabs">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          className={`console-tab ${tab.key === active ? 'is-active' : ''}`}
          aria-current={tab.key === active ? 'page' : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export function MiniBarChart({
  title,
  labels,
  values,
  color = '#0891b2',
}: {
  title: string;
  labels: string[];
  values: number[];
  color?: string;
}) {
  const max = Math.max(1, ...values);
  const pairs = labels.map((label, index) => ({ label, value: values[index] ?? 0 }));
  const summary = `${title}: ${pairs.map((pair) => `${pair.label} ${formatNumber(pair.value)}`).join(', ')}`;
  return (
    <div className="ops-chart-card">
      <h3>{title}</h3>
      {pairs.length === 0 ? (
        <p className="ops-chart-empty">No chart data in this range.</p>
      ) : (
        <div className="ops-bars" role="img" aria-label={summary}>
          {pairs.map((pair, index) => (
            <div className="ops-bar-row" key={`${pair.label}-${index}`}>
              <span className="ops-bar-label">{pair.label}</span>
              <span className="ops-bar-track">
                <span className="ops-bar-fill" style={{ width: `${Math.max(2, (pair.value / max) * 100)}%`, background: color }} />
              </span>
              <span className="ops-bar-value">{formatNumber(pair.value)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MiniColumnChart({
  title,
  labels,
  values,
  color = '#4f46e5',
}: {
  title: string;
  labels: string[];
  values: number[];
  color?: string;
}) {
  const max = Math.max(1, ...values);
  const pairs = labels.map((label, index) => ({ label, value: values[index] ?? 0 }));
  const visible = pairs.slice(-14);
  const summary = `${title}: ${visible.map((pair) => `${pair.label} ${formatNumber(pair.value)}`).join(', ')}`;
  return (
    <div className="ops-chart-card">
      <h3>{title}</h3>
      {pairs.length === 0 ? (
        <p className="ops-chart-empty">No chart data in this range.</p>
      ) : (
        <div className="ops-columns" role="img" aria-label={summary}>
          {visible.map((pair, index) => (
            <div className="ops-column" key={`${pair.label}-${index}`} title={`${pair.label}: ${formatNumber(pair.value)}`}>
              <span className="ops-column-value">{formatNumber(pair.value)}</span>
              <span className="ops-column-bar" style={{ height: `${Math.max(4, (pair.value / max) * 110)}px`, background: color }} />
              <span className="ops-column-label">{pair.label.slice(5)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
