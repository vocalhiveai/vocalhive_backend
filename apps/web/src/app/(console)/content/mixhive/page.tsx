import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MixhiveOverview } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Mixhive · Content' };

export default function MixhivePage() {
  return (
    <Suspense fallback={null}>
      <MixhiveOverview />
    </Suspense>
  );
}
