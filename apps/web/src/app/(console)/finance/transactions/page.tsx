import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceTransactions from '@/components/finance/FinanceTransactions';

export const metadata: Metadata = { title: 'Wallet Transactions · Finance' };

export default function FinanceTransactionsPage() {
  return (
    <Suspense fallback={null}>
      <FinanceTransactions />
    </Suspense>
  );
}
