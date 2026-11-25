'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { EmployeePicker } from '@/components/data/pickers';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { previewWorkingDays } from '@/lib/leave';
import { useLeaveTypes } from '@/lib/queries';
import { useSession } from '@/lib/session';
import type { Holiday, LeaveRequest, Setting } from '@/lib/types';
import { todayIso } from '@/lib/utils';

export const applySchema = z
  .object({
    leaveTypeId: z.string().min(1, 'Choose a leave type'),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the first day'),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the last day'),
    halfDay: z.enum(['', 'morning', 'afternoon']),
    reason: z.string().max(1000, 'At most 1000 characters'),
    employeeId: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.startDate && v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'The last day cannot be before the first day' });
    if (v.halfDay && v.startDate !== v.endDate) ctx.addIssue({ code: 'custom', path: ['halfDay'], message: 'A half day needs a single date' });
  });
export type ApplyValues = z.infer<typeof applySchema>;

export function ApplyForm({ onApplied }: { onApplied?: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { can } = useSession();
  const [formError, setFormError] = React.useState<string | null>(null);
  const types = useLeaveTypes();
  const { register, handleSubmit, control, reset, setError, formState: { errors, isSubmitting } } = useForm<ApplyValues>({
    resolver: zodResolver(applySchema),
    defaultValues: { leaveTypeId: '', startDate: todayIso(), endDate: todayIso(), halfDay: '', reason: '', employeeId: '' },
  });
  const v = useWatch({ control });
  const year = v.startDate ? Number(v.startDate.slice(0, 4)) : new Date().getFullYear();
  const startDate = v.startDate ?? '';
  const endDate = v.endDate ?? '';
  const holidays = useQuery({ queryKey: ['holidays', year], enabled: year >= 2000, queryFn: async () => (await api.get<Holiday[]>('/holidays', { year })).data });
  const settings = useQuery({ queryKey: ['settings'], queryFn: async () => (await api.get<Setting[]>('/settings')).data });
  const weekend = (settings.data?.find((s) => s.key === 'leave.weekendDays')?.value as string[] | undefined) ?? ['saturday', 'sunday'];
  const type = types.data?.find((t) => t.id === v.leaveTypeId);
  const preview = previewWorkingDays(startDate, endDate, weekend, (holidays.data ?? []).map((h) => h.date), v.halfDay || null);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const body = { leaveTypeId: values.leaveTypeId, startDate: values.startDate, endDate: values.endDate, ...(values.halfDay ? { halfDay: values.halfDay } : {}), ...(values.reason ? { reason: values.reason } : {}), ...(values.employeeId ? { employeeId: values.employeeId } : {}) };
      const r = await api.post<LeaveRequest>('/leave/requests', body);
      toast.success(`Request ${r.data.requestNo} submitted for approval`);
      reset({ ...values, reason: '', halfDay: '' });
      await qc.invalidateQueries({ queryKey: ['leave'] });
      onApplied?.();
    } catch (e) {
      setFormError(applyServerErrors(e, setError, Object.keys(values)));
    }
  });

  return (
    <Card>
      <CardHeader><CardTitle>Apply for leave</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2" aria-label="Apply for leave">
          <Field label="Leave type" htmlFor="leaveTypeId" error={errors.leaveTypeId} required>
            <Select {...fieldAria('leaveTypeId', errors.leaveTypeId)} {...register('leaveTypeId')}>
              <option value="">Select a leave type</option>
              {types.data?.filter((t) => t.isActive).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
          <Field label="Half day" htmlFor="halfDay" error={errors.halfDay} hint={type && !type.allowHalfDay ? 'This leave type does not allow half days.' : 'Only for a single date.'}>
            <Select {...fieldAria('halfDay', errors.halfDay)} {...register('halfDay')}>
              <option value="">Full day(s)</option>
              {!type || type.allowHalfDay ? <option value="morning">Morning</option> : null}
              {!type || type.allowHalfDay ? <option value="afternoon">Afternoon</option> : null}
            </Select>
          </Field>
          <Field label="From" htmlFor="startDate" error={errors.startDate} required><Input type="date" {...fieldAria('startDate', errors.startDate)} {...register('startDate')} /></Field>
          <Field label="To" htmlFor="endDate" error={errors.endDate} required><Input type="date" {...fieldAria('endDate', errors.endDate)} {...register('endDate')} /></Field>
          {can('leave.manage') ? (
            <Field label="On behalf of" htmlFor="employeeId" error={errors.employeeId} hint="HR can file leave for another employee (past dates allowed). Leave empty to apply for yourself." className="sm:col-span-2">
              <Controller control={control} name="employeeId" render={({ field }) => <EmployeePicker id="employeeId" value={field.value} onChange={(id) => field.onChange(id)} />} />
            </Field>
          ) : null}
          <Field label="Reason" htmlFor="reason" error={errors.reason} className="sm:col-span-2"><Textarea {...fieldAria('reason', errors.reason)} {...register('reason')} /></Field>
          <div className="sm:col-span-2" aria-live="polite" data-testid="leave-preview">
            {preview.error ? (
              <p className="text-sm text-warning">{preview.error}</p>
            ) : (
              <p className="text-sm">
                This will use <strong>{preview.days}</strong> working day{preview.days === 1 ? '' : 's'}
                {preview.skipped.length > 0 ? <span className="text-muted-foreground"> ({preview.skipped.filter((s) => s.reason === 'weekend').length} weekend and {preview.skipped.filter((s) => s.reason === 'holiday').length} holiday day(s) not counted)</span> : null}.
                <span className="block text-xs text-muted-foreground">Estimate only; the server calculates the final figure.</span>
              </p>
            )}
          </div>
          <div className="sm:col-span-2"><FormError message={formError} /></div>
          <div className="sm:col-span-2"><Button type="submit" loading={isSubmitting}>Submit request</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}
