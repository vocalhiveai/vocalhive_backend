import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MixhiveAcademy } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Mixhive Academy · Content' };

export default function MixhiveAcademyPage() {
  return (
    <Suspense fallback={null}>
      <MixhiveAcademy />
    </Suspense>
  );
}
