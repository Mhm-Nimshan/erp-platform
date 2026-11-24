'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';
import type { TableQuery } from '@/components/data/data-table';

export interface UrlTable<F extends string> {
  query: TableQuery;
  q: string;
  filters: Record<F, string>;
  /** Params to hand straight to the API (page, pageSize, sort, q and non-empty filters). */
  apiParams: Record<string, string | number | undefined>;
  setQuery: (patch: Partial<TableQuery>) => void;
  setQ: (q: string) => void;
  setFilter: (key: F, value: string) => void;
  reset: () => void;
}

/** Table state (page, page size, sort, search, filters) lives in the URL so views can be shared and survive reloads. */
export function useUrlTable<F extends string>(filterKeys: readonly F[], defaults: { pageSize?: number; sort?: string } = {}): UrlTable<F> {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  const page = Math.max(1, Number(sp.get('page') ?? 1) || 1);
  const rawSize = Number(sp.get('pageSize') ?? defaults.pageSize ?? 25) || 25;
  const pageSize = [10, 25, 50, 100].includes(rawSize) ? rawSize : 25;
  const sort = sp.get('sort') ?? defaults.sort;
  const q = sp.get('q') ?? '';
  const filters = Object.fromEntries(filterKeys.map((k) => [k, sp.get(k) ?? ''])) as Record<F, string>;

  const write = React.useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      const next = new URLSearchParams(sp.toString());
      mutate(next);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [sp, router, pathname],
  );

  const setQuery = React.useCallback(
    (patch: Partial<TableQuery>) =>
      write((n) => {
        if (patch.page !== undefined) (patch.page <= 1 ? n.delete('page') : n.set('page', String(patch.page)));
        if (patch.pageSize !== undefined) n.set('pageSize', String(patch.pageSize));
        if ('sort' in patch) (patch.sort ? n.set('sort', patch.sort) : n.delete('sort'));
      }),
    [write],
  );
  const setQ = React.useCallback((value: string) => write((n) => { (value ? n.set('q', value) : n.delete('q')); n.delete('page'); }), [write]);
  const setFilter = React.useCallback((key: F, value: string) => write((n) => { (value ? n.set(key, value) : n.delete(key)); n.delete('page'); }), [write]);
  const reset = React.useCallback(() => write((n) => { for (const k of [...n.keys()]) n.delete(k); }), [write]);

  const apiParams: Record<string, string | number | undefined> = { page, pageSize, sort, q: q || undefined };
  for (const k of filterKeys) if (filters[k]) apiParams[k] = filters[k];

  return { query: { page, pageSize, sort }, q, filters, apiParams, setQuery, setQ, setFilter, reset };
}
