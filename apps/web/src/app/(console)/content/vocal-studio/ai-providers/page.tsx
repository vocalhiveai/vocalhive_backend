import { Suspense } from 'react';
import type { Metadata } from 'next';
import { StudioProviders } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'AI Providers · Vocal Studio' };

export default function VocalStudioProvidersPage() {
  return (
    <Suspense fallback={null}>
      <StudioProviders />
    </Suspense>
  );
}
