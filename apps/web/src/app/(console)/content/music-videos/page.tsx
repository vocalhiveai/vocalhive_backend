import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MusicVideos } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Music Videos · Content' };

export default function MusicVideosPage() {
  return (
    <Suspense fallback={null}>
      <MusicVideos />
    </Suspense>
  );
}
