import type { Metadata } from 'next';
import RealTimeActivity from '@/components/overview/RealTimeActivity';

export const metadata: Metadata = { title: 'Real-Time Activity · Overview' };

export default function ActivityPage() {
  return <RealTimeActivity />;
}
