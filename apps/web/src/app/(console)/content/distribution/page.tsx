import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Distribution } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Distribution · Content' };

export default function DistributionPage() {
  return (
    <Suspense fallback={null}>
      <Distribution />
    </Suspense>
  );
}
