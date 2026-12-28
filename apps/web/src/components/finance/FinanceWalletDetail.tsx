'use client';

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, RefreshCw, Snowflake, SlidersHorizontal } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import type { FinanceWalletDetail as FinanceWalletDetailType, FinanceWalletListItem } from '@/lib/contracts';
import { DataTable, ExportButton, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatDateTime, formatMinor } from '@/components/overview/format';
import { ActionDialog, usePermissions } from '@/components/people/PeopleUi';
import {
  FinanceDrawer,
  FinanceStatusBadge,
  TransactionDrawer,
  WalletAdjustDialog,
  destinationText,
  signedAmount,
  walletAmount,
} from './FinanceUi';

const LEDGER_EXPORT_COLUMNS = [
  { key: 'journalId', header: 'Journal' },
  { key: 'reference', header: 'Reference' },
  { key: 'accountCode', header: 'Account code' },
  { key: 'accountName', header: 'Account' },
  { key: 'amountMinor', header: 'Amount (minor units)' },
  { key: 'currency', header: 'Currency' },
  { key: 'createdAt', header: 'Posted' },
];

export default function FinanceWalletDetail({ walletId }: { walletId: string }) {
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const [freezeDialog, setFreezeDialog] = useState<'freeze' | 'unfreeze' | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [transactionId, setTransactionId] = useState<string | null>(null);
  const [billDetail, setBillDetail] = useState<FinanceWalletDetailType['billPayments'][number] | null>(null);

  const query = useQuery({
    queryKey: ['finance', 'wallet', walletId],
    queryFn: () => apiRequest<FinanceWalletDetailType>(`/finance/wallets/${encodeURIComponent(walletId)}`),
  });

  const actionMutation = useMutation({
    mutationFn: (input: { action: 'freeze' | 'unfreeze'; id: string; reason: string }) =>
      apiRequest<FinanceWalletListItem>(`/finance/wallets/${input.id}/${input.action}`, {
        method: 'POST',
        body: { reason: input.reason },
      }),
    onSuccess: (_, variables) => {
      toast.success(variables.action === 'freeze' ? 'Wallet frozen.' : 'Wallet unfrozen.');
      void queryClient.invalidateQueries({ queryKey: ['finance', 'wallet', walletId] });
      void queryClient.invalidateQueries({ queryKey: ['finance', 'wallets'] });
    },
  });

  const data = query.data;
  const canManage = can('finance.wallets.manage');
  const canAdjust = can('finance.wallets.adjust');

  if (query.isLoading && !data) return <OverviewLoading label="Loading wallet detail…" />;
  if (query.isError && !data) return <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />;
  if (!data) return null;

  const wallet = data.wallet;
  const ledgerRows = data.journals.flatMap((journal) =>
    journal.entries.map((entry) => ({
      journalId: journal.journalId,
      reference: journal.reference ?? '',
      accountCode: entry.accountCode,
      accountName: entry.accountName,
      amountMinor: entry.amountMinor,
      currency: entry.currency,
      createdAt: journal.createdAt,
    })),
  );

  const holdColumns: DataTableColumn<FinanceWalletDetailType['holds'][number]>[] = [
    { key: 'referenceType', header: 'Reference type' },
    { key: 'referenceId', header: 'Reference', render: (row) => <span className="ff-mono">{row.referenceId}</span> },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => walletAmount(row.amountMinor, row.currency) },
    { key: 'status', header: 'Status', render: (row) => <FinanceStatusBadge status={row.status} /> },
    { key: 'expiresAt', header: 'Expires', render: (row) => (row.expiresAt ? formatDateTime(row.expiresAt) : '—') },
    { key: 'createdAt', header: 'Created', render: (row) => formatDateTime(row.createdAt) },
  ];

  const txColumns: DataTableColumn<FinanceWalletDetailType['transactions'][number]>[] = [
    {
      key: 'reference',
      header: 'Reference',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.reference ?? row.id.slice(0, 8)}</strong>
          <small>{row.description ?? row.type.replace(/_/g, ' ')}</small>
        </span>
      ),
    },
    { key: 'type', header: 'Type', width: '90px', render: (row) => row.type },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => walletAmount(row.amountMinor, row.currency) },
    { key: 'status', header: 'Status', render: (row) => <FinanceStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Date', render: (row) => formatDateTime(row.createdAt) },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <button type="button" className="pp-action-btn" onClick={() => setTransactionId(row.id)}>
          Detail
        </button>
      ),
    },
  ];

  const billColumns: DataTableColumn<FinanceWalletDetailType['billPayments'][number]>[] = [
    {
      key: 'reference',
      header: 'Bill',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.reference}</strong>
          <small>{row.product}</small>
        </span>
      ),
    },
    { key: 'service', header: 'Service', render: (row) => row.service.replace(/_/g, ' ') },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => formatMinor(Number(row.amountMinor), row.currency) },
    { key: 'status', header: 'Status', render: (row) => <FinanceStatusBadge status={row.status} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <button type="button" className="pp-action-btn" onClick={() => setBillDetail(row)}>
          Details
        </button>
      ),
    },
  ];

  const withdrawalColumns: DataTableColumn<FinanceWalletDetailType['withdrawals'][number]>[] = [
    {
      key: 'reference',
      header: 'Withdrawal',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ov-mono">{row.reference}</strong>
          <small>{destinationText(row.destination)}</small>
        </span>
      ),
    },
    { key: 'amountMinor', header: 'Amount', align: 'right', render: (row) => formatMinor(Number(row.amountMinor), row.currency) },
    { key: 'status', header: 'Status', render: (row) => <FinanceStatusBadge status={row.status} /> },
    { key: 'requestedAt', header: 'Requested', render: (row) => formatDateTime(row.requestedAt) },
  ];

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Finance · Wallet Detail"
        title={`Wallet ${wallet.walletCode}`}
        subtitle={`${data.user.fullName} · ${wallet.kind === 'cash' ? 'Cash wallet' : 'Coin wallet'} · ${wallet.currency}`}
        actions={
          <>
            <Link href={wallet.kind === 'cash' ? '/finance/wallets/cash' : '/finance/wallets/coin'} className="console-btn console-btn-secondary">
              <ArrowLeft size={14} aria-hidden="true" /> Back to wallets
            </Link>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {query.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <ExportButton filename={`wallet-${wallet.walletCode}-ledger.csv`} columns={LEDGER_EXPORT_COLUMNS} rows={ledgerRows} disabled={!ledgerRows.length} />
          </>
        }
      />

      {query.isError ? (
        <div className="ov-inline-error" role="alert">
          Could not refresh wallet: {describeApiError(query.error)}
        </div>
      ) : null}

      <div className="ff-split">
        <section className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>User summary</h2>
              <p>Account and verification status for this wallet owner.</p>
            </div>
            <FinanceStatusBadge status={data.user.status} />
          </div>
          <dl className="pp-meta-grid">
            <div>
              <dt>Name</dt>
              <dd>{data.user.fullName}</dd>
            </div>
            <div>
              <dt>Handle</dt>
              <dd>@{data.user.handle}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{data.user.email ?? '—'}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{data.user.phone ?? '—'}</dd>
            </div>
            <div>
              <dt>KYC tier</dt>
              <dd>Tier {data.user.kycTier}</dd>
            </div>
            <div>
              <dt>User ID</dt>
              <dd className="ff-mono">{data.user.id}</dd>
            </div>
          </dl>
          <Link href={`/people/users/${data.user.id}`} className="ff-link">
            Open user profile
          </Link>
        </section>

        <section className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Wallet balance and controls</h2>
              <p>Balance by currency for this user.</p>
            </div>
            <FinanceStatusBadge status={wallet.status} />
          </div>
          <div>
            <span className="pp-muted">Current balance</span>
            <p style={{ margin: '2px 0 0', fontSize: 24, fontWeight: 800 }}>
              {walletAmount(wallet.balanceMinor, wallet.currency)}
            </p>
            {wallet.freezeReason ? <p className="pp-muted">Freeze reason: {wallet.freezeReason}</p> : null}
          </div>
          <ul className="pp-balance-list">
            {data.balances.map((balance) => (
              <li key={balance.id} className="pp-balance-row">
                <span>
                  <Link className="ff-link ov-mono" href={`/finance/wallets/${balance.walletCode}`}>
                    {balance.walletCode}
                  </Link>
                  <small>
                    {balance.kind} · {balance.currency}
                  </small>
                </span>
                <span>
                  <strong>{walletAmount(balance.balanceMinor, balance.currency)}</strong>
                  <small>{balance.status}</small>
                </span>
              </li>
            ))}
          </ul>
          <div className="pp-actions" style={{ justifyContent: 'flex-start' }}>
            {canAdjust && wallet.status === 'active' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setAdjustOpen(true)}>
                <SlidersHorizontal size={14} aria-hidden="true" /> Adjust wallet
              </button>
            ) : null}
            {canManage && wallet.status === 'active' ? (
              <button type="button" className="console-btn console-btn-danger" onClick={() => setFreezeDialog('freeze')}>
                <Snowflake size={14} aria-hidden="true" /> Freeze
              </button>
            ) : null}
            {canManage && wallet.status === 'frozen' ? (
              <button type="button" className="console-btn console-btn-secondary" onClick={() => setFreezeDialog('unfreeze')}>
                Unfreeze
              </button>
            ) : null}
          </div>
        </section>
      </div>

      <section className="pp-card">
        <div className="pp-card-head">
          <div>
            <h2>Ledger entries (double entry pairs)</h2>
            <p>Each journal has two or more rows that sum to zero. Balances are projections of these entries.</p>
          </div>
          <span className="pp-muted">{data.journals.length} journals</span>
        </div>
        {data.journals.length === 0 ? (
          <p className="pp-empty-note">No ledger entries for this wallet yet.</p>
        ) : (
          data.journals.map((journal) => (
            <div key={journal.journalId} className="ff-journal">
              <div className="ff-journal-head">
                <span>
                  <strong className="ov-mono">{journal.reference ?? 'Journal'}</strong>
                  {journal.memo ? <span className="pp-muted"> · {journal.memo}</span> : null}
                </span>
                <span className="pp-muted">{formatDateTime(journal.createdAt)}</span>
              </div>
              <div className="ff-journal-rows">
                {journal.entries.map((entry) => (
                  <div key={entry.id} className="ff-journal-row">
                    <span>
                      {entry.accountName}
                      <small className="ff-mono">
                        {entry.accountCode}
                        {entry.walletId ? ' · wallet entry' : ' · counter entry'}
                      </small>
                    </span>
                    <span>{signedAmount(entry.amountMinor, entry.currency)}</span>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </section>

      <section className="pp-card">
        <div className="pp-card-head">
          <div>
            <h2>Holds</h2>
            <p>Coins or cash reserved for pending Studio, distribution, video or booking jobs.</p>
          </div>
        </div>
        <DataTable
          columns={holdColumns}
          rows={data.holds}
          rowKey={(row) => row.id}
          caption="Wallet holds"
          emptyTitle="No holds"
          emptyDescription="No funds are held for pending jobs on this wallet."
        />
      </section>

      <section className="pp-card">
        <div className="pp-card-head">
          <div>
            <h2>Recent transactions</h2>
            <p>Latest wallet transactions. Open a row for ledger rows and the idempotency key.</p>
          </div>
        </div>
        <DataTable
          columns={txColumns}
          rows={data.transactions}
          rowKey={(row) => row.id}
          caption="Recent wallet transactions"
          emptyTitle="No transactions"
          emptyDescription="Transactions appear here after the first wallet movement."
        />
      </section>

      <div className="ff-split">
        <section className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Linked bills</h2>
              <p>Bill payments funded by this wallet.</p>
            </div>
          </div>
          <DataTable
            columns={billColumns}
            rows={data.billPayments}
            rowKey={(row) => row.id}
            caption="Linked bill payments"
            emptyTitle="No bill payments"
            emptyDescription="No bill payments are linked to this wallet."
          />
        </section>

        <section className="pp-card">
          <div className="pp-card-head">
            <div>
              <h2>Linked withdrawals</h2>
              <p>Payout requests from this wallet.</p>
            </div>
          </div>
          <DataTable
            columns={withdrawalColumns}
            rows={data.withdrawals}
            rowKey={(row) => row.id}
            caption="Linked withdrawals"
            emptyTitle="No withdrawals"
            emptyDescription="No withdrawals are linked to this wallet."
          />
        </section>
      </div>

      <section className="pp-card">
        <div className="pp-card-head">
          <div>
            <h2>Audit trail</h2>
            <p>Finance actions recorded for this wallet.</p>
          </div>
        </div>
        {data.auditTrail.length === 0 ? (
          <p className="pp-empty-note">No finance audit entries for this wallet yet.</p>
        ) : (
          <ul className="pp-timeline">
            {data.auditTrail.map((row) => (
              <li key={row.id}>
                <strong>{row.action.replace(/\./g, ' · ')}</strong>
                <small>
                  {row.actorEmail ?? 'System'} · {formatDateTime(row.createdAt)}
                </small>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ActionDialog
        open={freezeDialog !== null}
        title={freezeDialog === 'freeze' ? `Freeze wallet ${wallet.walletCode}` : `Unfreeze wallet ${wallet.walletCode}`}
        description={
          freezeDialog === 'freeze'
            ? 'A frozen wallet cannot send, withdraw or spend funds. The user is notified with this reason.'
            : 'The wallet becomes active again. The user is notified.'
        }
        confirmLabel={freezeDialog === 'freeze' ? 'Freeze wallet' : 'Unfreeze wallet'}
        reasonMode="required"
        reasonLabel={freezeDialog === 'freeze' ? 'Freeze reason' : 'Unfreeze reason'}
        tone={freezeDialog === 'freeze' ? 'danger' : 'primary'}
        onClose={() => setFreezeDialog(null)}
        onConfirm={async ({ reason }) => {
          if (!freezeDialog) return;
          await actionMutation.mutateAsync({ action: freezeDialog, id: wallet.id, reason: reason ?? '' });
        }}
      />

      <WalletAdjustDialog
        wallet={adjustOpen ? wallet : null}
        onClose={() => setAdjustOpen(false)}
        onDone={() => {
          void queryClient.invalidateQueries({ queryKey: ['finance', 'wallet', walletId] });
          void queryClient.invalidateQueries({ queryKey: ['finance', 'wallets'] });
        }}
      />

      <TransactionDrawer transactionId={transactionId} onClose={() => setTransactionId(null)} />

      <FinanceDrawer
        open={billDetail !== null}
        title={billDetail ? `Bill ${billDetail.reference}` : 'Bill detail'}
        subtitle={billDetail ? `${billDetail.provider} · ${billDetail.product}` : undefined}
        onClose={() => setBillDetail(null)}
      >
        {billDetail ? (
          <>
            <dl className="ff-kv">
              <div>
                <dt>Status</dt>
                <dd>
                  <FinanceStatusBadge status={billDetail.status} />
                </dd>
              </div>
              <div>
                <dt>Recipient</dt>
                <dd>{billDetail.recipient}</dd>
              </div>
              <div>
                <dt>Amount</dt>
                <dd>{formatMinor(Number(billDetail.amountMinor), billDetail.currency)}</dd>
              </div>
              <div>
                <dt>Fee</dt>
                <dd>{formatMinor(Number(billDetail.feeMinor), billDetail.currency)}</dd>
              </div>
              <div>
                <dt>Provider reference</dt>
                <dd className="ff-mono">{billDetail.providerReference ?? '—'}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>{formatDateTime(billDetail.createdAt)}</dd>
              </div>
            </dl>
            <h3 className="ff-section-title">Token or receipt</h3>
            <pre className="ff-json">{JSON.stringify(billDetail.receipt ?? { message: 'No receipt issued' }, null, 2)}</pre>
            <h3 className="ff-section-title">Provider response</h3>
            <pre className="ff-json">{JSON.stringify(billDetail.providerResponse ?? {}, null, 2)}</pre>
          </>
        ) : null}
      </FinanceDrawer>
    </div>
  );
}
