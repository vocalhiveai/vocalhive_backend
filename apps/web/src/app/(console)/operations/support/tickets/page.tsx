import { Suspense } from 'react';
import type { Metadata } from 'next';
import SupportTickets from '@/components/operations/SupportTickets';

export const metadata: Metadata = { title: 'Support Tickets · Operations' };

export default function SupportTicketsPage() {
  return (
    <Suspense fallback={null}>
      <SupportTickets />
    </Suspense>
  );
}
