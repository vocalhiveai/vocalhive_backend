import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceBillRevenue from '@/components/finance/FinanceBillRevenue';

export const metadata: Metadata = { title: 'Revenue Dashboard · Finance' };

export default function FinanceBillRevenuePage() {
  return (
    <Suspense fallback={null}>
      <FinanceBillRevenue />
    </Suspense>
  );
}
