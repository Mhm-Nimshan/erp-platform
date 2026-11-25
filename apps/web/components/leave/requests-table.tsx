'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, type PageMeta } from '@/lib/api';
import type { LeaveRequest } from '@/lib/types';
import { formatDate, formatDecimal } from '@/lib/utils';

export function useLeaveRequests(params: Record<string, string | number | undefined>, enabled = true) {
  return useQuery({
    queryKey: ['leave', 'requests', params],
    enabled,
    queryFn: () => apiRequest<LeaveRequest[], PageMeta>('/leave/requests', { query: params as Record<string, string | number> }),
    placeholderData: (prev) => prev,
  });
}

/** Requests with a cancel action. The server decides who may cancel what (owner, or HR for started leave). */
export function RequestsTable({
  query, onQueryChange, result, showEmployee, canCancel,
}: {
  query: TableQuery;
  onQueryChange: (p: Partial<TableQuery>) => void;
  result: ReturnType<typeof useLeaveRequests>;
  showEmployee?: boolean;
  canCancel: (r: LeaveRequest) => boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = React.useState<LeaveRequest | null>(null);
  const [comment, setComment] = React.useState('');
  const cancel = useMutation({
    mutationFn: (r: LeaveRequest) => api.post(`/leave/requests/${r.id}/cancel`, comment ? { comment } : {}),
    onSuccess: async () => {
      toast.success('Request cancelled');
      setTarget(null);
      setComment('');
      await qc.invalidateQueries({ queryKey: ['leave'] });
    },
    onError: toast.error,
  });

  const columns: Column<LeaveRequest>[] = [
    { key: 'no', header: 'Request', sortKey: 'requestNo', cell: (r) => <span className="font-mono text-xs">{r.requestNo}</span> },
    ...(showEmployee ? [{ key: 'emp', header: 'Employee', cell: (r: LeaveRequest) => r.employee.fullName }] : []),
    { key: 'type', header: 'Type', cell: (r) => r.leaveType.name },
    { key: 'from', header: 'From', sortKey: 'startDate', cell: (r) => formatDate(r.startDate) },
    { key: 'to', header: 'To', cell: (r) => formatDate(r.endDate) },
    { key: 'days', header: 'Days', cell: (r) => `${formatDecimal(r.days)}${r.halfDay ? ` (${r.halfDay})` : ''}` },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (r) => <StatusBadge status={r.status} /> },
    { key: 'act', header: '', cell: (r) => (canCancel(r) && (r.status === 'pending' || r.status === 'approved') ? <Button size="sm" variant="secondary" onClick={() => setTarget(r)} aria-label={`Cancel ${r.requestNo}`}>Cancel</Button> : null) },
  ];

  return (
    <>
      <DataTable caption="Leave requests" columns={columns} rows={result.data?.data} meta={result.data?.meta} query={query} onQueryChange={onQueryChange} loading={result.isFetching} error={result.error} onRetry={() => void result.refetch()} rowKey={(r) => r.id} emptyTitle="No leave requests" />
      <ConfirmDialog open={target !== null} onOpenChange={(o) => { if (!o) { setTarget(null); setComment(''); } }} title={`Cancel ${target?.requestNo ?? 'request'}`} description="A pending request is withdrawn; approved leave is returned to the balance." confirmLabel="Cancel request" destructive loading={cancel.isPending} onConfirm={() => cancel.mutate(target!)}>
        <label htmlFor="cancel-comment" className="text-sm font-medium">Comment (optional)</label>
        <Textarea id="cancel-comment" className="mt-1" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} />
      </ConfirmDialog>
    </>
  );
}
