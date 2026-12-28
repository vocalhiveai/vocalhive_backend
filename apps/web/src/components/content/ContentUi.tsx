'use client';

import { useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useDialogFocus } from '../people/PeopleUi';
import { StatusBadge, type BadgeTone } from '../overview/OverviewState';
import { formatDateTime, formatMinor, formatNumber } from '../overview/format';

export const CONTENT_STATUS_TONE: Record<string, BadgeTone> = {
  active: 'success',
  completed: 'success',
  published: 'success',
  live: 'success',
  delivered: 'success',
  paid: 'success',
  ready: 'success',
  approved: 'success',
  resolved: 'success',
  confirmed: 'success',
  valid: 'success',
  issued: 'info',
  negotiated: 'info',
  negotiating: 'info',
  scheduled: 'info',
  planned: 'neutral',
  invited: 'info',
  awarded: 'info',
  qualified: 'success',
  scored: 'success',
  visible: 'success',
  locked: 'info',
  restricted: 'warning',
  voting_closed: 'warning',
  awaiting_payment: 'warning',
  in_progress: 'info',
  more_info_required: 'warning',
  matching: 'warning',
  assigned: 'info',
  tracking: 'info',
  paused: 'warning',
  overdue: 'danger',
  disputed: 'danger',
  hidden: 'neutral',
  removed: 'neutral',
  void: 'neutral',
  archived: 'neutral',
  closed: 'neutral',
  inactive: 'neutral',
  offline: 'neutral',
  ended: 'neutral',
  verified: 'success',
  published_release: 'success',
  queued: 'info',
  processing: 'info',
  processing_audio: 'info',
  preparing_results: 'info',
  validating: 'info',
  generating: 'info',
  submitted: 'info',
  in_review: 'info',
  under_review: 'info',
  delivering: 'info',
  pending: 'warning',
  held: 'warning',
  appealed: 'warning',
  consent_pending: 'warning',
  draft: 'neutral',
  disabled: 'neutral',
  unpublished: 'neutral',
  awaiting_access: 'warning',
  failed: 'danger',
  timed_out: 'danger',
  rejected: 'danger',
  flagged: 'danger',
  takedown_pending: 'danger',
  takedown_requested: 'danger',
  taken_down: 'danger',
  cancelled: 'neutral',
  deleted: 'neutral',
  refunded: 'neutral',
  captured: 'success',
  warned: 'warning',
  suspended: 'danger',
  disqualified: 'danger',
  escalated: 'warning',
  open: 'warning',
  dismissed: 'neutral',
};

export function ContentStatusBadge({ status }: { status: string }) {
  const label = status.replace(/_/g, ' ');
  return <StatusBadge tone={CONTENT_STATUS_TONE[status] ?? 'neutral'}>{label}</StatusBadge>;
}

export function coins(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${formatNumber(Number(value))} V-Coins`;
}

export function money(value: string | number | null | undefined, currency = 'NGN'): string {
  if (value === null || value === undefined) return '—';
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '—';
  if (currency === 'VCOIN') return coins(value);
  return formatMinor(numeric, currency === 'NGN' ? 'NGN' : currency);
}

export function when(value: string | null | undefined): string {
  return value ? formatDateTime(value) : '—';
}

export function ContentCard({ title, subtitle, children, actions }: { title: string; subtitle?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="ct-card">
      <header className="ct-card-head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {actions ? <div className="ct-card-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function ContentDrawer({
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
  const drawerRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(false);
  const titleId = useId();
  useDialogFocus(open, drawerRef, onCloseRef, busyRef);

  if (!open) return null;
  return (
    <div className="pp-dialog-backdrop" role="presentation" onClick={onClose}>
      <aside
        ref={drawerRef}
        className="ff-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="ff-drawer-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button type="button" className="console-icon-btn" onClick={onClose} aria-label="Close details">
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="ff-drawer-body">{children}</div>
      </aside>
    </div>
  );
}
