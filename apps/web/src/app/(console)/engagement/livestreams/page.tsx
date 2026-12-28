import { Suspense } from 'react';
import type { Metadata } from 'next';
import { EngagementLivestreams } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Livestreams · Engagement' };

export default function EngagementLivestreamsPage() {
  return (
    <Suspense fallback={null}>
      <EngagementLivestreams />
    </Suspense>
  );
}
