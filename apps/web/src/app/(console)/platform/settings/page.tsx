import type { Metadata } from 'next';
import { Suspense } from 'react';
import PlatformSettings from '@/components/platform/Settings';

export const metadata: Metadata = { title: 'System Settings · Platform' };

export default function PlatformSettingsPage() {
  return (
    <Suspense fallback={null}>
      <PlatformSettings />
    </Suspense>
  );
}
