import type { Metadata } from 'next';
import { Suspense } from 'react';
import PlatformSecurity from '@/components/platform/Security';

export const metadata: Metadata = { title: 'Security · Platform' };

export default function PlatformSecurityPage() {
  return (
    <Suspense fallback={null}>
      <PlatformSecurity />
    </Suspense>
  );
}
