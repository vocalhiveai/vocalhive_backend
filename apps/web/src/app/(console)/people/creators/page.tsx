import { Suspense } from 'react';
import type { Metadata } from 'next';
import PeopleCreators from '@/components/people/PeopleCreators';

export const metadata: Metadata = { title: 'Creators · People & Access' };

export default function PeopleCreatorsPage() {
  return (
    <Suspense fallback={null}>
      <PeopleCreators />
    </Suspense>
  );
}
