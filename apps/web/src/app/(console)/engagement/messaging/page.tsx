import { Suspense } from 'react';
import type { Metadata } from 'next';
import { EngagementMessaging } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Messaging & Social · Engagement' };

export default function EngagementMessagingPage() {
  return (
    <Suspense fallback={null}>
      <EngagementMessaging />
    </Suspense>
  );
}
