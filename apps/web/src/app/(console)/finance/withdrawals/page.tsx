import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceWithdrawals from '@/components/finance/FinanceWithdrawals';

export const metadata: Metadata = { title: 'Withdrawals · Finance' };

export default function FinanceWithdrawalsPage() {
  return (
    <Suspense fallback={null}>
      <FinanceWithdrawals />
    </Suspense>
  );
}
