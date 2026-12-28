export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return new Intl.NumberFormat('en-NG').format(Math.round(value));
}

export function formatMinor(value: number | null | undefined, currency = 'NGN'): string {
  if (value === null || value === undefined) return '—';
  const major = value / 100;
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency,
    minimumFractionDigits: Number.isInteger(major) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(major);
}

export function formatCurrencyAxis(minorUnits: number): string {
  const formatted = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(minorUnits / 100);
  return `₦${formatted}`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${Math.round(value * 10) / 10}%`;
}

export function formatKpiValue(
  value: number | null | undefined,
  format: 'number' | 'currency' | 'coins' | 'percent',
  currency?: string,
): string {
  if (value === null || value === undefined) return '—';
  if (format === 'currency') return formatMinor(value, currency ?? 'NGN');
  if (format === 'percent') return formatPercent(value);
  if (format === 'coins') return `${formatNumber(value)} coins`;
  return formatNumber(value);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatDay(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function daysAgoUtc(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  signup: 'Sign up',
  login: 'Sign in',
  generation: 'Generation',
  gift: 'Gift',
  livestream_start: 'Livestream start',
  bill_payment: 'Bill payment',
  withdrawal_request: 'Withdrawal request',
  contest_entry: 'Contest entry',
  system: 'System',
};

export function activityTypeLabel(type: string): string {
  return ACTIVITY_TYPE_LABELS[type] ?? type.replace(/_/g, ' ');
}
