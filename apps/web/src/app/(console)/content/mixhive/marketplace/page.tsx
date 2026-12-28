import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MixhiveMarketplace } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Mixhive Marketplace · Content' };

export default function MixhiveMarketplacePage() {
  return (
    <Suspense fallback={null}>
      <MixhiveMarketplace />
    </Suspense>
  );
}
