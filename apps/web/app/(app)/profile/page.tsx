'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AddressesAndContacts } from '@/components/employees/addresses-contacts';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ErrorState, PageSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, api } from '@/lib/api';
import type { EmployeeDetail } from '@/lib/types';
import { formatDate, humanize } from '@/lib/utils';

export const selfSchema = z.object({
  preferredName: z.string().max(80),
  personalEmail: z.string().refine((v) => v === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Enter a valid email address'),
  phone: z.string().refine((v) => v === '' || /^\+?[0-9 ()-]{7,20}$/.test(v), 'Enter a valid phone number'),
});
type Values = z.infer<typeof selfSchema>;

function SelfForm({ e }: { e: EmployeeDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const initial: Values = { preferredName: e.preferredName ?? '', personalEmail: e.personalEmail ?? '', phone: e.phone ?? '' };
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting, isDirty } } = useForm<Values>({ resolver: zodResolver(selfSchema), defaultValues: initial });
  const submit = handleSubmit(async (v) => {
    setError(null);
    const body: Record<string, string | null> = {};
    for (const k of Object.keys(v) as (keyof Values)[]) if (v[k] !== initial[k]) body[k] = v[k] === '' ? null : v[k];
    try {
      await api.patch('/me/employee', body);
      toast.success('Profile updated');
      await qc.invalidateQueries({ queryKey: ['me-employee'] });
    } catch (err) {
      setError(applyServerErrors(err, setField, Object.keys(v)));
    }
  });
  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2" aria-label="My details">
      <Field label="Preferred name" htmlFor="p-pref" error={errors.preferredName}><Input {...fieldAria('p-pref', errors.preferredName)} {...register('preferredName')} /></Field>
      <Field label="Phone" htmlFor="p-phone" error={errors.phone}><Input type="tel" {...fieldAria('p-phone', errors.phone)} {...register('phone')} /></Field>
      <Field label="Personal email" htmlFor="p-email" error={errors.personalEmail} className="sm:col-span-2"><Input type="email" {...fieldAria('p-email', errors.personalEmail)} {...register('personalEmail')} /></Field>
      <div className="sm:col-span-2"><FormError message={error} /></div>
      <div className="sm:col-span-2"><Button type="submit" loading={isSubmitting} disabled={!isDirty}>Save changes</Button></div>
    </form>
  );
}

function Profile() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['me-employee'], queryFn: async () => (await api.get<EmployeeDetail>('/me/employee')).data });
  if (q.isPending) return <PageSkeleton />;
  if (q.isError) {
    const noRecord = q.error instanceof ApiError && q.error.code === 'NO_EMPLOYEE_RECORD';
    return noRecord ? <Card><CardContent><p className="text-sm">Your login is not linked to an employee record. Ask HR to link it.</p></CardContent></Card> : <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  }
  const e = q.data;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between"><CardTitle>{e.fullName}</CardTitle><StatusBadge status={e.status} /></CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {[['Employee number', e.employeeNo], ['Designation', e.designation.name], ['Department', e.department.name], ['Branch', e.branch.name], ['Reports to', e.manager?.fullName ?? '-'], ['Type', humanize(e.employmentType)], ['Hired', formatDate(e.hireDate)], ['Work email', e.workEmail ?? '-']].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-border py-1.5"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">Contact HR to change anything that is not editable below.</p>
        </CardContent>
      </Card>
      <Card><CardHeader><CardTitle>My details</CardTitle></CardHeader><CardContent><SelfForm key={`${e.phone}${e.personalEmail}${e.preferredName}`} e={e} /></CardContent></Card>
      <AddressesAndContacts base="/me/employee" addresses={e.addresses} contacts={e.emergencyContacts} canEdit canRemoveAddress={false} onChanged={() => void qc.invalidateQueries({ queryKey: ['me-employee'] })} />
    </div>
  );
}

export default function ProfilePage() {
  return (
    <RequirePermission anyOf={['ess.access']}>
      <PageHeader title="My profile" description="Keep your contact details and emergency contacts up to date." />
      <Profile />
    </RequirePermission>
  );
}
