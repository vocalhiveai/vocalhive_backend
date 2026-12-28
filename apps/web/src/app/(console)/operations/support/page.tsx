import { Suspense } from 'react';
import type { Metadata } from 'next';
import Support from '@/components/operations/Support';

export const metadata: Metadata = { title: 'Customer Support · Operations' };

export default function SupportPage() {
  return (
    <Suspense fallback={null}>
      <Support />
    </Suspense>
  );
}
