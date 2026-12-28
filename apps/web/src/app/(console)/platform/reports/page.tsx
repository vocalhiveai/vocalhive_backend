import { Suspense } from 'react';
import type { Metadata } from 'next';
import Reports from '@/components/reports/Reports';

export const metadata: Metadata = { title: 'Reports & BI · Platform' };

export default function ReportsPage() {
  return (
    <Suspense fallback={null}>
      <Reports />
    </Suspense>
  );
}
