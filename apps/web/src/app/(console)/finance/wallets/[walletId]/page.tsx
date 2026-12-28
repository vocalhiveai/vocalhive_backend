import { Suspense } from 'react';
import type { Metadata } from 'next';
import FinanceWalletDetail from '@/components/finance/FinanceWalletDetail';

export const metadata: Metadata = { title: 'Wallet Detail · Finance' };

export default async function FinanceWalletDetailPage({ params }: { params: Promise<{ walletId: string }> }) {
  const { walletId } = await params;
  return (
    <Suspense fallback={null}>
      <FinanceWalletDetail walletId={walletId} />
    </Suspense>
  );
}
