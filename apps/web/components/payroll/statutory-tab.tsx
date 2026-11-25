'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import { formatMoney, type StatutoryRule } from './types';

const RATE_RE = /^\d{1,3}(\.\d{1,6})?$/;
const MONEY_RE = /^\d{1,15}(\.\d{1,4})?$/;

const ruleSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/, '2-40 letters, digits, "_" or "-"'),
  name: z.string().trim().min(2).max(120),
  ruleType: z.enum(['percentage_employee', 'percentage_employer', 'progressive_tax']),
  baseType: z.enum(['gross', 'basic', 'statutory_base', 'taxable']),
  ratePercent: z.string(),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid effective date'),
  effectiveTo: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid end date'),
});
type RuleValues = z.infer<typeof ruleSchema>;

function StatutoryRuleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const [brackets, setBrackets] = React.useState<{ min: string; max: string; ratePercent: string }[]>([
    { min: '0', max: '100000', ratePercent: '0' },
    { min: '100000', max: '', ratePercent: '6' },
  ]);

  const { register, control, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<RuleValues>({
    resolver: zodResolver(ruleSchema),
    defaultValues: {
      code: '',
      name: '',
      ruleType: 'percentage_employee',
      baseType: 'statutory_base',
      ratePercent: '8',
      effectiveFrom: todayIso(),
      effectiveTo: '',
    },
  });

  const ruleType = useWatch({ control, name: 'ruleType' });

  const submit = handleSubmit(async (v) => {
    setError(null);
    const isProgressive = v.ruleType === 'progressive_tax';
    if (!isProgressive && !RATE_RE.test(v.ratePercent.trim())) {
      setField('ratePercent', { message: 'Enter a percentage from 0 to 100' });
      return;
    }
    if (isProgressive) {
      if (brackets.length === 0) {
        setError('Add at least one tax bracket.');
        return;
      }
      for (const b of brackets) {
        if (!MONEY_RE.test(b.min) || (b.max !== '' && !MONEY_RE.test(b.max)) || !RATE_RE.test(b.ratePercent)) {
          setError('Check that all bracket min, max, and rate values are valid numbers.');
          return;
        }
      }
    }

    try {
      await api.post('/payroll/statutory-rules', {
        code: v.code.trim().toUpperCase(),
        name: v.name,
        ruleType: v.ruleType,
        baseType: v.baseType,
        effectiveFrom: v.effectiveFrom,
        ...(v.effectiveTo ? { effectiveTo: v.effectiveTo } : {}),
        ...(isProgressive
          ? {
              ratePercent: null,
              brackets: brackets.map((b) => ({
                min: b.min,
                max: b.max.trim() === '' ? null : b.max.trim(),
                ratePercent: b.ratePercent,
              })),
            }
          : { ratePercent: v.ratePercent.trim() }),
      });
      toast.success('Statutory rule created');
      await qc.invalidateQueries({ queryKey: ['payroll', 'statutory-rules'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" title="New statutory rule" description="Configure data-driven EPF, ETF, PAYE or other statutory deductions with effective dates.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Code" htmlFor="sr-code" error={errors.code} required hint="e.g. EPF_EE, ETF_ER, PAYE">
            <Input {...fieldAria('sr-code', errors.code)} {...register('code')} />
          </Field>
          <Field label="Name" htmlFor="sr-name" error={errors.name} required>
            <Input {...fieldAria('sr-name', errors.name)} {...register('name')} placeholder="EPF Employee 8%" />
          </Field>
          <Field label="Rule type" htmlFor="sr-type" error={errors.ruleType} required>
            <Select {...fieldAria('sr-type', errors.ruleType)} {...register('ruleType')}>
              <option value="percentage_employee">Employee percentage deduction</option>
              <option value="percentage_employer">Employer percentage contribution</option>
              <option value="progressive_tax">Progressive tax brackets</option>
            </Select>
          </Field>
          <Field label="Calculation base" htmlFor="sr-base" error={errors.baseType} required>
            <Select {...fieldAria('sr-base', errors.baseType)} {...register('baseType')}>
              <option value="statutory_base">Statutory base</option>
              <option value="taxable">Taxable income</option>
              <option value="gross">Gross pay</option>
              <option value="basic">Basic salary</option>
            </Select>
          </Field>
          {ruleType !== 'progressive_tax' ? (
            <Field label="Rate (%)" htmlFor="sr-rate" error={errors.ratePercent} required className="sm:col-span-2">
              <Input inputMode="decimal" placeholder="8" {...fieldAria('sr-rate', errors.ratePercent)} {...register('ratePercent')} />
            </Field>
          ) : (
            <div className="space-y-2 sm:col-span-2">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">Tax brackets (monthly)</p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setBrackets((prev) => [...prev, { min: prev[prev.length - 1]?.max || '0', max: '', ratePercent: '0' }])}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add bracket
                </Button>
              </div>
              {brackets.map((b, idx) => (
                <div key={idx} className="grid grid-cols-[1fr_1fr_5.5rem_2rem] items-center gap-2">
                  <Input
                    aria-label={`Bracket ${idx + 1} min`}
                    placeholder="Min"
                    inputMode="decimal"
                    value={b.min}
                    onChange={(e) => setBrackets((p) => p.map((x, i) => (i === idx ? { ...x, min: e.target.value } : x)))}
                  />
                  <Input
                    aria-label={`Bracket ${idx + 1} max`}
                    placeholder="Max (blank = ∞)"
                    inputMode="decimal"
                    value={b.max}
                    onChange={(e) => setBrackets((p) => p.map((x, i) => (i === idx ? { ...x, max: e.target.value } : x)))}
                  />
                  <Input
                    aria-label={`Bracket ${idx + 1} rate`}
                    placeholder="Rate %"
                    inputMode="decimal"
                    value={b.ratePercent}
                    onChange={(e) => setBrackets((p) => p.map((x, i) => (i === idx ? { ...x, ratePercent: e.target.value } : x)))}
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Remove bracket"
                    disabled={brackets.length <= 1}
                    onClick={() => setBrackets((p) => p.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          <Field label="Effective from" htmlFor="sr-from" error={errors.effectiveFrom} required>
            <Input type="date" {...fieldAria('sr-from', errors.effectiveFrom)} {...register('effectiveFrom')} />
          </Field>
          <Field label="Effective to" htmlFor="sr-to" error={errors.effectiveTo} hint="Blank means ongoing">
            <Input type="date" {...fieldAria('sr-to', errors.effectiveTo)} {...register('effectiveTo')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create rule</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StatutoryRulesTab() {
  const { can } = useSession();
  const canProcess = can('payroll.process');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: 'code' });
  const [createOpen, setCreateOpen] = React.useState(false);

  const rulesQuery = useQuery({
    queryKey: ['payroll', 'statutory-rules', tableQuery],
    queryFn: async () => listOf<StatutoryRule>('/payroll/statutory-rules', { ...tableQuery, includeInactive: true }),
  });

  const columns: Column<StatutoryRule>[] = [
    {
      key: 'code',
      header: 'Code',
      sortKey: 'code',
      cell: (r) => (
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-xs font-medium">{r.code}</span>
          {r.isDemoSeed ? <Badge tone="warning">Demo</Badge> : null}
        </div>
      ),
    },
    { key: 'name', header: 'Rule Name', sortKey: 'name', cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'type', header: 'Type', cell: (r) => <Badge tone="info">{humanize(r.ruleType)}</Badge> },
    { key: 'base', header: 'Base', cell: (r) => humanize(r.baseType) },
    {
      key: 'rate',
      header: 'Rate / Brackets',
      cell: (r) =>
        r.ruleType === 'progressive_tax' ? (
          <div className="space-y-0.5 text-xs tabular-nums">
            {r.brackets.map((b, i) => (
              <p key={i}>
                {formatMoney(b.min)} — {b.max ? formatMoney(b.max) : '∞'}: <strong>{formatDecimal(b.ratePercent)}%</strong>
              </p>
            ))}
          </div>
        ) : (
          <span className="font-medium tabular-nums">{formatDecimal(r.ratePercent)}%</span>
        ),
    },
    {
      key: 'effective',
      header: 'Effective Period',
      sortKey: 'effectiveFrom',
      cell: (r) => `${formatDate(r.effectiveFrom)} — ${r.effectiveTo ? formatDate(r.effectiveTo) : 'Ongoing'}`,
    },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.isActive ? 'active' : 'inactive'} /> },
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Statutory Rules (EPF / ETF / PAYE)</CardTitle>
            <CardDescription>
              All statutory rates and tax brackets are effective-dated configuration. Verify rates against current tax law before approving payroll.
            </CardDescription>
          </div>
          {canProcess ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Statutory Rule
            </Button>
          ) : null}
        </CardHeader>
        <DataTable
          columns={columns}
          rows={rulesQuery.data?.items}
          meta={rulesQuery.data?.meta}
          query={tableQuery}
          onQueryChange={(p) => setTableQuery((q) => ({ ...q, ...p }))}
          loading={rulesQuery.isPending}
          error={rulesQuery.error}
          onRetry={() => void rulesQuery.refetch()}
          rowKey={(r) => r.id}
          caption="Statutory rules"
          emptyTitle="No statutory rules configured"
        />
      </Card>

      {createOpen ? <StatutoryRuleDialog open onOpenChange={setCreateOpen} /> : null}
    </div>
  );
}
