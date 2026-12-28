import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MixhiveBattles } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Mixhive Battles · Content' };

export default function MixhiveBattlesPage() {
  return (
    <Suspense fallback={null}>
      <MixhiveBattles />
    </Suspense>
  );
}
