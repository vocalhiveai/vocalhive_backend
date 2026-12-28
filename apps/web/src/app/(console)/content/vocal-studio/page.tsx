import { Suspense } from 'react';
import type { Metadata } from 'next';
import { StudioOverview } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Vocal Studio · Content' };

export default function VocalStudioPage() {
  return (
    <Suspense fallback={null}>
      <StudioOverview />
    </Suspense>
  );
}
