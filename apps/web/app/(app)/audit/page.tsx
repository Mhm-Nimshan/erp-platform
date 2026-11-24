'use client';

import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { CheckCircle2, ChevronDown, ChevronRight, ShieldCheck, XCircle } from 'lucide-react';
import { Suspense } from 'react';
import * as React from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { apiRequest, api, type CursorMeta } from '@/lib/api';
import type { AuditEntry } from '@/lib/types';
import { useUrlTable } from '@/lib/use-table-query';
import { formatDateTime } from '@/lib/utils';

interface VerifyResult {
  ok: boolean;
  checked?: number;
  brokenAtSeq?: number | null;
  [k: string]: unknown;
}

const FILTERS = ['module', 'action', 'entityType', 'entityId', 'userId', 'from', 'to'] as const;
const LABELS: Record<(typeof FILTERS)[number], string> = { module: 'Module', action: 'Action', entityType: 'Entity type', entityId: 'Entity id', userId: 'User id', from: 'From', to: 'To' };

function AuditLog() {
  const t = useUrlTable(FILTERS);
  const [open, setOpen] = React.useState<string | null>(null);
  const params: Record<string, string | number | undefined> = { limit: 50 };
  for (const k of FILTERS) {
    const v = t.filters[k];
    if (!v) continue;
    // Date pickers give a day; the API wants a timestamp. "To" includes the whole day.
    params[k] = k === 'from' ? `${v}T00:00:00.000Z` : k === 'to' ? `${v}T23:59:59.999Z` : v;
  }
  const q = useInfiniteQuery({
    queryKey: ['audit', params],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => apiRequest<AuditEntry[], CursorMeta>('/audit-logs', { query: { ...params, cursor: pageParam } as Record<string, string | number> }),
    getNextPageParam: (last) => last.meta?.nextCursor ?? undefined,
  });
  const verify = useMutation({ mutationFn: async () => (await api.get<VerifyResult>('/audit-logs/verify')).data });
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <>
      <PageHeader
        title="Audit log"
        description="An append-only, hash-chained record of changes in this company. Newest first."
        actions={<Button variant="secondary" loading={verify.isPending} onClick={() => verify.mutate()}><ShieldCheck className="h-4 w-4" aria-hidden="true" /> Verify chain</Button>}
      />
      {verify.data ? (
        <div role="status" className={`mb-4 flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${verify.data.ok ? 'border-success text-success' : 'border-destructive text-destructive'}`}>
          {verify.data.ok ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <XCircle className="h-4 w-4" aria-hidden="true" />}
          {verify.data.ok ? `The audit chain is intact${verify.data.checked !== undefined ? ` (${verify.data.checked} entries checked)` : ''}.` : `The audit chain is BROKEN${verify.data.brokenAtSeq ? ` at entry ${verify.data.brokenAtSeq}` : ''}. History may have been altered; escalate to security.`}
        </div>
      ) : null}
      {verify.isError ? <div role="alert" className="mb-4 text-sm text-destructive">Verification could not run: {verify.error instanceof Error ? verify.error.message : 'error'}</div> : null}
      <Card>
        <div className="grid gap-2 border-b border-border p-3 sm:grid-cols-2 lg:grid-cols-4">
          {FILTERS.map((k) => (
            <label key={k} className="flex flex-col gap-1 text-xs font-medium">
              {LABELS[k]}
              <Input type={k === 'from' || k === 'to' ? 'date' : 'text'} value={t.filters[k]} onChange={(e) => t.setFilter(k, e.target.value)} placeholder={k === 'module' ? 'e.g. employees' : k === 'action' ? 'e.g. create' : undefined} />
            </label>
          ))}
        </div>
        {q.isPending ? <TableSkeleton cols={5} /> : null}
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
        {q.data && rows.length === 0 ? <EmptyState title="No audit entries match" /> : null}
        {rows.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-sm">
              <caption className="sr-only">Audit entries</caption>
              <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground"><th scope="col" className="w-8 px-2 py-2"><span className="sr-only">Expand</span></th><th scope="col" className="px-3 py-2">#</th><th scope="col" className="px-3 py-2">When</th><th scope="col" className="px-3 py-2">Module</th><th scope="col" className="px-3 py-2">Action</th><th scope="col" className="px-3 py-2">Entity</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <React.Fragment key={r.id}>
                    <tr className="border-b border-border hover:bg-muted/50">
                      <td className="px-2 py-2"><button type="button" aria-expanded={open === r.id} aria-label={`Details for entry ${r.seq}`} className="rounded p-1 hover:bg-muted" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}</button></td>
                      <td className="px-3 py-2 font-mono text-xs">{r.seq}</td>
                      <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.createdAt)}</td>
                      <td className="px-3 py-2">{r.module}</td>
                      <td className="px-3 py-2">{r.action}</td>
                      <td className="px-3 py-2">{r.entityType}{r.entityId ? <span className="ml-1 font-mono text-xs text-muted-foreground">{r.entityId.slice(0, 8)}</span> : null}</td>
                    </tr>
                    {open === r.id ? (
                      <tr className="border-b border-border bg-muted/30">
                        <td colSpan={6} className="px-4 py-3 text-xs">
                          <dl className="grid gap-1 sm:grid-cols-[8rem_1fr]">
                            <dt className="text-muted-foreground">User</dt><dd className="font-mono">{r.userId ?? 'system'}</dd>
                            <dt className="text-muted-foreground">Entity id</dt><dd className="font-mono break-all">{r.entityId ?? '-'}</dd>
                            <dt className="text-muted-foreground">IP</dt><dd>{r.ip ?? '-'}</dd>
                            <dt className="text-muted-foreground">Correlation id</dt><dd className="font-mono break-all">{r.correlationId ?? '-'}</dd>
                            <dt className="text-muted-foreground">Hash</dt><dd className="font-mono break-all">{r.hash}</dd>
                            <dt className="text-muted-foreground">Before</dt><dd><pre className="overflow-x-auto whitespace-pre-wrap break-words">{r.before ? JSON.stringify(r.before, null, 2) : '-'}</pre></dd>
                            <dt className="text-muted-foreground">After</dt><dd><pre className="overflow-x-auto whitespace-pre-wrap break-words">{r.after ? JSON.stringify(r.after, null, 2) : '-'}</pre></dd>
                          </dl>
                        </td>
                      </tr>
                    ) : null}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <div className="flex items-center justify-between border-t border-border px-3 py-2.5 text-sm">
          <span className="text-muted-foreground" aria-live="polite">{rows.length} entries loaded</span>
          <Button variant="secondary" size="sm" disabled={!q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{q.hasNextPage ? 'Load older entries' : 'End of log'}</Button>
        </div>
      </Card>
    </>
  );

}

export default function AuditPage() {
  return (
    <RequirePermission anyOf={['audit.view']}>
      <Suspense><AuditLog /></Suspense>
    </RequirePermission>
  );
}
