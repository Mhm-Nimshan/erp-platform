'use client';

import * as React from 'react';
import { NotAuthorized } from '@/components/layout/app-shell';
import { useSession } from '@/lib/session';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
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
