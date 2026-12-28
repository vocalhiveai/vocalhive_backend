import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MixhiveRescue } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Mixhive Rescue · Content' };

export default function MixhiveRescuePage() {
  return (
    <Suspense fallback={null}>
      <MixhiveRescue />
    </Suspense>
  );
}
