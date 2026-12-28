import { Suspense } from 'react';
import type { Metadata } from 'next';
import { EngagementGifts } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Gifts · Engagement' };

export default function EngagementGiftsPage() {
  return (
    <Suspense fallback={null}>
      <EngagementGifts />
    </Suspense>
  );
}
