'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Delegation, UserRow } from '@/lib/types';
import { formatDateTime } from '@/lib/utils';

const schema = z.object({
  toUserId: z.string().min(1, 'Choose who will act for you'),
  validFrom: z.string().min(1, 'Choose a start'),
  validTo: z.string().min(1, 'Choose an end'),
}).superRefine((v, ctx) => {
  if (v.validFrom && v.validTo && new Date(v.validTo) <= new Date(v.validFrom)) ctx.addIssue({ code: 'custom', path: ['validTo'], message: 'The end must be after the start' });
});
type Values = z.infer<typeof schema>;

export default function DelegationsPage() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [formError, setFormError] = React.useState<string | null>(null);
  const [revoking, setRevoking] = React.useState<Delegation | null>(null);
  const canListUsers = can('users.view');
  const users = useQuery({ queryKey: ['users', 'pick'], enabled: canListUsers, queryFn: async () => (await listOf<UserRow>('/users', { pageSize: 100, sort: 'fullName' })).items });
  const list = useQuery({ queryKey: ['workflows', 'delegations'], queryFn: async () => (await api.get<Delegation[]>('/workflows/delegations')).data });
  const { register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { toUserId: '', validFrom: '', validTo: '' } });
  const nameOf = (id: string) => users.data?.find((u) => u.id === id)?.fullName ?? id;

  const create = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await api.post('/workflows/delegations', { toUserId: v.toUserId, validFrom: new Date(v.validFrom).toISOString(), validTo: new Date(v.validTo).toISOString() });
      toast.success('Delegation created');
      reset();
      await qc.invalidateQueries({ queryKey: ['workflows', 'delegations'] });
    } catch (e) {
      setFormError(applyServerErrors(e, setError, Object.keys(v)));
    }
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`/workflows/delegations/${id}`),
    onSuccess: async () => { toast.success('Delegation revoked'); setRevoking(null); await qc.invalidateQueries({ queryKey: ['workflows', 'delegations'] }); },
    onError: (e) => { toast.error(e); setRevoking(null); },
  });

  return (
    <>
      <PageHeader title="Delegations" description="While a delegation is active, approvals that would reach you also reach the person you choose." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>My active delegations</CardTitle></CardHeader>
          {list.isPending ? <TableSkeleton rows={3} cols={3} /> : null}
          {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
          {list.data?.length === 0 ? <EmptyState title="No active delegations" /> : null}
          {list.data && list.data.length > 0 ? (
            <ul className="divide-y divide-border text-sm">
              {list.data.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span><span className="font-medium">{nameOf(d.toUserId)}</span><br /><span className="text-muted-foreground">{formatDateTime(d.validFrom)} to {formatDateTime(d.validTo)}</span></span>
                  <Button size="sm" variant="ghost" aria-label={`Revoke delegation to ${nameOf(d.toUserId)}`} onClick={() => setRevoking(d)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
        <Card>
          <CardHeader><CardTitle>Delegate my approvals</CardTitle><CardDescription>Maximum length is set by the server.</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={create} noValidate className="grid gap-3" aria-label="Create delegation">
              <Field label="Delegate to" htmlFor="d-to" error={errors.toUserId} required hint={canListUsers ? undefined : 'You cannot list users, so enter the delegate\'s user id.'}>
                {canListUsers ? <Select {...fieldAria('d-to', errors.toUserId)} {...register('toUserId')}><option value="">Select a user</option>{users.data?.filter((u) => u.status === 'active').map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.email})</option>)}</Select> : <Input {...fieldAria('d-to', errors.toUserId)} {...register('toUserId')} />}
              </Field>
              <Field label="From" htmlFor="d-from" error={errors.validFrom} required><Input type="datetime-local" {...fieldAria('d-from', errors.validFrom)} {...register('validFrom')} /></Field>
              <Field label="Until" htmlFor="d-until" error={errors.validTo} required><Input type="datetime-local" {...fieldAria('d-until', errors.validTo)} {...register('validTo')} /></Field>
              <FormError message={formError} />
              <Button type="submit" loading={isSubmitting}>Create delegation</Button>
            </form>
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog open={revoking !== null} onOpenChange={(o) => !o && setRevoking(null)} title="Revoke delegation" description="The delegate will stop receiving your approvals. Tasks already delegated are not taken back." confirmLabel="Revoke" destructive loading={revoke.isPending} onConfirm={() => revoke.mutate(revoking!.id)} />
    </>
  );
}
