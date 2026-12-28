import { Suspense } from 'react';
import type { Metadata } from 'next';
import { EngagementGiftCategories } from '@/components/content/ContentPages';

export const metadata: Metadata = { title: 'Gift Categories & Pricing · Engagement' };

export default function EngagementGiftCategoriesPage() {
  return (
    <Suspense fallback={null}>
      <EngagementGiftCategories />
    </Suspense>
  );
}
