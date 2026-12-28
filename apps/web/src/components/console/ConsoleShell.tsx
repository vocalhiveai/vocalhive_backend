'use client';

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiRequest, describeApiError, type MeResult } from '@/lib/api-client';
import Sidebar from './Sidebar';
import Topbar from './Topbar';

export default function ConsoleShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const me = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiRequest<MeResult>('/auth/me'),
    retry: false,
  });

  const logout = useMutation({
    mutationFn: () => apiRequest<unknown>('/auth/logout', { method: 'POST' }),
    onSuccess: () => toast.success('Signed out.'),
    onError: (caught) => toast.error(describeApiError(caught)),
    onSettled: () => {
      router.replace('/login');
      router.refresh();
    },
  });

  useEffect(() => {
    if (me.isError) {
      router.replace('/login');
      router.refresh();
    }
  }, [me.isError, router]);

  if (me.isLoading || me.isError || !me.data) {
    return (
      <div className="console-boot" role="status">
        <span className="setup-spinner setup-spinner-lg" aria-hidden="true" />
        <p>{me.isError ? 'Opening sign in…' : 'Loading your console…'}</p>
      </div>
    );
  }

  return (
    <div className="console-shell">
      <Sidebar permissions={me.data.permissions} />
      <div className="console-main">
        <Topbar
          admin={me.data.admin}
          permissions={me.data.permissions}
          onLogout={() => logout.mutate()}
          loggingOut={logout.isPending}
        />
        <main className="console-content" id="console-content">
          {children}
        </main>
      </div>
    </div>
  );
}
