import { Suspense } from 'react';
import type { Metadata } from 'next';
import SupportTicketDetail from '@/components/operations/SupportTicketDetail';

export const metadata: Metadata = { title: 'Ticket Detail · Operations' };

export default async function SupportTicketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={null}>
      <SupportTicketDetail ticketId={id} />
    </Suspense>
  );
}
