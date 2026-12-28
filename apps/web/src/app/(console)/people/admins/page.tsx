import { Suspense } from 'react';
import type { Metadata } from 'next';
import PeopleAdmins from '@/components/people/PeopleAdmins';

export const metadata: Metadata = { title: 'Admin & Staff · People & Access' };

export default function PeopleAdminsPage() {
  return (
    <Suspense fallback={null}>
      <PeopleAdmins />
    </Suspense>
  );
}
