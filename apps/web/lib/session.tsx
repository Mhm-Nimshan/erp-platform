'use client';

import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { ApiError, api, apiRequest, setUnauthorizedHandler } from '@/lib/api';
import type { Profile } from '@/lib/types';

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 10 * 60_000,
        refetchOnWindowFocus: false,
        retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
      },
    },
  });
}

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [client] = React.useState(makeQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export interface SessionValue {
  profile: Profile;
  /** UI hint only: the server remains the authority on every request. */
  can: (permission: string) => boolean;
  canAny: (...permissions: string[]) => boolean;
  switchCompany: (companyId: string) => Promise<void>;
  logout: () => Promise<void>;
}

const SessionCtx = React.createContext<SessionValue | null>(null);

export function permissionChecker(permissions: readonly string[]) {
  const set = new Set(permissions);
  return {
    can: (p: string) => set.has(p),
    canAny: (...ps: string[]) => ps.some((p) => set.has(p)),
  };
}

export const ME_KEY = ['me'] as const;

export function SessionProvider({ children, fallback }: { children: React.ReactNode; fallback: React.ReactNode }) {
  const router = useRouter();
  const qc = useQueryClient();

  React.useEffect(() => {
    setUnauthorizedHandler(() => {
      qc.clear();
      const here = window.location.pathname + window.location.search;
      router.replace(`/login?next=${encodeURIComponent(here)}`);
    });
    return () => setUnauthorizedHandler(null);
  }, [router, qc]);

  const me = useQuery({
    queryKey: ME_KEY,
    queryFn: async () => (await api.get<Profile>('/auth/me')).data,
    staleTime: 5 * 60_000,
  });

  const value = React.useMemo<SessionValue | null>(() => {
    if (!me.data) return null;
    const checks = permissionChecker(me.data.permissions);
    return {
      profile: me.data,
      ...checks,
      switchCompany: async (companyId) => {
        const r = await api.post<Profile>('/auth/switch-company', { companyId });
        // Everything cached belongs to the previous company.
        qc.clear();
        qc.setQueryData(ME_KEY, r.data);
        router.replace('/dashboard');
      },
      logout: async () => {
        try {
          await apiRequest('/auth/logout', { method: 'POST', body: {}, noAuthRedirect: true });
        } finally {
          qc.clear();
          router.replace('/login');
        }
      },
    };
  }, [me.data, qc, router]);

  if (me.isPending) return <>{fallback}</>;
  if (me.isError || !value) {
    if (me.error instanceof ApiError && me.error.status === 401) return <>{fallback}</>; // redirecting
    return (
      <div role="alert" className="mx-auto mt-24 max-w-md rounded-lg border border-border p-6 text-center">
        <p className="font-medium">Could not load your session</p>
        <p className="mt-1 text-sm text-muted-foreground">{me.error instanceof ApiError ? me.error.displayMessage : 'Unknown error'}</p>
        <button type="button" className="mt-4 rounded-md border border-input px-3 py-1.5 text-sm" onClick={() => void me.refetch()}>
          Try again
        </button>
      </div>
    );
  }
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession(): SessionValue {
  const v = React.useContext(SessionCtx);
  if (!v) throw new Error('useSession must be used inside SessionProvider');
  return v;
}
