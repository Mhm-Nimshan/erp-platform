'use client';

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import type { PageMeta } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { cn } from '@/lib/utils';

export interface Column<T> {
  key: string;
  header: string;
  /** API sort field; when set the header becomes a sort button. */
  sortKey?: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
}

export interface TableQuery {
  page: number;
  pageSize: number;
  /** `field` ascending or `-field` descending, as the API expects. */
  sort?: string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  meta?: PageMeta | null;
  query: TableQuery;
  /** Merges a change into the URL state; changing sort or page size resets the page. */
  onQueryChange: (patch: Partial<TableQuery>) => void;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  rowKey: (row: T) => string;
  caption: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
}

export function DataTable<T>({
  columns, rows, meta, query, onQueryChange, loading, error, onRetry, rowKey, caption, emptyTitle = 'Nothing to show', emptyDescription, emptyAction,
}: DataTableProps<T>) {
  const sortField = query.sort?.replace(/^-/, '');
  const desc = query.sort?.startsWith('-') ?? false;

  const toggleSort = (key: string) => {
    if (sortField !== key) onQueryChange({ sort: key, page: 1 });
    else if (!desc) onQueryChange({ sort: `-${key}`, page: 1 });
    else onQueryChange({ sort: undefined, page: 1 });
  };

  if (error) return <ErrorState error={error} onRetry={onRetry} />;

  const total = meta?.total ?? rows?.length ?? 0;
  const totalPages = meta?.totalPages ?? 1;
  const from = total === 0 ? 0 : (query.page - 1) * query.pageSize + 1;
  const to = Math.min(total, query.page * query.pageSize);

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[40rem] border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              {columns.map((c) => {
                const active = c.sortKey !== undefined && sortField === c.sortKey;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={cn('px-3 py-2 font-medium', c.className)}
                    aria-sort={c.sortKey ? (active ? (desc ? 'descending' : 'ascending') : 'none') : undefined}
                  >
                    {c.sortKey ? (
                      <button type="button" className="inline-flex items-center gap-1 rounded uppercase hover:text-foreground" onClick={() => toggleSort(c.sortKey!)}>
                        {c.header}
                        {active ? desc ? <ArrowDown className="h-3 w-3" aria-hidden="true" /> : <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows?.map((row) => (
              <tr key={rowKey(row)} className="border-b border-border last:border-0 hover:bg-muted/50">
                {columns.map((c) => (
                  <td key={c.key} className={cn('px-3 py-2.5 align-middle', c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {loading && !rows ? <TableSkeleton cols={columns.length} /> : null}
      {!loading && rows && rows.length === 0 ? <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} /> : null}
      <div className="flex flex-col items-start justify-between gap-3 border-t border-border px-3 py-2.5 text-sm sm:flex-row sm:items-center" aria-busy={loading || undefined}>
        <p className="text-muted-foreground" aria-live="polite">
          {total === 0 ? 'No results' : `Showing ${from}-${to} of ${total}`}
        </p>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-muted-foreground">
            Rows
            <Select
              aria-label="Rows per page"
              className="h-8 w-20"
              value={query.pageSize}
              onChange={(e) => onQueryChange({ pageSize: Number(e.target.value), page: 1 })}
            >
              {[10, 25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
          <Button variant="secondary" size="icon" className="h-8 w-8" aria-label="Previous page" disabled={query.page <= 1 || loading} onClick={() => onQueryChange({ page: query.page - 1 })}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span className="min-w-16 text-center text-muted-foreground">
            {query.page} / {totalPages}
          </span>
          <Button variant="secondary" size="icon" className="h-8 w-8" aria-label="Next page" disabled={query.page >= totalPages || loading} onClick={() => onQueryChange({ page: query.page + 1 })}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
