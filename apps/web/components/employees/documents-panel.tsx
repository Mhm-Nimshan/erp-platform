'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Trash2, Upload } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, downloadUrl, listOf } from '@/lib/api';
import type { DocumentRow } from '@/lib/types';
import { formatBytes, formatDateTime } from '@/lib/utils';

/** Documents owned by an employee (`ownerType=employee`). Download goes through the authorised API route. */
export function DocumentsPanel({ employeeId, canUpload }: { employeeId: string; canUpload: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const input = React.useRef<HTMLInputElement>(null);
  const [toDelete, setToDelete] = React.useState<DocumentRow | null>(null);
  const key = ['documents', 'employee', employeeId];
  const docs = useQuery({ queryKey: key, queryFn: async () => (await listOf<DocumentRow>('/documents', { ownerType: 'employee', ownerId: employeeId, pageSize: 100 })).items });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('ownerType', 'employee');
      form.append('ownerId', employeeId);
      form.append('file', file);
      return api.upload('/documents', form);
    },
    onSuccess: async () => {
      toast.success('Document uploaded');
      await qc.invalidateQueries({ queryKey: key });
    },
    onError: toast.error,
    onSettled: () => {
      if (input.current) input.current.value = '';
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/documents/${id}`),
    onSuccess: async () => {
      toast.success('Document deleted');
      setToDelete(null);
      await qc.invalidateQueries({ queryKey: key });
    },
    onError: toast.error,
  });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>Documents</CardTitle>
        {canUpload ? (
          <div>
            <Input ref={input} id="doc-file" type="file" className="sr-only" aria-label="Choose a document to upload" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); }} />
            <Button size="sm" variant="secondary" loading={upload.isPending} onClick={() => input.current?.click()}>
              <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Upload
            </Button>
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="p-0 sm:p-0">
        {docs.isPending ? <TableSkeleton rows={3} cols={4} /> : null}
        {docs.isError ? <ErrorState error={docs.error} onRetry={() => void docs.refetch()} /> : null}
        {docs.data?.length === 0 ? <EmptyState title="No documents" description="Contracts, certificates and IDs uploaded for this employee appear here." /> : null}
        {docs.data && docs.data.length > 0 ? (
          <ul className="divide-y divide-border text-sm">
            {docs.data.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <span><span className="font-medium">{d.filename}</span><br /><span className="text-xs text-muted-foreground">{formatBytes(d.size)} | {formatDateTime(d.createdAt)}</span></span>
                <span className="flex gap-1">
                  <a href={downloadUrl(d.id)} download className="inline-flex h-8 items-center gap-1 rounded-md border border-input px-3 text-xs font-medium hover:bg-muted" aria-label={`Download ${d.filename}`}>
                    <Download className="h-3.5 w-3.5" aria-hidden="true" /> Download
                  </a>
                  {canUpload ? <Button size="sm" variant="ghost" aria-label={`Delete ${d.filename}`} onClick={() => setToDelete(d)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
      <ConfirmDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)} title="Delete document" description={`Delete ${toDelete?.filename ?? ''}? This cannot be undone.`} confirmLabel="Delete" destructive loading={remove.isPending} onConfirm={() => remove.mutate(toDelete!.id)} />
    </Card>
  );
}
