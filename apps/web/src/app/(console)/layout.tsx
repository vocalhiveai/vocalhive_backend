import type { ReactNode } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { COOKIE_NAMES } from '@/lib/contracts';
import ConsoleShell from '@/components/console/ConsoleShell';

/** Server-side guard: the console requires an access or refresh session cookie. */
export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const store = await cookies();
  const hasSession = store.has(COOKIE_NAMES.access) || store.has(COOKIE_NAMES.refresh);
  if (!hasSession) redirect('/login');
  return <ConsoleShell>{children}</ConsoleShell>;
}
