import { Suspense } from 'react';
import type { Metadata } from 'next';
import { MixhiveBookings } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Mixhive Bookings · Content' };

export default function MixhiveBookingsPage() {
  return (
    <Suspense fallback={null}>
      <MixhiveBookings />
    </Suspense>
  );
}
