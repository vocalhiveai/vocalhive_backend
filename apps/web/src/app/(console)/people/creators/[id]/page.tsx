import { Suspense } from 'react';
import type { Metadata } from 'next';
import PeopleCreatorDetail from '@/components/people/PeopleCreatorDetail';

export const metadata: Metadata = { title: 'Creator detail · People & Access' };

export default async function PeopleCreatorDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={null}>
      <PeopleCreatorDetail creatorId={id} />
    </Suspense>
  );
}
