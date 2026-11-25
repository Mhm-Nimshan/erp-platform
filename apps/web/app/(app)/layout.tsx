'use client';

import { AppShell } from '@/components/layout/app-shell';
import { PageSkeleton } from '@/components/ui/states';
import { SessionProvider } from '@/lib/session';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider
      fallback={
        <div className="mx-auto max-w-3xl p-8">
          <PageSkeleton />
        </div>
      }
    >
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
