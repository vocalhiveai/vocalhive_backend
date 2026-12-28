import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceWalletRevenue from '@/components/finance/FinanceWalletRevenue';

export const metadata: Metadata = { title: 'Wallet Revenue · Finance' };

export default function FinanceWalletRevenuePage() {
  return (
    <Suspense fallback={null}>
      <FinanceWalletRevenue />
    </Suspense>
  );
}
