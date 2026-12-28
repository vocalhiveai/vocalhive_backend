import { Suspense } from 'react';
import type { Metadata } from 'next';
import { ContentModeration } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Content Moderation · Content' };

export default function ContentModerationPage() {
  return (
    <Suspense fallback={null}>
      <ContentModeration />
    </Suspense>
  );
}
