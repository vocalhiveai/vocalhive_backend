import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MixhiveLiveShows } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Mixhive Live Shows · Content' };

export default function MixhiveLiveShowsPage() {
  return (
    <Suspense fallback={null}>
      <MixhiveLiveShows />
    </Suspense>
  );
}
