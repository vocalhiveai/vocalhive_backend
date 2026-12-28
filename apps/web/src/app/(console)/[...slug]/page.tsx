import type { Metadata } from 'next';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { findNavItemByPath } from '@/lib/contracts';
import ModuleWorkspace from '@/components/console/ModuleWorkspace';

interface PageProps {
  params: Promise<{ slug: string[] }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const pathname = `/${slug.join('/')}`;
  const match = findNavItemByPath(pathname);
  return { title: match ? `${match.tab?.label ?? match.item.label} · ${match.group.label}` : 'Console' };
}

export default async function ConsoleModulePage({ params }: PageProps) {
  const { slug } = await params;
  const pathname = `/${slug.join('/')}`;
  const match = findNavItemByPath(pathname);
  if (!match) notFound();

  return (
    <Suspense fallback={<div className="console-page">Loading page…</div>}>
      <ModuleWorkspace match={match} />
    </Suspense>
  );
}
