import { Suspense } from 'react';
import type { Metadata } from 'next';
import Subscriptions from '@/components/operations/Subscriptions';

export const metadata: Metadata = { title: 'Subscriptions · Operations' };

export default function SubscriptionsPage() {
  return (
    <Suspense fallback={null}>
      <Subscriptions />
    </Suspense>
  );
}
