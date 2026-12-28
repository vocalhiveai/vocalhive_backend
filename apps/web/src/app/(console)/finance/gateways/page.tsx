import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceGateways from '@/components/finance/FinanceGateways';

export const metadata: Metadata = { title: 'Payment Gateways · Finance' };

export default function FinanceGatewaysPage() {
  return (
    <Suspense fallback={null}>
      <FinanceGateways />
    </Suspense>
  );
}
