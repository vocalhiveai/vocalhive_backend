'use client';

import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Check, X, type LucideIcon } from 'lucide-react';
import { apiRequest, describeApiError, type MeResult } from '@/lib/api-client';
import type { PeopleWalletSummary } from '@/lib/contracts';
import { formatMinor, formatNumber } from '../overview/format';
import { StatusBadge, type BadgeTone } from '../overview/OverviewState';

export function usePermissions() {
  const me = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiRequest<MeResult>('/auth/me'),
    retry: false,
  });
  const permissions = me.data?.permissions ?? [];
  return {
    me: me.data,
    can: (permission: string) => permissions.includes(permission),
    isSuperAdmin: me.data?.admin.roles.some((role) => role.key === 'super_admin') ?? false,
  };
}

export function resolveTab<T extends string>(tabs: ReadonlyArray<{ key: T }>, value: string | null): T {
  return tabs.find((tab) => tab.key === value)?.key ?? tabs[0]?.key ?? ('' as T);
}

export function useDialogFocus(
  open: boolean,
  dialogRef: { current: HTMLElement | null },
  onCloseRef: { current: () => void },
  busyRef: { current: boolean },
) {
  useEffect(() => {
    if (!open) return undefined;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const selector = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href]';
    const focusable = () =>
      dialogRef.current ? Array.from(dialogRef.current.querySelectorAll<HTMLElement>(selector)) : [];
    if (dialogRef.current && !dialogRef.current.contains(document.activeElement)) {
      focusable()[0]?.focus();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (!busyRef.current) onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!dialogRef.current?.contains(active)) {
        event.preventDefault();
        first?.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      trigger?.focus();
    };
  }, [open, dialogRef, onCloseRef, busyRef]);
}

