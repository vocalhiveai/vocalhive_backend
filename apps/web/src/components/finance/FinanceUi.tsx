'use client';

import { useId, useRef, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest, describeApiError } from '@/lib/api-client';
import type { FinanceTransactionDetail, FinanceWalletListItem } from '@/lib/contracts';
import { FormDialog, useDialogFocus } from '../people/PeopleUi';
import { OverviewLoading } from '../overview/OverviewState';
import { formatDateTime, formatMinor, formatNumber } from '../overview/format';
import { StatusBadge, type BadgeTone } from '../overview/OverviewState';

export const FINANCE_STATUS_TONE: Record<string, BadgeTone> = {
  active: 'success',
  completed: 'success',
  successful: 'success',
  paid: 'success',
  approved: 'success',
  settled: 'success',
  verified: 'success',
  pending: 'warning',
  pending_review: 'warning',
  processing: 'warning',
  held: 'warning',
  retrying: 'warning',
  frozen: 'danger',
  flagged: 'danger',
  failed: 'danger',
  rejected: 'danger',
  disabled: 'neutral',
  refunded: 'info',
  reversed: 'neutral',
};

export function FinanceStatusBadge({ status }: { status: string }) {
  return (
    <StatusBadge tone={FINANCE_STATUS_TONE[status] ?? 'neutral'}>
      {status.replace(/_/g, ' ')}
    </StatusBadge>
  );
}

export const SERVICE_LABELS: Record<string, string> = {
  airtime: 'Airtime',
  data: 'Data',
  electricity: 'Electricity',
  tv: 'TV',
  internet: 'Internet',
  education: 'Education',
  betting: 'Betting',
  gift_cards: 'Gift Cards',
};

export function serviceLabel(value: string): string {
  return SERVICE_LABELS[value] ?? value.replace(/_/g, ' ');
}

export function walletAmount(amountMinor: string | number, currency: string): string {
  if (currency === 'VCOIN') return `${formatNumber(Number(amountMinor))} V-Coins`;
  return formatMinor(Number(amountMinor), currency);
}

export function signedAmount(amountMinor: string | number, currency: string): string {
  const value = Number(amountMinor);
  const base = walletAmount(Math.abs(value), currency);
  return value < 0 ? `− ${base}` : `+ ${base}`;
}

export function destinationText(destination: Record<string, unknown> | null): string {
  if (!destination) return '—';
  const bank = typeof destination.bank === 'string' ? destination.bank : '';
  const last4 = typeof destination.accountLast4 === 'string' ? destination.accountLast4 : '';
  if (bank && last4) return `${bank} · ••••${last4}`;
  return bank || last4 || '—';
}

export async function stepUpTokenFor(password: string): Promise<string> {
  const result = await apiRequest<{ stepUpToken: string }>('/auth/step-up', {
    method: 'POST',
    body: { password },
  });
  return result.stepUpToken;
}

