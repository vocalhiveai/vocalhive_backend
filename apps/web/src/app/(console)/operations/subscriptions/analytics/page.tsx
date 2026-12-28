import { Suspense } from 'react';
import type { Metadata } from 'next';
import Subscriptions from '@/components/operations/Subscriptions';

export const metadata: Metadata = { title: 'Subscription Analytics · Operations' };

export default function SubscriptionAnalyticsPage() {
  return (
    <Suspense fallback={null}>
      <Subscriptions initialTab="analytics" />
    </Suspense>
  );
}
