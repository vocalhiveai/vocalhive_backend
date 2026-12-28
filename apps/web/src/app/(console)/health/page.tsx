import type { Metadata } from 'next';
import SystemHealth from '@/components/overview/SystemHealth';

export const metadata: Metadata = { title: 'System Health · Overview' };

export default function HealthPage() {
  return <SystemHealth />;
}
