'use client';

import { type CSSProperties } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Banknote, Coins, ReceiptText, RefreshCw, TrendingUp } from 'lucide-react';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, ExportButton, type DataTableColumn } from '@/components/data';
import { OverviewError, OverviewLoading, PageHead } from '@/components/overview/OverviewState';
import { formatMinor, formatNumber } from '@/components/overview/format';
import { PeopleKpi } from '@/components/people/PeopleUi';
import { walletAmount } from './FinanceUi';

interface ProductRow {
  product: 'cash' | 'coin';
  label: string;
  currency: string;
  totalBalanceMinor: string;
  activeWallets: number;
  totalWallets: number;
  inflowMinor: string;
  outflowMinor: string;
  feesMinor: string;
}

interface WalletOverview {
  kpis: {
    cashBalanceMinor: string;
    coinBalance: string;
    billPayments30dMinor: string;
    billPayments30dCount: number;
    walletRevenue30dMinor: string;
  };
  products: ProductRow[];
}

const EXPORT_COLUMNS = [
  { key: 'label', header: 'Product' },
  { key: 'totalBalance', header: 'Total balance' },
  { key: 'currency', header: 'Currency' },
  { key: 'activeWallets', header: 'Active wallets' },
  { key: 'totalWallets', header: 'Total wallets' },
  { key: 'inflowMinor', header: 'Inflow (30d, minor units)' },
  { key: 'outflowMinor', header: 'Outflow (30d, minor units)' },
  { key: 'feesMinor', header: 'Fees (30d, minor units)' },
];

export default function FinanceWalletsOverview() {
  const query = useQuery({
    queryKey: ['finance', 'wallets', 'overview'],
    queryFn: () => apiRequest<WalletOverview>('/finance/wallets/overview'),
  });
  const data = query.data;

  const columns: DataTableColumn<ProductRow>[] = [
    {
      key: 'label',
      header: 'Product',
      render: (row) => (
        <span className="ov-table-main">
          <strong>
            <Link className="ff-link" href={row.product === 'cash' ? '/finance/wallets/cash' : '/finance/wallets/coin'}>
              {row.label}
            </Link>
          </strong>
          <small>{row.product === 'cash' ? 'Cash balances in NGN' : 'V-Coins in circulation'}</small>
        </span>
      ),
    },
    {
      key: 'totalBalanceMinor',
      header: 'Total balance',
      align: 'right',
      render: (row) => <strong>{walletAmount(row.totalBalanceMinor, row.currency)}</strong>,
    },
    {
      key: 'activeWallets',
      header: 'Active wallets',
      align: 'right',
      render: (row) => `${formatNumber(row.activeWallets)} / ${formatNumber(row.totalWallets)}`,
    },
    {
      key: 'inflowMinor',
      header: 'Inflow (30d)',
      align: 'right',
      render: (row) => walletAmount(row.inflowMinor, row.currency),
    },
    {
      key: 'outflowMinor',
      header: 'Outflow (30d)',
      align: 'right',
      render: (row) => walletAmount(row.outflowMinor, row.currency),
    },
    {
      key: 'feesMinor',
      header: 'Fees (30d)',
      align: 'right',
      render: (row) => formatMinor(Number(row.feesMinor), 'NGN'),
    },
  ];

  const exportRows = (data?.products ?? []).map((row) => ({
    label: row.label,
    totalBalance: row.totalBalanceMinor,
    currency: row.currency,
    activeWallets: row.activeWallets,
    totalWallets: row.totalWallets,
    inflowMinor: row.inflowMinor,
    outflowMinor: row.outflowMinor,
    feesMinor: row.feesMinor,
  }));

  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Finance"
        title="Wallet Overview"
        subtitle="Cash and coin balances, 30-day flows, bill payments and wallet revenue."
        actions={
          <>
            <Link href="/finance/wallets/cash" className="console-btn console-btn-secondary">
              Cash wallets
            </Link>
            <Link href="/finance/wallets/coin" className="console-btn console-btn-secondary">
              Coin wallets
            </Link>
            <button
              type="button"
              className="console-btn console-btn-secondary"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw size={14} aria-hidden="true" /> {query.isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
            <ExportButton filename="wallet-overview.csv" columns={EXPORT_COLUMNS} rows={exportRows} disabled={!data} label="Export Report" />
          </>
        }
      />

      {query.isLoading && !data ? (
        <OverviewLoading label="Loading wallet overview…" />
      ) : query.isError && !data ? (
        <OverviewError message={describeApiError(query.error)} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {query.isError ? (
            <div className="ov-inline-error" role="alert">
              Could not refresh wallet overview: {describeApiError(query.error)}
            </div>
          ) : null}
          <section className="ov-kpi-grid" aria-label="Wallet overview indicators">
            <PeopleKpi
              label="Cash Wallet Balance"
              value={formatMinor(Number(data?.kpis.cashBalanceMinor ?? 0), 'NGN')}
              hint="All cash wallets"
              icon={Banknote}
              color="#0b815a"
            />
            <PeopleKpi
              label="Coin Wallet Balance"
              value={`${formatNumber(Number(data?.kpis.coinBalance ?? 0))} coins`}
              hint="All V-Coin wallets"
              icon={Coins}
              color="#d97706"
            />
            <PeopleKpi
              label="Bill Payments (30d)"
              value={formatMinor(Number(data?.kpis.billPayments30dMinor ?? 0), 'NGN')}
              hint={`${formatNumber(data?.kpis.billPayments30dCount ?? 0)} bills`}
              icon={ReceiptText}
              color="#2f5be0"
            />
            <PeopleKpi
              label="Wallet Revenue (30d)"
              value={formatMinor(Number(data?.kpis.walletRevenue30dMinor ?? 0), 'NGN')}
              hint="Fees, margins and coin revenue"
              icon={TrendingUp}
              color="#6d3ee8"
            />
          </section>

          <div className="pp-card">
            <div className="pp-card-head">
              <div>
                <h2>Wallet overview by product</h2>
                <p>Total balance, active wallets, inflow, outflow and fees for the last 30 days.</p>
              </div>
            </div>
            <DataTable
              columns={columns}
              rows={data?.products ?? []}
              rowKey={(row) => row.product}
              loading={query.isFetching}
              caption="Wallet overview by product"
              emptyTitle="No wallets yet"
              emptyDescription="Wallets appear here after the first wallet is created."
            />
          </div>
        </>
      )}
    </div>
  );
}
