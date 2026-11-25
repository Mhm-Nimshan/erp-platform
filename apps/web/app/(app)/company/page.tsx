'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ErrorState, PageSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { ME_KEY, useSession } from '@/lib/session';
import type { CompanyDetail } from '@/lib/types';
import { formatDateTime } from '@/lib/utils';

const schema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(150),
  timezone: z.string().refine((v) => { try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; } }, 'Enter a valid IANA time zone, e.g. Asia/Colombo'),
});
type Values = z.infer<typeof schema>;

function CompanyForm({ company, canEdit }: { company: CompanyDetail; canEdit: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting, isDirty } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: company.name, timezone: company.timezone } });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.patch('/companies/current', v);
      toast.success('Company updated');
      await qc.invalidateQueries({ queryKey: ['company'] });
      await qc.invalidateQueries({ queryKey: ME_KEY });
    } catch (e) {
      setError(applyServerErrors(e, setField, ['name', 'timezone']));
    }
  });
  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2" aria-label="Company details">
      <Field label="Company name" htmlFor="c-name" error={errors.name} required><Input readOnly={!canEdit} {...fieldAria('c-name', errors.name)} {...register('name')} /></Field>
      <Field label="Time zone" htmlFor="c-tz" error={errors.timezone} hint="Used for today's date in leave and employment rules."><Input readOnly={!canEdit} {...fieldAria('c-tz', errors.timezone)} {...register('timezone')} /></Field>
      <Field label="Base currency" htmlFor="c-cur" hint="Fixed when the company is created."><Input id="c-cur" value={company.baseCurrency} readOnly /></Field>
      <Field label="Created" htmlFor="c-created"><Input id="c-created" value={formatDateTime(company.createdAt)} readOnly /></Field>
      <div className="sm:col-span-2"><FormError message={error} /></div>
      {canEdit ? <div className="sm:col-span-2"><Button type="submit" loading={isSubmitting} disabled={!isDirty}>Save changes</Button></div> : null}
    </form>
  );
}

export default function CompanyPage() {
  const { can } = useSession();
  const q = useQuery({ queryKey: ['company'], queryFn: async () => (await api.get<CompanyDetail>('/companies/current')).data });
  return (
    <>
      <PageHeader title="Company" description="The company you are working in. Use the switcher in the top bar to change company." />
      <Card>
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent>
          {q.isPending ? <PageSkeleton /> : null}
          {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
          {q.data ? <CompanyForm key={q.data.updatedAt} company={q.data} canEdit={can('companies.manage')} /> : null}
        </CardContent>
      </Card>
    </>
  );
}
