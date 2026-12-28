import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceWalletList from '@/components/finance/FinanceWalletList';

export const metadata: Metadata = { title: 'Cash Wallets · Finance' };

export default function FinanceCashWalletsPage() {
  return (
    <Suspense fallback={null}>
      <FinanceWalletList kind="cash" />
    </Suspense>
  );
}