export function FinanceDrawer({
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
    <div className="ff-drawer-backdrop" role="presentation" onClick={onClose}>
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

export function WalletAdjustDialog({
  wallet,
  onClose,
  onDone,
}: {
  wallet: FinanceWalletListItem | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const coin = wallet?.currency === 'VCOIN';
  return (
    <FormDialog
      open={wallet !== null}
      title={wallet ? `Adjust ${wallet.walletCode}` : 'Adjust wallet'}
      description={
        wallet
          ? `Current balance: ${walletAmount(wallet.balanceMinor, wallet.currency)}. This high-risk action posts a balanced ledger journal and needs step-up verification.`
          : undefined
      }
      confirmLabel="Post adjustment"
      onClose={onClose}
      onSubmit={async (form) => {
        if (!wallet) return;
        const direction = String(form.get('direction') ?? 'credit') as 'credit' | 'debit';
        const amount = Number(form.get('amount') ?? 0);
        const reason = String(form.get('reason') ?? '').trim();
        const password = String(form.get('password') ?? '');
        if (!Number.isInteger(amount) || amount <= 0) throw new Error('Enter a positive whole amount.');
        if (reason.length < 2) throw new Error('Enter a reason with at least 2 characters.');
        if (!password) throw new Error('Enter your password for step-up verification.');
        const stepUpToken = await stepUpTokenFor(password);
        await apiRequest(`/finance/wallets/${wallet.id}/adjust`, {
          method: 'POST',
          body: { direction, amountMinor: BigInt(amount).toString(), reason },
          stepUpToken,
        });
        toast.success(`Wallet ${direction === 'credit' ? 'credited' : 'debited'}.`);
        onDone();
      }}
    >
      <div className="pp-form-row">
        <label className="pp-field">
          <span>Direction</span>
          <select name="direction" defaultValue="credit">
            <option value="credit">{coin ? 'Credit (add coins)' : 'Credit (add funds)'}</option>
            <option value="debit">{coin ? 'Debit (remove coins)' : 'Debit (remove funds)'}</option>
          </select>
        </label>
        <label className="pp-field">
          <span>Amount ({coin ? 'coins' : 'kobo, minor units'})</span>
          <input
            name="amount"
            type="number"
            min="1"
            step="1"
            placeholder={coin ? 'e.g. 500' : 'e.g. 100000 for ₦1,000'}
            required
          />
        </label>
      </div>
      <label className="pp-field">
        <span>Reason</span>
        <textarea name="reason" rows={2} maxLength={400} placeholder="Explain why this adjustment is needed" required />
      </label>
      <label className="pp-field">
        <span>Your password for step-up verification</span>
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
    </FormDialog>
  );
}

export function TransactionDrawer({ transactionId, onClose }: { transactionId: string | null; onClose: () => void }) {
  const query = useQuery({
    queryKey: ['finance', 'transaction', transactionId],
    queryFn: () => apiRequest<FinanceTransactionDetail>(`/finance/transactions/${transactionId}`),
    enabled: Boolean(transactionId),
  });
  const data = query.data;
  return (
    <FinanceDrawer
      open={Boolean(transactionId)}
      title={data ? `Transaction ${data.reference ?? data.id.slice(0, 8)}` : 'Transaction detail'}
      subtitle={data ? `${data.userName} · ${data.walletCode} · ${formatDateTime(data.createdAt)}` : undefined}
      onClose={onClose}
    >
      {query.isLoading || !data ? (
        query.isError ? (
          <p className="ov-inline-error" role="alert">
            {describeApiError(query.error)}
          </p>
        ) : (
          <OverviewLoading label="Loading transaction…" />
        )
      ) : (
        <>
          <dl className="ff-kv">
            <div>
              <dt>User</dt>
              <dd>
                {data.userName} <span className="pp-muted">@{data.userHandle}</span>
              </dd>
            </div>
            <div>
              <dt>Wallet</dt>
              <dd>
                <span className="ov-mono">{data.walletCode}</span> ({data.walletKind})
              </dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{data.type.replace(/_/g, ' ')}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <FinanceStatusBadge status={data.status} />
              </dd>
            </div>
            <div>
              <dt>Amount</dt>
              <dd>
                <strong>{walletAmount(data.amountMinor, data.currency)}</strong>
              </dd>
            </div>
            <div>
              <dt>Balance after</dt>
              <dd>{data.balanceAfterMinor ? walletAmount(data.balanceAfterMinor, data.currency) : '—'}</dd>
            </div>
            <div>
              <dt>Reference</dt>
              <dd className="ff-mono">{data.reference ?? '—'}</dd>
            </div>
            <div>
              <dt>Idempotency key</dt>
              <dd className="ff-mono">{data.idempotencyKey ?? '—'}</dd>
            </div>
          </dl>
          {data.description ? <p className="pp-dialog-copy">{data.description}</p> : null}
          <h3 className="ff-section-title">Ledger rows</h3>
          {data.ledgerEntries.length === 0 ? (
            <p className="pp-empty-note">This transaction has no ledger rows.</p>
          ) : (
            <div className="ff-journal">
              {data.ledgerEntries.map((entry) => (
                <div key={entry.id} className="ff-journal-row">
                  <span>
                    {entry.accountName}
                    <small className="ff-mono">{entry.accountCode}</small>
                  </span>
                  <span>{signedAmount(entry.amountMinor, entry.currency)}</span>
                </div>
              ))}
            </div>
          )}
          {data.metadata ? (
            <>
              <h3 className="ff-section-title">Metadata</h3>
              <pre className="ff-json">{JSON.stringify(data.metadata, null, 2)}</pre>
            </>
          ) : null}
        </>
      )}
    </FinanceDrawer>
  );
}

export function RevenueBars({
  items,
  blue = false,
}: {
  items: Array<{ label: string; value: string | number; display: string }>;
  blue?: boolean;
}) {
  const max = Math.max(...items.map((item) => Number(item.value)), 1);
  return (
    <ul className="ff-bars">
      {items.map((item) => (
        <li key={item.label} className="ff-bar-row">
          <span>{item.label}</span>
          <span className="ff-bar-track" aria-hidden="true">
            <span
              className={`ff-bar-fill ${blue ? 'is-blue' : ''}`}
              style={{ width: `${Math.max(2, Math.round((Number(item.value) / max) * 100))}%`, display: 'block' }}
            />
          </span>
          <span className="ff-bar-value">{item.display}</span>
        </li>
      ))}
    </ul>
  );
}
