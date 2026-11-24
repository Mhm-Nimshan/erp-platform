'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { SequenceRow } from '@/lib/types';

const schema = z.object({
  prefix: z.string().regex(/^[A-Z0-9/_-]{0,10}$/, 'Up to 10 upper-case letters, digits, - _ or /'),
  padding: z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 12, 'Whole number from 1 to 12'),
  resetPeriod: z.enum(['never', 'yearly']),
});
type Values = z.infer<typeof schema>;

function SequenceDialog({ row, open, onOpenChange }: { row: SequenceRow; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { prefix: row.prefix, padding: String(row.padding), resetPeriod: row.resetPeriod } });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.put(`/sequences/${row.key}`, { prefix: v.prefix, padding: Number(v.padding), resetPeriod: v.resetPeriod });
      toast.success('Numbering updated for future documents');
      await qc.invalidateQueries({ queryKey: ['sequences'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Numbering: ${row.description}`} description="Only future numbers change; numbers already issued are never rewritten.">
        <form onSubmit={submit} noValidate className="grid gap-3">
          <Field label="Prefix" htmlFor="seq-prefix" error={errors.prefix}><Input {...fieldAria('seq-prefix', errors.prefix)} {...register('prefix')} /></Field>
          <Field label="Digits" htmlFor="seq-pad" error={errors.padding} required><Input inputMode="numeric" {...fieldAria('seq-pad', errors.padding)} {...register('padding')} /></Field>
          <Field label="Restart numbering" htmlFor="seq-reset" error={errors.resetPeriod}><Select {...fieldAria('seq-reset', errors.resetPeriod)} {...register('resetPeriod')}><option value="never">Never</option><option value="yearly">Every year</option></Select></Field>
          <FormError message={error} />
          <DialogFooter><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={isSubmitting}>Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SequencesPanel() {
  const [editing, setEditing] = React.useState<SequenceRow | null>(null);
  const q = useQuery({ queryKey: ['sequences'], queryFn: async () => (await api.get<SequenceRow[]>('/sequences')).data });
  return (
    <Card>
      {q.isPending ? <TableSkeleton cols={5} /> : null}
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.data ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[38rem] text-sm">
            <caption className="sr-only">Document number sequences</caption>
            <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">{['Document', 'Key', 'Next number', 'Issued', 'Restarts', ''].map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {q.data.map((s) => (
                <tr key={s.key} className="border-b border-border last:border-0">
                  <td className="px-3 py-2.5">{s.description} {s.customized ? <Badge tone="info" className="ml-1">customised</Badge> : null}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">{s.key}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">{s.next}</td>
                  <td className="px-3 py-2.5">{s.issued}</td>
                  <td className="px-3 py-2.5">{s.resetPeriod === 'yearly' ? 'Every year' : 'Never'}</td>
                  <td className="px-3 py-2.5"><Button size="sm" variant="ghost" aria-label={`Edit numbering for ${s.description}`} onClick={() => setEditing(s)}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {editing ? <SequenceDialog row={editing} open onOpenChange={(o) => !o && setEditing(null)} /> : null}
    </Card>
  );
}
