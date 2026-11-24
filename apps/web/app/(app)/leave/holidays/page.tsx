'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Holiday } from '@/lib/types';
import { formatDate, humanize } from '@/lib/utils';

const schema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  kind: z.enum(['public', 'company']),
});
type Values = z.infer<typeof schema>;

export default function HolidaysPage() {
  const { can } = useSession();
  const manage = can('leave.manage');
  const qc = useQueryClient();
  const toast = useToast();
  const [year, setYear] = React.useState(new Date().getFullYear());
  const [formError, setFormError] = React.useState<string | null>(null);
  const [toDelete, setToDelete] = React.useState<Holiday | null>(null);
  const q = useQuery({ queryKey: ['holidays', year], queryFn: async () => (await api.get<Holiday[]>('/holidays', { year })).data });
  const { register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { date: '', name: '', kind: 'public' } });

  const add = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await api.post('/holidays', v);
      toast.success('Holiday added');
      reset({ date: '', name: '', kind: v.kind });
      await qc.invalidateQueries({ queryKey: ['holidays'] });
    } catch (e) {
      setFormError(applyServerErrors(e, setError, Object.keys(v)));
    }
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/holidays/${id}`),
    onSuccess: async () => {
      toast.success('Holiday removed. Existing requests keep the days they were charged.');
      setToDelete(null);
      await qc.invalidateQueries({ queryKey: ['holidays'] });
    },
    onError: toast.error,
  });

  return (
    <>
      <PageHeader title="Holidays" description="Public and company holidays are not charged against leave." actions={<Select aria-label="Year" className="w-28" value={year} onChange={(e) => setYear(Number(e.target.value))}>{[year - 1, year, year + 1].filter((v, i, a) => a.indexOf(v) === i).map((y) => <option key={y} value={y}>{y}</option>)}</Select>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          {q.isPending ? <TableSkeleton cols={3} /> : null}
          {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
          {q.data?.length === 0 ? <EmptyState title={`No holidays recorded for ${year}`} /> : null}
          {q.data && q.data.length > 0 ? (
            <table className="w-full text-sm">
              <caption className="sr-only">Holidays {year}</caption>
              <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground"><th scope="col" className="px-3 py-2">Date</th><th scope="col" className="px-3 py-2">Name</th><th scope="col" className="px-3 py-2">Kind</th><th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {q.data.map((h) => (
                  <tr key={h.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-2.5 whitespace-nowrap">{formatDate(h.date)}</td>
                    <td className="px-3 py-2.5">{h.name}</td>
                    <td className="px-3 py-2.5"><Badge tone={h.kind === 'public' ? 'info' : 'neutral'}>{humanize(h.kind)}</Badge></td>
                    <td className="px-3 py-2.5 text-right">{manage ? <Button size="sm" variant="ghost" aria-label={`Remove ${h.name}`} onClick={() => setToDelete(h)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </Card>
        {manage ? (
          <Card>
            <CardHeader><CardTitle>Add a holiday</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={add} noValidate className="grid gap-3" aria-label="Add a holiday">
                <Field label="Date" htmlFor="h-date" error={errors.date} required><Input type="date" {...fieldAria('h-date', errors.date)} {...register('date')} /></Field>
                <Field label="Name" htmlFor="h-name" error={errors.name} required><Input {...fieldAria('h-name', errors.name)} {...register('name')} /></Field>
                <Field label="Kind" htmlFor="h-kind" error={errors.kind}><Select {...fieldAria('h-kind', errors.kind)} {...register('kind')}><option value="public">Public</option><option value="company">Company</option></Select></Field>
                <FormError message={formError} />
                <Button type="submit" loading={isSubmitting}><Plus className="h-4 w-4" aria-hidden="true" /> Add holiday</Button>
              </form>
            </CardContent>
          </Card>
        ) : null}
      </div>
      <ConfirmDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)} title="Remove holiday" description={`Remove ${toDelete?.name ?? ''} (${formatDate(toDelete?.date)})? Leave days charged earlier are not re-priced.`} confirmLabel="Remove" destructive loading={remove.isPending} onConfirm={() => remove.mutate(toDelete!.id)} />
    </>
  );
}
