import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceWalletsOverview from '@/components/finance/FinanceWalletsOverview';

export const metadata: Metadata = { title: 'Wallet Overview · Finance' };

export default function FinanceWalletsPage() {
  return (
    <Suspense fallback={null}>
      <FinanceWalletsOverview />
    </Suspense>
  );
}
