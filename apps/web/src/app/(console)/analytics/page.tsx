import type { Metadata } from 'next';
import PlatformAnalytics from '@/components/overview/PlatformAnalytics';

export const metadata: Metadata = { title: 'Platform Analytics · Overview' };

export default function AnalyticsPage() {
  return <PlatformAnalytics />;
}
