import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceWalletList from '@/components/finance/FinanceWalletList';

export const metadata: Metadata = { title: 'Coin Wallets · Finance' };

export default function FinanceCoinWalletsPage() {
  return (
    <Suspense fallback={null}>
      <FinanceWalletList kind="coin" />
    </Suspense>
  );
}
