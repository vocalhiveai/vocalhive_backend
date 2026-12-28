import { Suspense } from 'react';
import type { Metadata } from 'next';
import { EngagementContests } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'VR Contests · Engagement' };

export default function EngagementContestsPage() {
  return (
    <Suspense fallback={null}>
      <EngagementContests />
    </Suspense>
  );
}
