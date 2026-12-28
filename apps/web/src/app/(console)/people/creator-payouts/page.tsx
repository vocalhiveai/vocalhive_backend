import { Suspense } from 'react';
import type { Metadata } from 'next';
import PeoplePayouts from '@/components/people/PeoplePayouts';

export const metadata: Metadata = { title: 'Creator Payouts · People & Access' };

export default function PeoplePayoutsPage() {
  return (
    <Suspense fallback={null}>
      <PeoplePayouts />
    </Suspense>
  );
}
