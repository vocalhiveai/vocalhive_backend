'use client';

import { useId, useRef, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { X } from 'lucide-react';
import type { ListMeta } from '@/lib/api-client';
import { StatusBadge, type BadgeTone } from '@/components/overview/OverviewState';
import { useDialogFocus } from '@/components/people/PeopleUi';

export const PLATFORM_TONE: Record<string, BadgeTone> = {
  active: 'success',
  up: 'success',
  resolved: 'success',
  enabled: 'success',
  success: 'success',
  open: 'warning',
  monitoring: 'info',
  unresolved: 'warning',
  degraded: 'warning',
  warning: 'warning',
  sev3: 'warning',
  sev4: 'info',
  down: 'danger',
  failed: 'danger',
  revoked: 'danger',
  expired: 'danger',
  error: 'danger',
  fatal: 'danger',
  critical: 'danger',
  sev1: 'danger',
  sev2: 'warning',
  ignored: 'neutral',
  disabled: 'neutral',
  info: 'info',
};

export function PlatformStatusBadge({ status }: { status: string }) {
  return <StatusBadge tone={PLATFORM_TONE[status] ?? 'neutral'}>{status.replace(/_/g, ' ')}</StatusBadge>;
}

export function resolvePlatformTab<T extends string>(tabs: ReadonlyArray<{ key: T }>, value: string | null): T {
  return tabs.find((tab) => tab.key === value)?.key ?? tabs[0]?.key ?? ('' as T);
}

export function PlatformTabs({
  basePath,
  tabs,
}: {
  basePath: string;
  tabs: ReadonlyArray<{ key: string; label: string }>;
}) {
  const searchParams = useSearchParams();
  const active = resolvePlatformTab(tabs, searchParams.get('tab'));
  return (
    <nav className="console-tabs" aria-label="Page tabs">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={`${basePath}?tab=${tab.key}`}
          className={`console-tab ${tab.key === active ? 'is-active' : ''}`}
          aria-current={tab.key === active ? 'page' : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export function PlatformPagination({
  meta,
  page,
  onPage,
}: {
  meta: ListMeta | undefined;
  page: number;
  onPage: (next: number) => void;
}) {
  const total = Number(meta?.total ?? 0);
  const totalPages = Math.max(1, Number(meta?.totalPages ?? 1));
  return (
    <div className="pf-pagination">
      <span>
        Page {page} of {totalPages} · {total} record(s)
      </span>
      <div className="pf-pagination-actions">
        <button type="button" className="console-btn console-btn-secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button type="button" className="console-btn console-btn-secondary" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

export function PlatformDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(false);
  const titleId = useId();
  useDialogFocus(open, dialogRef, onCloseRef, busyRef);
  if (!open) return null;
  return (
    <div className="pf-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside
        ref={dialogRef}
        className="pf-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="pf-drawer-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button type="button" className="console-icon-btn" onClick={onClose} aria-label="Close panel">
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="pf-drawer-body">{children}</div>
      </aside>
    </div>
  );
}

export function JsonBlock({ value }: { value: unknown }) {
  const text = value === null || value === undefined ? 'null' : JSON.stringify(value, null, 2);
  return <pre className="pf-json">{text}</pre>;
}

export function PlatformKpi({
  label,
  value,
  hint,
  tone = 'indigo',
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'indigo' | 'green' | 'amber' | 'red' | 'cyan' | 'pink';
}) {
  const color = {
    indigo: '#4f46e5',
    green: '#0b815a',
    amber: '#d97706',
    red: '#d92d2d',
    cyan: '#0891b2',
    pink: '#ec4899',
  }[tone];
  return (
    <div className="ov-kpi-card ov-kpi-static" style={{ '--kpi-color': color } as CSSProperties}>
      <span className="ov-kpi-label">{label}</span>
      <strong className="ov-kpi-value">{value}</strong>
      {hint ? <span className="ov-kpi-note">{hint}</span> : null}
    </div>
  );
}
