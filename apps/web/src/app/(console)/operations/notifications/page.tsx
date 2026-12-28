import { Suspense } from 'react';
import type { Metadata } from 'next';
import Notifications from '@/components/operations/Notifications';

export const metadata: Metadata = { title: 'Notifications · Operations' };

export default function NotificationsPage() {
  return (
    <Suspense fallback={null}>
      <Notifications />
    </Suspense>
  );
}
