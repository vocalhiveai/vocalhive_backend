import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MixhiveDjs } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Mixhive DJs · Content' };

export default function MixhiveDjsPage() {
  return (
    <Suspense fallback={null}>
      <MixhiveDjs />
    </Suspense>
  );
}
