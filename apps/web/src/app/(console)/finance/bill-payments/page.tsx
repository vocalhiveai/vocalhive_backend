import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceBillPayments from '@/components/finance/FinanceBillPayments';

export const metadata: Metadata = { title: 'Bill Payments · Finance' };

export default function FinanceBillPaymentsPage() {
  return (
    <Suspense fallback={null}>
      <FinanceBillPayments />
    </Suspense>
  );
}
