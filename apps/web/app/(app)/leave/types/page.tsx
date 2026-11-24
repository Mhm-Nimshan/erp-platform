'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card, Badge, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, api } from '@/lib/api';
import { LOOKUP_KEY } from '@/lib/queries';
import { useSession } from '@/lib/session';
import type { LeaveType } from '@/lib/types';
import { formatDecimal, humanize } from '@/lib/utils';

const dec = (max: number) => z.string().refine((v) => v === '' || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= max), `Enter a number from 0 to ${max} with at most 2 decimals`);
const schema = z.object({
  code: z.string(),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  isPaid: z.boolean(),
  annualDays: dec(366),
  accrualMethod: z.enum(['upfront', 'monthly']),
  carryForwardMax: dec(366),
  allowHalfDay: z.boolean(),
  maxConsecutiveDays: z.string().refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 366), 'Whole number from 1 to 366'),
  requiresApproval: z.boolean(),
});
type Values = z.infer<typeof schema>;

function TypeDialog({ row, open, onOpenChange }: { row: LeaveType | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const [active, setActive] = React.useState(true);
  const { register, handleSubmit, reset, setError: setField, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: blank() });
  function blank(r?: LeaveType | null): Values {
    return { code: r?.code ?? '', name: r?.name ?? '', isPaid: r?.isPaid ?? true, annualDays: r ? formatDecimal(r.annualDays) : '0', accrualMethod: r?.accrualMethod ?? 'upfront', carryForwardMax: r ? formatDecimal(r.carryForwardMax) : '0', allowHalfDay: r?.allowHalfDay ?? true, maxConsecutiveDays: r?.maxConsecutiveDays ? String(r.maxConsecutiveDays) : '', requiresApproval: r?.requiresApproval ?? true };
  }
  React.useEffect(() => {
    if (open) {
      reset(blank(row));
      setActive(row?.isActive ?? true);
      setError(null);
    }
  }, [open, row, reset]);

  const submit = handleSubmit(async (v) => {
    setError(null);
    const body = { name: v.name, isPaid: v.isPaid, annualDays: Number(v.annualDays || 0), accrualMethod: v.accrualMethod, carryForwardMax: Number(v.carryForwardMax || 0), allowHalfDay: v.allowHalfDay, requiresApproval: v.requiresApproval };
    try {
      if (row) await api.patch(`/leave-types/${row.id}`, { ...body, version: row.version, isActive: active, maxConsecutiveDays: v.maxConsecutiveDays ? Number(v.maxConsecutiveDays) : null });
      else await api.post('/leave-types', { code: v.code, ...body, ...(v.maxConsecutiveDays ? { maxConsecutiveDays: Number(v.maxConsecutiveDays) } : {}) });
      toast.success(`Leave type ${row ? 'updated' : 'created'}`);
      await qc.invalidateQueries({ queryKey: ['leave-types'] });
      await qc.invalidateQueries({ queryKey: LOOKUP_KEY });
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VERSION_MISMATCH') {
        await qc.invalidateQueries({ queryKey: ['leave-types'] });
        setError('Someone else changed this leave type. Close this window and open it again.');
        return;
      }
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={row ? `Edit ${row.name}` : 'New leave type'} description="Entitlement figures are configuration. Verify them against company policy and applicable law before use.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          {!row ? <Field label="Code" htmlFor="lt-code" error={errors.code} required hint="Upper-case, e.g. ANNUAL"><Input {...fieldAria('lt-code', errors.code)} {...register('code')} /></Field> : null}
          <Field label="Name" htmlFor="lt-name" error={errors.name} required><Input {...fieldAria('lt-name', errors.name)} {...register('name')} /></Field>
          <Field label="Annual days" htmlFor="lt-days" error={errors.annualDays} hint="0 means no limit (e.g. unpaid)."><Input inputMode="decimal" {...fieldAria('lt-days', errors.annualDays)} {...register('annualDays')} /></Field>
          <Field label="Accrual" htmlFor="lt-accrual" error={errors.accrualMethod}>
            <Select {...fieldAria('lt-accrual', errors.accrualMethod)} {...register('accrualMethod')}><option value="upfront">Upfront (whole year)</option><option value="monthly">Monthly</option></Select>
          </Field>
          <Field label="Carry forward (max days)" htmlFor="lt-carry" error={errors.carryForwardMax}><Input inputMode="decimal" {...fieldAria('lt-carry', errors.carryForwardMax)} {...register('carryForwardMax')} /></Field>
          <Field label="Max consecutive days" htmlFor="lt-max" error={errors.maxConsecutiveDays} hint="Empty means no cap."><Input inputMode="numeric" {...fieldAria('lt-max', errors.maxConsecutiveDays)} {...register('maxConsecutiveDays')} /></Field>
          <div className="flex flex-col gap-2 text-sm sm:col-span-2">
            <label className="flex items-center gap-2"><Checkbox {...register('isPaid')} /> Paid leave</label>
            <label className="flex items-center gap-2"><Checkbox {...register('allowHalfDay')} /> Allow half days</label>
            <label className="flex items-center gap-2"><Checkbox {...register('requiresApproval')} /> Requires approval</label>
            {row ? <label className="flex items-center gap-2"><Checkbox checked={active} onChange={(e) => setActive(e.target.checked)} /> Active</label> : null}
          </div>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>{row ? 'Save changes' : 'Create leave type'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function LeaveTypesPage() {
  const { can } = useSession();
  const manage = can('leave.manage');
  const [dialog, setDialog] = React.useState<{ row: LeaveType | null } | null>(null);
  const q = useQuery({ queryKey: ['leave-types', manage], queryFn: async () => (await api.get<LeaveType[]>('/leave-types', manage ? { includeInactive: true } : undefined)).data });
  return (
    <>
      <PageHeader title="Leave types" description="What kinds of leave exist and how entitlement works." actions={manage ? <Button onClick={() => setDialog({ row: null })}><Plus className="h-4 w-4" aria-hidden="true" /> New leave type</Button> : null} />
      <Card>
        {q.isPending ? <TableSkeleton cols={6} /> : null}
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
        {q.data?.length === 0 ? <EmptyState title="No leave types yet" /> : null}
        {q.data && q.data.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-sm">
              <caption className="sr-only">Leave types</caption>
              <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">{['Code', 'Name', 'Annual days', 'Accrual', 'Rules', 'Status', ''].map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {q.data.map((t) => (
                  <tr key={t.id} className="border-b border-border last:border-0">
                    <td className="px-3 py-2.5 font-mono text-xs">{t.code}</td>
                    <td className="px-3 py-2.5 font-medium">{t.name}</td>
                    <td className="px-3 py-2.5">{Number(t.annualDays) === 0 ? 'Unlimited' : formatDecimal(t.annualDays)}</td>
                    <td className="px-3 py-2.5">{humanize(t.accrualMethod)}</td>
                    <td className="space-x-1 px-3 py-2.5">
                      <Badge>{t.isPaid ? 'Paid' : 'Unpaid'}</Badge>
                      {t.allowHalfDay ? <Badge>Half days</Badge> : null}
                      {!t.requiresApproval ? <Badge tone="info">No approval</Badge> : null}
                      {t.maxConsecutiveDays ? <Badge>Max {t.maxConsecutiveDays} days</Badge> : null}
                      {Number(t.carryForwardMax) > 0 ? <Badge>Carry {formatDecimal(t.carryForwardMax)}</Badge> : null}
                    </td>
                    <td className="px-3 py-2.5"><StatusBadge status={t.isActive ? 'active' : 'inactive'} /></td>
                    <td className="px-3 py-2.5">{manage ? <Button size="sm" variant="ghost" aria-label={`Edit ${t.name}`} onClick={() => setDialog({ row: t })}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
      {dialog ? <TypeDialog row={dialog.row} open onOpenChange={(o) => !o && setDialog(null)} /> : null}
    </>
  );
}
