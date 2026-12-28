'use client';

import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export const SEVERITY_TONE: Record<string, BadgeTone> = {
  success: 'success',
  warning: 'warning',
  critical: 'danger',
  info: 'info',
};

export function OverviewLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="ov-state" role="status">
      <span className="setup-spinner setup-spinner-lg" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

export function OverviewError({
  title = 'Could not load this page',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="ov-state ov-state-error" role="alert">
      <img src="/assets/illustrations/error-state.svg" alt="" className="ov-state-art" />
      <strong>{title}</strong>
      <p>{message}</p>
      {onRetry ? (
        <button type="button" className="console-btn console-btn-secondary" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" /> Try again
        </button>
      ) : null}
    </div>
  );
}

export function PageHead({
  eyebrow = 'Overview',
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
  return (
    <header className="console-page-head">
      <div>
        <span className="console-page-eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {actions ? <div className="console-page-actions">{actions}</div> : null}
    </header>
  );
}

export function StatusBadge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={`ov-badge ov-badge-${tone}`}>{children}</span>;
}
