import type { Metadata } from 'next';
import DashboardOverview from '@/components/overview/DashboardOverview';

export const metadata: Metadata = { title: 'Dashboard Overview · Overview' };

export default function DashboardPage() {
  return <DashboardOverview />;
}
