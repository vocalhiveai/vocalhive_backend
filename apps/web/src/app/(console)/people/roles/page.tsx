import { Suspense } from 'react';
import type { Metadata } from 'next';
import PeopleRoles from '@/components/people/PeopleRoles';

export const metadata: Metadata = { title: 'Roles & Permissions · People & Access' };

export default function PeopleRolesPage() {
  return (
    <Suspense fallback={null}>
      <PeopleRoles />
    </Suspense>
  );
}
