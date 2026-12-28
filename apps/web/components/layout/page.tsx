'use client';

import * as React from 'react';
import { NotAuthorized } from '@/components/layout/app-shell';
import { useSession } from '@/lib/session';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-sm">{description}</p> : null}
      </div>
      {actions ? <div className="no-print flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Renders children only when the user holds one of the permissions; the API still enforces them. */
export function RequirePermission({ anyOf, children }: { anyOf: string[]; children: React.ReactNode }) {
  const { canAny } = useSession();
  if (!canAny(...anyOf)) return <NotAuthorized />;
  return <>{children}</>;
}

export function Can({ anyOf, children }: { anyOf: string[]; children: React.ReactNode }) {
  const { canAny } = useSession();
  return canAny(...anyOf) ? <>{children}</> : null;
}
