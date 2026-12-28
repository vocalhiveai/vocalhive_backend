import type { Metadata } from 'next';
import { Suspense } from 'react';
import PlatformAuditLogs from '@/components/platform/AuditLogs';

export const metadata: Metadata = { title: 'Audit Logs · Platform' };

export default function PlatformAuditLogsPage() {
  return (
    <Suspense fallback={null}>
      <PlatformAuditLogs />
    </Suspense>
  );
}
