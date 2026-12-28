import type { Metadata } from 'next';
import { Suspense } from 'react';
import PlatformMonitoring from '@/components/platform/Monitoring';

export const metadata: Metadata = { title: 'System Monitoring · Platform' };

export default function PlatformMonitoringPage() {
  return (
    <Suspense fallback={null}>
      <PlatformMonitoring />
    </Suspense>
  );
}
