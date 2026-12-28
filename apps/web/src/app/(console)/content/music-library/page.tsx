import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MusicLibrary } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Music Library · Content' };

export default function MusicLibraryPage() {
  return (
    <Suspense fallback={null}>
      <MusicLibrary />
    </Suspense>
  );
}
