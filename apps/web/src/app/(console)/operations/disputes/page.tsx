import { Suspense } from 'react';
import type { Metadata } from 'next';
import Disputes from '@/components/operations/Disputes';

export const metadata: Metadata = { title: 'Dispute Centre · Operations' };

export default function DisputesPage() {
  return (
    <Suspense fallback={null}>
      <Disputes />
    </Suspense>
  );
}
