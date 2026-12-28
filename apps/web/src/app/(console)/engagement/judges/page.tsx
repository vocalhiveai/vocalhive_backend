import { Suspense } from 'react';
import type { Metadata } from 'next';
import { EngagementJudges } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Judges · Engagement' };

export default function EngagementJudgesPage() {
  return (
    <Suspense fallback={null}>
      <EngagementJudges />
    </Suspense>
  );
}
