import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MixhiveBusiness } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Mixhive Business · Content' };

export default function MixhiveBusinessPage() {
  return (
    <Suspense fallback={null}>
      <MixhiveBusiness />
    </Suspense>
  );
}