export function PeopleTabs({
  basePath,
  tabs,
}: {
  basePath: string;
  tabs: ReadonlyArray<{ key: string; label: string }>;
}) {
  const searchParams = useSearchParams();
  const active = resolveTab(tabs, searchParams.get('tab'));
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

export function PeopleKpi({
  label,
  value,
  hint,
  icon: Icon,
  color = '#6d3ee8',
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: LucideIcon;
  color?: string;
}) {
  return (
    <div className="ov-kpi-card ov-kpi-static" style={{ '--kpi-color': color } as CSSProperties}>
      <div className="ov-kpi-top">
        {Icon ? (
          <span className="ov-kpi-icon" aria-hidden="true">
            <Icon size={17} />
          </span>
        ) : null}
      </div>
      <span className="ov-kpi-label">{label}</span>
      <strong className="ov-kpi-value">{value}</strong>
      {hint ? <span className="ov-kpi-note">{hint}</span> : null}
    </div>
  );
}

export function InitialsAvatar({ name, size = 34 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  const hue = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
  return (
    <span
      className="pp-avatar"
      style={{ width: size, height: size, background: `linear-gradient(135deg, hsl(${hue} 62% 48%), hsl(${(hue + 38) % 360} 62% 38%))` }}
      aria-hidden="true"
    >
      {initials || '?'}
    </span>
  );
}

export function PersonCell({ name, handle, sample }: { name: string; handle: string; sample?: boolean }) {
  return (
    <span className="pp-person-cell">
      <InitialsAvatar name={name} />
      <span className="ov-table-main">
        <strong>
          {name}
          {sample ? <span className="pp-sample-pill">Sample</span> : null}
        </strong>
        <small>@{handle}</small>
      </span>
    </span>
  );
}

export function walletBalance(wallet: PeopleWalletSummary): string {
  if (wallet.currency === 'VCOIN') return `${formatNumber(Number(wallet.balanceMinor))} coins`;
  return formatMinor(Number(wallet.balanceMinor), wallet.currency);
}

export function destinationLabel(destination: Record<string, unknown> | null): string {
  if (!destination) return '—';
  const bank = typeof destination.bank === 'string' ? destination.bank : '';
  const last4 = typeof destination.accountLast4 === 'string' ? destination.accountLast4 : '';
  if (bank && last4) return `${bank} · ••••${last4}`;
  return bank || last4 || '—';
}

export type StatusToneMap = Record<string, BadgeTone>;

export const PEOPLE_STATUS_TONE: StatusToneMap = {
  active: 'success',
  approved: 'success',
  verified: 'success',
  paid: 'success',
  completed: 'success',
  resolved: 'success',
  pending: 'warning',
  pending_review: 'warning',
  held: 'warning',
  open: 'warning',
  rejected: 'danger',
  suspended: 'danger',
  failed: 'danger',
  revoked: 'neutral',
  expired: 'neutral',
  unverified: 'neutral',
};

export function PeopleStatusBadge({ status }: { status: string }) {
  return <StatusBadge tone={PEOPLE_STATUS_TONE[status] ?? 'neutral'}>{status.replace(/_/g, ' ')}</StatusBadge>;
}

export interface ActionDialogRequest {
  reason?: string;
  stepUpToken?: string;
}

export function ActionDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  reasonMode = 'required',
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Give a clear reason for this action',
  reasonMaxLength = 300,
  requireStepUp = false,
  tone = 'primary',
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  reasonMode?: 'required' | 'optional' | 'none';
  reasonLabel?: string;
  reasonPlaceholder?: string;
  reasonMaxLength?: number;
  requireStepUp?: boolean;
  tone?: 'primary' | 'danger';
  onClose: () => void;
  onConfirm: (request: ActionDialogRequest) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(submitting);
  busyRef.current = submitting;
  const titleId = useId();
  const descriptionId = useId();
  useDialogFocus(open, dialogRef, onCloseRef, busyRef);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setPassword('');
    setError(null);
    setSubmitting(false);
  }, [open]);

  if (!open) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = reason.trim();
    if (reasonMode === 'required' && trimmed.length < 2) {
      setError('Enter a reason with at least 2 characters.');
      return;
    }
    if (requireStepUp && !password) {
      setError('Enter your password to confirm this high-risk action.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      let stepUpToken: string | undefined;
      if (requireStepUp) {
        const step = await apiRequest<{ stepUpToken: string }>('/auth/step-up', {
          method: 'POST',
          body: { password },
        });
        stepUpToken = step.stepUpToken;
      }
      await onConfirm({ reason: reasonMode === 'none' ? undefined : trimmed || undefined, stepUpToken });
      onCloseRef.current();
    } catch (caught) {
      setError(describeApiError(caught));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="pp-dialog-backdrop" role="presentation" onClick={() => !submitting && onClose()}>
      <div
        ref={dialogRef}
        className="pp-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="pp-dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="console-icon-btn" onClick={onClose} aria-label="Close dialog" disabled={submitting}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <form className="pp-dialog-form" onSubmit={submit}>
          {description ? (
            <p id={descriptionId} className="pp-dialog-copy">
              {description}
            </p>
          ) : null}
          {reasonMode !== 'none' ? (
            <label className="pp-field">
              <span>
                {reasonLabel}
                {reasonMode === 'optional' ? ' (optional)' : ''}
              </span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={reasonPlaceholder}
                rows={3}
                maxLength={reasonMaxLength}
                autoFocus={!requireStepUp}
                required={reasonMode === 'required'}
              />
            </label>
          ) : null}
          {requireStepUp ? (
            <label className="pp-field">
              <span>Your password for step-up verification</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
                autoFocus
              />
            </label>
          ) : null}
          {error ? (
            <p className="ov-inline-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="pp-dialog-actions">
            <button type="button" className="console-btn console-btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button
              type="submit"
              className={`console-btn ${tone === 'danger' ? 'console-btn-danger' : 'console-btn-primary'}`}
              disabled={submitting}
            >
              {submitting ? 'Working…' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function FormDialog({
  open,
  title,
  description,
  confirmLabel = 'Save',
  wide = false,
  requireStepUp = false,
  onClose,
  onSubmit,
  children,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  wide?: boolean;
  requireStepUp?: boolean;
  onClose: () => void;
  onSubmit: (form: FormData, options: { stepUpToken?: string }) => Promise<void>;
  children: ReactNode;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(submitting);
  busyRef.current = submitting;
  const titleId = useId();
  const descriptionId = useId();
  useDialogFocus(open, dialogRef, onCloseRef, busyRef);

  useEffect(() => {
    if (!open) return;
    setPassword('');
    setError(null);
    setSubmitting(false);
  }, [open]);

  if (!open) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    if (requireStepUp && !password) {
      setError('Enter your password to confirm this high-risk action.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      let stepUpToken: string | undefined;
      if (requireStepUp) {
        const step = await apiRequest<{ stepUpToken: string }>('/auth/step-up', {
          method: 'POST',
          body: { password },
        });
        stepUpToken = step.stepUpToken;
      }
      await onSubmit(formData, { stepUpToken });
      onCloseRef.current();
    } catch (caught) {
      setError(describeApiError(caught));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="pp-dialog-backdrop" role="presentation" onClick={() => !submitting && onClose()}>
      <div
        ref={dialogRef}
        className={`pp-dialog ${wide ? 'is-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="pp-dialog-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="console-icon-btn" onClick={onClose} aria-label="Close dialog" disabled={submitting}>
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <form className="pp-dialog-form" onSubmit={submit}>
          {description ? (
            <p id={descriptionId} className="pp-dialog-copy">
              {description}
            </p>
          ) : null}
          {children}
          {requireStepUp ? (
            <label className="pp-field">
              <span>Your password for step-up verification</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
          ) : null}
          {error ? (
            <p className="ov-inline-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="pp-dialog-actions">
            <button type="button" className="console-btn console-btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="console-btn console-btn-primary" disabled={submitting}>
              {submitting ? 'Working…' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CheckMark({ checked, label }: { checked: boolean; label: string }) {
  return checked ? (
    <span className="pp-check-on" role="img" aria-label={label}>
      <Check size={14} aria-hidden="true" />
    </span>
  ) : (
    <span className="pp-check-off" role="img" aria-label={`No: ${label}`}>
      —
    </span>
  );
}
