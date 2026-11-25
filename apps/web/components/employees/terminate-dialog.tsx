'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { EmployeePicker } from '@/components/data/pickers';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiError, api, apiRequest, type PageMeta } from '@/lib/api';
import type { EmployeeDetail } from '@/lib/types';
import { todayIso } from '@/lib/utils';

const schema = z.object({
  type: z.enum(['resigned', 'terminated']),
  terminationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the last working date'),
  reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(500),
  reassignReportsTo: z.string(),
  revokeAccess: z.boolean(),
});
type Values = z.infer<typeof schema>;

export function TerminateDialog({ employee, open, onOpenChange }: { employee: EmployeeDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  // Active direct reports must be given a new manager in the same request.
  const reports = useQuery({
    queryKey: ['employees', 'reports-of', employee.id],
    enabled: open,
    queryFn: async () => (await apiRequest<unknown[], PageMeta>('/employees', { query: { managerId: employee.id, status: 'active', pageSize: 1 } })).meta?.total ?? 0,
  });
  const { register, handleSubmit, control, setError: setFieldError, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { type: 'resigned', terminationDate: todayIso(), reason: '', reassignReportsTo: '', revokeAccess: true },
  });
  const needsReassign = (reports.data ?? 0) > 0;

  const submit = handleSubmit(async (v) => {
    setError(null);
    if (needsReassign && !v.reassignReportsTo) {
      setFieldError('reassignReportsTo', { type: 'manual', message: `Choose who the ${reports.data} direct report(s) will report to` });
      return;
    }
    try {
      await api.post(`/employees/${employee.id}/terminate`, {
        version: employee.version, type: v.type, terminationDate: v.terminationDate, reason: v.reason, revokeAccess: v.revokeAccess,
        ...(v.reassignReportsTo ? { reassignReportsTo: v.reassignReportsTo } : {}),
      });
      toast.success(`${employee.fullName} has been recorded as ${v.type}`);
      await qc.invalidateQueries({ queryKey: ['employee', employee.id] });
      await qc.invalidateQueries({ queryKey: ['employees'] });
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VERSION_MISMATCH') {
        await qc.invalidateQueries({ queryKey: ['employee', employee.id] });
        setError('This employee was changed by someone else. The latest version has been loaded; review it and try again.');
        return;
      }
      setError(applyServerErrors(e, setFieldError, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`End employment: ${employee.fullName}`} description="This closes the record, removes the person's login access to this company and cannot be undone.">
        <form onSubmit={submit} noValidate className="grid gap-3">
          <Field label="Reason for leaving" htmlFor="term-type" error={errors.type} required>
            <Select {...fieldAria('term-type', errors.type)} {...register('type')}>
              <option value="resigned">Resigned</option>
              <option value="terminated">Terminated</option>
            </Select>
          </Field>
          <Field label="Last working date" htmlFor="term-date" error={errors.terminationDate} hint="Today or earlier." required>
            <Input type="date" max={todayIso()} min={employee.hireDate} {...fieldAria('term-date', errors.terminationDate)} {...register('terminationDate')} />
          </Field>
          <Field label="Notes" htmlFor="term-reason" error={errors.reason} required>
            <Textarea {...fieldAria('term-reason', errors.reason)} {...register('reason')} />
          </Field>
          {needsReassign ? (
            <Field label={`Reassign ${reports.data} direct report(s) to`} htmlFor="term-reassign" error={errors.reassignReportsTo} required>
              <Controller control={control} name="reassignReportsTo" render={({ field }) => (
                <EmployeePicker id="term-reassign" value={field.value} onChange={(id) => field.onChange(id)} excludeId={employee.id} allowNone={false} invalid={!!errors.reassignReportsTo} />
              )} />
            </Field>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox {...register('revokeAccess')} /> Remove this person&apos;s login access to this company
          </label>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="destructive" loading={isSubmitting} disabled={reports.isPending}>End employment</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
