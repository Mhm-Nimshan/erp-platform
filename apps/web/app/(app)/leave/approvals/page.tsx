'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import * as React from 'react';
import { PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card, CardContent, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, api } from '@/lib/api';
import type { InboxItem } from '@/lib/types';
import { formatDateTime, humanize } from '@/lib/utils';

export const INBOX_KEY = ['workflows', 'inbox'] as const;

interface Detail {
  requesterName: string | null;
  tasks: { userName: string | null; status: string }[];
  actions: { action: string; actorName: string | null; comment: string | null; at: string }[];
}

function InstanceDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['workflows', 'instance', id], queryFn: async () => (await api.get<Detail>(`/workflows/instances/${id}`)).data });
  if (q.isPending) return <p className="text-xs text-muted-foreground">Loading history...</p>;
  if (q.isError) return <p className="text-xs text-destructive">Could not load history.</p>;
  return (
    <div className="mt-2 text-xs text-muted-foreground">
      <p>Requested by {q.data.requesterName ?? 'unknown'}</p>
      {q.data.actions.length > 0 ? (
        <ul className="mt-1 list-disc pl-4">
          {q.data.actions.map((a, i) => <li key={i}>{humanize(a.action)} by {a.actorName ?? 'system'} on {formatDateTime(a.at)}{a.comment ? `: ${a.comment}` : ''}</li>)}
        </ul>
      ) : null}
    </div>
  );
}

export default function ApprovalsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [decision, setDecision] = React.useState<{ item: InboxItem; kind: 'approve' | 'reject' } | null>(null);
  const [comment, setComment] = React.useState('');
  const [commentError, setCommentError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const inbox = useQuery({ queryKey: INBOX_KEY, queryFn: async () => (await api.get<InboxItem[]>('/workflows/inbox')).data, refetchInterval: 30_000 });

  const act = useMutation({
    mutationFn: (v: { item: InboxItem; kind: 'approve' | 'reject'; comment: string }) =>
      api.post(`/workflows/instances/${v.item.id}/act`, { decision: v.kind, ...(v.comment ? { comment: v.comment } : {}) }),
    onSuccess: async (_r, v) => {
      toast.success(v.kind === 'approve' ? 'Approved' : 'Rejected');
      setDecision(null);
      setComment('');
      await qc.invalidateQueries({ queryKey: INBOX_KEY });
      await qc.invalidateQueries({ queryKey: ['leave'] });
      await qc.invalidateQueries({ queryKey: ['dash'] });
    },
    onError: async (e) => {
      // The request may have been settled elsewhere (cancelled, decided by someone else): refresh and say so.
      if (e instanceof ApiError && (e.status === 409 || e.status === 403 || e.status === 404)) await qc.invalidateQueries({ queryKey: INBOX_KEY });
      toast.error(e);
      setDecision(null);
    },
  });

  const submit = () => {
    if (!decision) return;
    if (decision.kind === 'reject' && !comment.trim()) {
      setCommentError('A reason is required when rejecting.');
      return;
    }
    setCommentError(null);
    act.mutate({ ...decision, comment: comment.trim() });
  };

  return (
    <>
      <PageHeader title="Approvals" description="Requests waiting for your decision, including those delegated to you." />
      {inbox.isPending ? <PageSkeleton /> : null}
      {inbox.isError ? <ErrorState error={inbox.error} onRetry={() => void inbox.refetch()} /> : null}
      {inbox.data?.length === 0 ? <Card><EmptyState title="Nothing waiting for you" description="New requests that need your approval appear here." /></Card> : null}
      <ul className="space-y-3">
        {inbox.data?.map((i) => (
          <li key={i.taskId}>
            <Card>
              <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-medium">{i.label}</p>
                  <p className="text-sm text-muted-foreground">{humanize(i.entityType)} | step {i.currentStep?.name ?? '-'} | waiting since {formatDateTime(i.since)}{i.source === 'delegated' ? ' | delegated to you' : ''}</p>
                  <button type="button" className="mt-1 text-xs text-primary hover:underline" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? null : i.id)}>{open === i.id ? 'Hide details' : 'Show details'}</button>
                  {open === i.id ? <InstanceDetail id={i.id} /> : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <StatusBadge status={i.status} />
                  <Button size="sm" onClick={() => { setDecision({ item: i, kind: 'approve' }); setComment(''); setCommentError(null); }} aria-label={`Approve ${i.label}`}><Check className="h-4 w-4" aria-hidden="true" /> Approve</Button>
                  <Button size="sm" variant="destructive" onClick={() => { setDecision({ item: i, kind: 'reject' }); setComment(''); setCommentError(null); }} aria-label={`Reject ${i.label}`}><X className="h-4 w-4" aria-hidden="true" /> Reject</Button>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
      <Dialog open={decision !== null} onOpenChange={(o) => !o && setDecision(null)}>
        <DialogContent title={decision?.kind === 'approve' ? 'Approve request' : 'Reject request'} description={decision?.item.label}>
          <label htmlFor="decision-comment" className="text-sm font-medium">{decision?.kind === 'reject' ? 'Reason (required)' : 'Comment (optional)'}</label>
          <Textarea id="decision-comment" className="mt-1" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} aria-invalid={commentError ? true : undefined} aria-describedby={commentError ? 'decision-error' : undefined} />
          {commentError ? <p id="decision-error" role="alert" className="mt-1 text-xs text-destructive">{commentError}</p> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDecision(null)}>Cancel</Button>
            <Button variant={decision?.kind === 'reject' ? 'destructive' : 'default'} loading={act.isPending} onClick={submit}>{decision?.kind === 'approve' ? 'Approve' : 'Reject'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
