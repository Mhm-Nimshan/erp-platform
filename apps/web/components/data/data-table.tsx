'use client';

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Rows3,
} from 'lucide-react';
import * as React from 'react';
import type { PageMeta } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { cn } from '@/lib/utils';

export interface Column<T> {
  key: string;
  header: string;
  /** API sort field; when set the header becomes a sort button. */
  sortKey?: string;
  cell: (row: T) => React.ReactNode;
  /** Optional plain-text extractor used for CSV export. */
  exportValue?: (row: T) => string | number | null | undefined;
  /** Optional default hidden state for configurable columns. */
  defaultHidden?: boolean;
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
  /** Optional filename (without .csv) to enable one-click CSV export of visible rows & columns. */
  exportFilename?: string;
  /** Optional contextual bulk-action bar displayed above the table when rows are selected. */
  bulkActions?: React.ReactNode;
  /** Hide the utility toolbar (column visibility / density) if a compact embedded table is desired. */
  hideToolbar?: boolean;
}

function escapeCsvCell(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).filter(Boolean).join(' ');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return '';
}

export function DataTable<T>({
  columns,
  rows,
  meta,
  query,
  onQueryChange,
  loading,
  error,
  onRetry,
  rowKey,
  caption,
  emptyTitle = 'Nothing to show',
  emptyDescription,
  emptyAction,
  exportFilename,
  bulkActions,
  hideToolbar = false,
}: DataTableProps<T>) {
  const sortField = query.sort?.replace(/^-/, '');
  const desc = query.sort?.startsWith('-') ?? false;

  const [hiddenKeys, setHiddenKeys] = React.useState<Set<string>>(
    () => new Set(columns.filter((c) => c.defaultHidden).map((c) => c.key)),
  );
  const [compact, setCompact] = React.useState(false);

  const toggleableColumns = React.useMemo(
    () => columns.filter((c) => c.header.trim().length > 0),
    [columns],
  );

  const visibleColumns = React.useMemo(
    () => columns.filter((c) => !hiddenKeys.has(c.key)),
    [columns, hiddenKeys],
  );

  const toggleColumn = (key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (visibleColumns.length > 1) next.add(key);
      return next;
    });
  };

  const exportCsv = () => {
    if (!rows || rows.length === 0) return;
    const exportCols = visibleColumns.filter((c) => c.header.trim().length > 0);
    const headerRow = exportCols.map((c) => escapeCsvCell(c.header)).join(',');
    const bodyRows = rows.map((row) =>
      exportCols
        .map((c) => {
          const val = c.exportValue ? c.exportValue(row) : extractNodeText(c.cell(row));
          return escapeCsvCell(val);
        })
        .join(','),
    );
    const csv = [headerRow, ...bodyRows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exportFilename || caption.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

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
  const showToolbar = !hideToolbar && (toggleableColumns.length >= 4 || Boolean(exportFilename) || Boolean(bulkActions));

  return (
    <div className="relative">
      {loading && rows ? (
        <div className="absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden bg-primary/15" aria-hidden="true">
          <div className="h-full w-1/3 animate-pulse bg-primary" />
        </div>
      ) : null}

      {showToolbar ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-muted/20 px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-2">{bulkActions}</div>
          <div className="ml-auto flex items-center gap-1.5">
            {exportFilename ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                disabled={!rows || rows.length === 0}
                onClick={exportCsv}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export CSV
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              aria-pressed={compact}
              onClick={() => setCompact((c) => !c)}
              title={compact ? 'Switch to comfortable rows' : 'Switch to compact rows'}
            >
              <Rows3 className="h-3.5 w-3.5" aria-hidden="true" />
              {compact ? 'Compact' : 'Standard'}
            </Button>
            {toggleableColumns.length >= 4 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground">
                    <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Columns
                    {hiddenKeys.size > 0 ? (
                      <span className="rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary">
                        {toggleableColumns.length - hiddenKeys.size}/{toggleableColumns.length}
                      </span>
                    ) : null}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel>Toggle columns</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {toggleableColumns.map((c) => (
                    <DropdownMenuCheckboxItem
                      key={c.key}
                      checked={!hiddenKeys.has(c.key)}
                      onCheckedChange={() => toggleColumn(c.key)}
                    >
                      {c.header}
                    </DropdownMenuCheckboxItem>
                  ))}
                  {hiddenKeys.size > 0 ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => setHiddenKeys(new Set())}>Show all columns</DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="max-h-[72vh] overflow-auto">
        <table className="w-full min-w-[40rem] border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur-xs">
            <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {visibleColumns.map((c) => {
                const active = c.sortKey !== undefined && sortField === c.sortKey;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={cn('px-3.5 py-2.5 font-semibold', c.className)}
                    aria-sort={c.sortKey ? (active ? (desc ? 'descending' : 'ascending') : 'none') : undefined}
                  >
                    {c.sortKey ? (
                      <button
                        type="button"
                        className={cn(
                          'inline-flex cursor-pointer items-center gap-1 rounded uppercase transition-colors hover:text-foreground',
                          active && 'text-primary',
                        )}
                        onClick={() => toggleSort(c.sortKey!)}
                      >
                        {c.header}
                        {active ? (
                          desc ? (
                            <ArrowDown className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ArrowUp className="h-3 w-3" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-45" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/75 bg-card">
            {rows?.map((row) => (
              <tr key={rowKey(row)} className="transition-colors hover:bg-muted/45">
                {visibleColumns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      'px-3.5 align-middle',
                      compact ? 'py-1.5 text-xs' : 'py-2.5 text-sm',
                      c.className,
                    )}
                  >
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {loading && !rows ? <TableSkeleton cols={visibleColumns.length} /> : null}
      {!loading && rows && rows.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
      ) : null}

      <div
        className="no-print flex flex-col items-start justify-between gap-3 border-t border-border bg-muted/20 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:text-sm"
        aria-busy={loading || undefined}
      >
        <p className="text-muted-foreground tabular-nums" aria-live="polite">
          {total === 0 ? 'No results' : `Showing ${from}-${to} of ${total}`}
        </p>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-muted-foreground">
            Rows
            <Select
              aria-label="Rows per page"
              className="h-8 w-20 text-xs"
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
          <Button
            variant="secondary"
            size="icon-sm"
            aria-label="Previous page"
            disabled={query.page <= 1 || loading}
            onClick={() => onQueryChange({ page: query.page - 1 })}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <span className="min-w-16 text-center text-xs font-medium text-muted-foreground tabular-nums">
            {query.page} / {totalPages}
          </span>
          <Button
            variant="secondary"
            size="icon-sm"
            aria-label="Next page"
            disabled={query.page >= totalPages || loading}
            onClick={() => onQueryChange({ page: query.page + 1 })}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
