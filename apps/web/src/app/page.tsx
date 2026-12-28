import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { COOKIE_NAMES } from '@/lib/contracts';

export default async function HomePage() {
  const store = await cookies();
  const hasSession = store.has(COOKIE_NAMES.access) || store.has(COOKIE_NAMES.refresh);
  redirect(hasSession ? '/dashboard' : '/login');
}
