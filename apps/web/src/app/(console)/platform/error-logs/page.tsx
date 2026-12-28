import type { Metadata } from 'next';
import { Suspense } from 'react';
import PlatformErrorLogs from '@/components/platform/ErrorLogs';

export const metadata: Metadata = { title: 'Error Logs · Platform' };

export default function PlatformErrorLogsPage() {
  return (
    <Suspense fallback={null}>
      <PlatformErrorLogs />
    </Suspense>
  );
}
