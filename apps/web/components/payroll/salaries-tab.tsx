'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { EmployeeBrief } from '@/lib/types';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import {
  formatMoney,
  type EmployeeSalary,
  type SalaryComponent,
  type SalaryStructure,
} from './types';

const MONEY_RE = /^\d{1,15}(\.\d{1,4})?$/;

const componentSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/, '2-40 letters, digits, "_" or "-"'),
  name: z.string().trim().min(2).max(120),
  kind: z.enum(['earning', 'deduction', 'employer_contribution']),
  calcType: z.enum(['fixed', 'percent_of_basic']),
  defaultValue: z.string().regex(MONEY_RE, 'Enter a valid non-negative amount'),
  isTaxable: z.boolean(),
  isStatutoryBase: z.boolean(),
});
type ComponentValues = z.infer<typeof componentSchema>;

function ComponentDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<ComponentValues>({
    resolver: zodResolver(componentSchema),
    defaultValues: {
      code: '',
      name: '',
      kind: 'earning',
      calcType: 'fixed',
      defaultValue: '0',
      isTaxable: true,
      isStatutoryBase: false,
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/payroll/components', {
        ...v,
        code: v.code.trim().toUpperCase(),
      });
      toast.success('Salary component created');
      await qc.invalidateQueries({ queryKey: ['payroll', 'components'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New salary component" description="Define an earning, deduction, or employer contribution building block.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Code" htmlFor="sc-code" error={errors.code} required hint="Upper-case, e.g. TRANSPORT">
            <Input {...fieldAria('sc-code', errors.code)} {...register('code')} />
          </Field>
          <Field label="Name" htmlFor="sc-name" error={errors.name} required>
            <Input {...fieldAria('sc-name', errors.name)} {...register('name')} placeholder="Transport Allowance" />
          </Field>
          <Field label="Kind" htmlFor="sc-kind" error={errors.kind} required>
            <Select {...fieldAria('sc-kind', errors.kind)} {...register('kind')}>
              <option value="earning">Earning</option>
              <option value="deduction">Deduction</option>
              <option value="employer_contribution">Employer contribution</option>
            </Select>
          </Field>
          <Field label="Calculation" htmlFor="sc-calc" error={errors.calcType} required>
            <Select {...fieldAria('sc-calc', errors.calcType)} {...register('calcType')}>
              <option value="fixed">Fixed amount</option>
              <option value="percent_of_basic">% of basic salary</option>
            </Select>
          </Field>
          <Field label="Default value" htmlFor="sc-def" error={errors.defaultValue} className="sm:col-span-2">
            <Input inputMode="decimal" {...fieldAria('sc-def', errors.defaultValue)} {...register('defaultValue')} />
          </Field>
          <div className="flex flex-col gap-2 text-sm sm:col-span-2">
            <label className="flex items-center gap-2"><Checkbox {...register('isTaxable')} /> Taxable income</label>
            <label className="flex items-center gap-2"><Checkbox {...register('isStatutoryBase')} /> Include in statutory base (e.g. EPF/ETF)</label>
          </div>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create component</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const structureSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/, '2-40 letters, digits, "_" or "-"'),
  name: z.string().trim().min(2).max(120),
  description: z.string().max(500),
});
type StructureValues = z.infer<typeof structureSchema>;

function StructureDialog({
  open,
  onOpenChange,
  components,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  components: SalaryComponent[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const activeComponents = components.filter((c) => c.isActive);
  const [lines, setLines] = React.useState<{ componentId: string; amount: string }[]>([]);

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<StructureValues>({
    resolver: zodResolver(structureSchema),
    defaultValues: { code: '', name: '', description: '' },
  });

  const addLine = () => {
    const firstUnused = activeComponents.find((c) => !lines.some((l) => l.componentId === c.id));
    if (!firstUnused) return;
    setLines((prev) => [...prev, { componentId: firstUnused.id, amount: firstUnused.defaultValue }]);
  };

  const submit = handleSubmit(async (v) => {
    setError(null);
    for (const l of lines) {
      if (!MONEY_RE.test(l.amount)) {
        setError('All structure line amounts must be valid non-negative numbers.');
        return;
      }
    }
    try {
      await api.post('/payroll/structures', {
        code: v.code.trim().toUpperCase(),
        name: v.name,
        ...(v.description.trim() ? { description: v.description.trim() } : {}),
        lines,
      });
      toast.success('Salary structure created');
      await qc.invalidateQueries({ queryKey: ['payroll', 'structures'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" title="New salary structure" description="Group salary components into a reusable template.">
        <form onSubmit={submit} noValidate className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Code" htmlFor="st-code" error={errors.code} required hint="e.g. STD_STAFF">
              <Input {...fieldAria('st-code', errors.code)} {...register('code')} />
            </Field>
            <Field label="Name" htmlFor="st-name" error={errors.name} required>
              <Input {...fieldAria('st-name', errors.name)} {...register('name')} placeholder="Standard Staff Package" />
            </Field>
          </div>
          <Field label="Description" htmlFor="st-desc" error={errors.description}>
            <Input {...fieldAria('st-desc', errors.description)} {...register('description')} />
          </Field>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Component lines</p>
              <Button size="sm" variant="secondary" onClick={addLine} disabled={activeComponents.length === 0 || lines.length >= activeComponents.length}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add line
              </Button>
            </div>
            {lines.length === 0 ? (
              <p className="text-xs text-muted-foreground">No extra components added (only Basic Salary will apply).</p>
            ) : (
              <div className="space-y-2">
                {lines.map((line, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Select
                      aria-label={`Component ${idx + 1}`}
                      className="flex-1"
                      value={line.componentId}
                      onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, componentId: e.target.value } : x)))}
                    >
                      {activeComponents.map((c) => (
                        <option key={c.id} value={c.id}>{c.code} — {c.name} ({c.calcType === 'percent_of_basic' ? '%' : 'Fixed'})</option>
                      ))}
                    </Select>
                    <Input
                      aria-label={`Amount ${idx + 1}`}
                      className="w-32"
                      inputMode="decimal"
                      value={line.amount}
                      onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))}
                    />
                    <Button size="icon" variant="ghost" aria-label="Remove line" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}>
                      <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create structure</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const OPT_MONEY_RE = /^(\d{1,15}(\.\d{1,4})?)?$/;

const empSalarySchema = z.object({
  employeeId: z.string().uuid('Select an employee'),
  structureId: z.string().uuid('Select a salary structure'),
  payType: z.enum(['monthly', 'daily']),
  basicSalary: z.string().regex(MONEY_RE, 'Enter a valid salary or daily rate'),
  leaveSalaryRate: z.string().regex(OPT_MONEY_RE, 'Enter a valid non-negative amount'),
  epfEnabled: z.boolean(),
  epfNo: z.string().max(40),
  epfDailyRate: z.string().regex(OPT_MONEY_RE, 'Enter a valid non-negative amount'),
  epfAllowance: z.string().regex(OPT_MONEY_RE, 'Enter a valid non-negative amount'),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/, 'Enter a 3-letter ISO currency code'),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid effective date'),
  effectiveTo: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid end date'),
  reason: z.string().max(500),
});
type EmpSalaryValues = z.infer<typeof empSalarySchema>;

function AssignSalaryDialog({
  open,
  onOpenChange,
  employees,
  structures,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  employees: EmployeeBrief[];
  structures: SalaryStructure[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const activeStructures = structures.filter((s) => s.isActive);

  const { register, control, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<EmpSalaryValues>({
    resolver: zodResolver(empSalarySchema),
    defaultValues: {
      employeeId: employees[0]?.id ?? '',
      structureId: activeStructures[0]?.id ?? '',
      payType: 'monthly',
      basicSalary: '',
      leaveSalaryRate: '',
      epfEnabled: true,
      epfNo: '',
      epfDailyRate: '',
      epfAllowance: '0',
      currency: 'LKR',
      effectiveFrom: todayIso(),
      effectiveTo: '',
      reason: '',
    },
  });

  const payType = useWatch({ control, name: 'payType' });
  const epfEnabled = useWatch({ control, name: 'epfEnabled' });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/payroll/employee-salaries', {
        employeeId: v.employeeId,
        structureId: v.structureId,
        payType: v.payType,
        basicSalary: v.basicSalary,
        ...(v.leaveSalaryRate.trim() ? { leaveSalaryRate: v.leaveSalaryRate.trim() } : {}),
        epfEnabled: v.epfEnabled,
        ...(v.epfNo.trim() ? { epfNo: v.epfNo.trim() } : {}),
        ...(v.epfDailyRate.trim() ? { epfDailyRate: v.epfDailyRate.trim() } : {}),
        ...(v.epfAllowance.trim() ? { epfAllowance: v.epfAllowance.trim() } : {}),
        currency: v.currency.trim().toUpperCase(),
        effectiveFrom: v.effectiveFrom,
        ...(v.effectiveTo ? { effectiveTo: v.effectiveTo } : {}),
        ...(v.reason.trim() ? { reason: v.reason.trim() } : {}),
      });
      toast.success('Employee salary assigned');
      await qc.invalidateQueries({ queryKey: ['payroll', 'employee-salaries'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" title="Assign employee salary" description="Configure monthly or daily-rated salary, leave salary rate, and EPF profile.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Employee" htmlFor="es-emp" error={errors.employeeId} required className="sm:col-span-2">
            {employees.length > 0 ? (
              <Select {...fieldAria('es-emp', errors.employeeId)} {...register('employeeId')}>
                <option value="">Select employee...</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>{e.employeeNo} — {e.fullName}</option>
                ))}
              </Select>
            ) : (
              <Input placeholder="Employee UUID" {...fieldAria('es-emp', errors.employeeId)} {...register('employeeId')} />
            )}
          </Field>
          <Field label="Salary structure" htmlFor="es-struct" error={errors.structureId} required>
            <Select {...fieldAria('es-struct', errors.structureId)} {...register('structureId')}>
              <option value="">Select structure...</option>
              {activeStructures.map((s) => (
                <option key={s.id} value={s.id}>{s.code} — {s.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Pay type" htmlFor="es-paytype" error={errors.payType} required>
            <Select {...fieldAria('es-paytype', errors.payType)} {...register('payType')}>
              <option value="monthly">Monthly Salary</option>
              <option value="daily">Daily Rate (Factory / Production)</option>
            </Select>
          </Field>
          <Field
            label={payType === 'daily' ? 'Day Salary (per day)' : 'Basic Monthly Salary'}
            htmlFor="es-basic"
            error={errors.basicSalary}
            required
          >
            <Input
              inputMode="decimal"
              placeholder={payType === 'daily' ? '1000.00' : '71500.00'}
              {...fieldAria('es-basic', errors.basicSalary)}
              {...register('basicSalary')}
            />
          </Field>
          <Field
            label="Leave Salary Rate (per day)"
            htmlFor="es-leave-rate"
            error={errors.leaveSalaryRate}
            hint={payType === 'daily' ? 'Paid per approved leave day (defaults to Day Salary)' : 'Optional daily leave rate'}
          >
            <Input
              inputMode="decimal"
              placeholder={payType === 'daily' ? 'e.g. 2400.00' : 'Optional'}
              {...fieldAria('es-leave-rate', errors.leaveSalaryRate)}
              {...register('leaveSalaryRate')}
            />
          </Field>
          <div className="sm:col-span-2 rounded-md border border-border bg-muted/20 p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Checkbox {...register('epfEnabled')} />
              EPF Member (8% Employee / 12% Employer)
            </label>
            {epfEnabled ? (
              <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
                <Field label="EPF No." htmlFor="es-epfno" error={errors.epfNo}>
                  <Input placeholder="e.g. 30" {...fieldAria('es-epfno', errors.epfNo)} {...register('epfNo')} />
                </Field>
                <Field label="EPF Daily Rate" htmlFor="es-epfrate" error={errors.epfDailyRate} hint="Optional (e.g. 1200)">
                  <Input inputMode="decimal" placeholder="e.g. 1200" {...fieldAria('es-epfrate', errors.epfDailyRate)} {...register('epfDailyRate')} />
                </Field>
                <Field label="EPF Allowance" htmlFor="es-epfallow" error={errors.epfAllowance}>
                  <Input inputMode="decimal" placeholder="0.00" {...fieldAria('es-epfallow', errors.epfAllowance)} {...register('epfAllowance')} />
                </Field>
              </div>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">EPF statutory rules will be skipped for this employee.</p>
            )}
          </div>
          <Field label="Currency" htmlFor="es-cur" error={errors.currency} required>
            <Input maxLength={3} placeholder="LKR" {...fieldAria('es-cur', errors.currency)} {...register('currency')} />
          </Field>
          <Field label="Effective from" htmlFor="es-from" error={errors.effectiveFrom} required>
            <Input type="date" {...fieldAria('es-from', errors.effectiveFrom)} {...register('effectiveFrom')} />
          </Field>
          <Field label="Effective to" htmlFor="es-to" error={errors.effectiveTo} hint="Blank means ongoing">
            <Input type="date" {...fieldAria('es-to', errors.effectiveTo)} {...register('effectiveTo')} />
          </Field>
          <Field label="Reason" htmlFor="es-reason" error={errors.reason}>
            <Input placeholder="e.g. Initial appointment or increment" {...fieldAria('es-reason', errors.reason)} {...register('reason')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Assign salary</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SalariesTab() {
  const { can } = useSession();
  const canProcess = can('payroll.process');
  const canListEmployees = can('employees.view');

  const [compQuery, setCompQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: 'code' });
  const [structQuery, setStructQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: 'code' });
  const [salQuery, setSalQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-effectiveFrom' });

  const [compOpen, setCompOpen] = React.useState(false);
  const [structOpen, setStructOpen] = React.useState(false);
  const [salOpen, setSalOpen] = React.useState(false);

  const components = useQuery({
    queryKey: ['payroll', 'components', compQuery],
    queryFn: async () => listOf<SalaryComponent>('/payroll/components', { ...compQuery, includeInactive: true }),
  });

  const structures = useQuery({
    queryKey: ['payroll', 'structures', structQuery],
    queryFn: async () => listOf<SalaryStructure>('/payroll/structures', { ...structQuery, includeInactive: true }),
  });

  const employeeSalaries = useQuery({
    queryKey: ['payroll', 'employee-salaries', salQuery],
    queryFn: async () => listOf<EmployeeSalary>('/payroll/employee-salaries', { ...salQuery }),
  });

  const employees = useQuery({
    queryKey: ['lookup', 'employees-active-100'],
    enabled: canListEmployees && canProcess,
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 100, status: 'active', sort: 'firstName' })).items,
  });

  const compCols: Column<SalaryComponent>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (c) => <span className="font-mono text-xs">{c.code}</span> },
    { key: 'name', header: 'Name', sortKey: 'name', cell: (c) => <span className="font-medium">{c.name}</span> },
    {
      key: 'kind',
      header: 'Kind',
      sortKey: 'kind',
      cell: (c) => (
        <Badge tone={c.kind === 'earning' ? 'success' : c.kind === 'deduction' ? 'danger' : 'info'}>
          {humanize(c.kind)}
        </Badge>
      ),
    },
    { key: 'calc', header: 'Calculation', cell: (c) => `${humanize(c.calcType)} (${c.defaultValue})` },
    {
      key: 'flags',
      header: 'Flags',
      cell: (c) => (
        <div className="flex flex-wrap gap-1">
          {c.isTaxable ? <Badge>Taxable</Badge> : null}
          {c.isStatutoryBase ? <Badge tone="info">Statutory Base</Badge> : null}
        </div>
      ),
    },
    { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.isActive ? 'active' : 'inactive'} /> },
  ];

  const structCols: Column<SalaryStructure>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (s) => <span className="font-mono text-xs">{s.code}</span> },
    { key: 'name', header: 'Name', sortKey: 'name', cell: (s) => <span className="font-medium">{s.name}</span> },
    {
      key: 'lines',
      header: 'Components',
      cell: (s) =>
        s.lines.length === 0 ? (
          <span className="text-muted-foreground">Basic only</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {s.lines.map((l) => (
              <Badge key={l.id}>{l.component.code}: {formatMoney(l.amount)}</Badge>
            ))}
          </div>
        ),
    },
    { key: 'status', header: 'Status', cell: (s) => <StatusBadge status={s.isActive ? 'active' : 'inactive'} /> },
  ];

  const salCols: Column<EmployeeSalary>[] = [
    {
      key: 'employee',
      header: 'Employee',
      cell: (s) => (
        <div>
          <p className="font-medium">{s.employee?.fullName ?? s.employeeId}</p>
          {s.employee ? <p className="font-mono text-xs text-muted-foreground">{s.employee.employeeNo}</p> : null}
        </div>
      ),
    },
    { key: 'structure', header: 'Structure', cell: (s) => `${s.structure.name} (${s.structure.code})` },
    {
      key: 'basic',
      header: 'Pay Rate',
      cell: (s) => (
        <div>
          <span className="font-medium tabular-nums">{formatMoney(s.basicSalary, s.currency)}</span>
          <span className="ml-1.5 text-xs text-muted-foreground">{s.payType === 'daily' ? '/ day' : '/ month'}</span>
          {s.leaveSalaryRate ? (
            <p className="text-xs text-muted-foreground">Leave: {formatMoney(s.leaveSalaryRate, s.currency)}/day</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'epf',
      header: 'EPF',
      cell: (s) =>
        s.epfEnabled === false ? (
          <Badge tone="neutral">No EPF</Badge>
        ) : (
          <div className="text-xs">
            <span className="font-mono font-medium">{s.epfNo ? `#${s.epfNo}` : 'Enabled'}</span>
            {s.epfDailyRate ? <p className="text-muted-foreground">Rate: {formatMoney(s.epfDailyRate)}/day</p> : null}
          </div>
        ),
    },
    { key: 'effectiveFrom', header: 'Effective From', sortKey: 'effectiveFrom', cell: (s) => formatDate(s.effectiveFrom) },
    { key: 'effectiveTo', header: 'Effective To', sortKey: 'effectiveTo', cell: (s) => (s.effectiveTo ? formatDate(s.effectiveTo) : <Badge tone="success">Current</Badge>) },
    { key: 'reason', header: 'Reason', cell: (s) => <span className="text-muted-foreground">{s.reason ?? '-'}</span> },
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Employee Salaries</CardTitle>
          {canProcess ? (
            <Button size="sm" onClick={() => setSalOpen(true)} disabled={!structures.data?.items.some((s) => s.isActive)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Assign Salary
            </Button>
          ) : null}
        </CardHeader>
        <DataTable
          columns={salCols}
          rows={employeeSalaries.data?.items}
          meta={employeeSalaries.data?.meta}
          query={salQuery}
          onQueryChange={(p) => setSalQuery((q) => ({ ...q, ...p }))}
          loading={employeeSalaries.isPending}
          error={employeeSalaries.error}
          onRetry={() => void employeeSalaries.refetch()}
          rowKey={(s) => s.id}
          caption="Employee salaries"
          emptyTitle="No employee salaries assigned yet"
        />
      </Card>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Salary Structures</CardTitle>
          {canProcess ? (
            <Button size="sm" onClick={() => setStructOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Structure
            </Button>
          ) : null}
        </CardHeader>
        <DataTable
          columns={structCols}
          rows={structures.data?.items}
          meta={structures.data?.meta}
          query={structQuery}
          onQueryChange={(p) => setStructQuery((q) => ({ ...q, ...p }))}
          loading={structures.isPending}
          error={structures.error}
          onRetry={() => void structures.refetch()}
          rowKey={(s) => s.id}
          caption="Salary structures"
          emptyTitle="No salary structures configured"
        />
      </Card>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Salary Components</CardTitle>
          {canProcess ? (
            <Button size="sm" onClick={() => setCompOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Component
            </Button>
          ) : null}
        </CardHeader>
        <DataTable
          columns={compCols}
          rows={components.data?.items}
          meta={components.data?.meta}
          query={compQuery}
          onQueryChange={(p) => setCompQuery((q) => ({ ...q, ...p }))}
          loading={components.isPending}
          error={components.error}
          onRetry={() => void components.refetch()}
          rowKey={(c) => c.id}
          caption="Salary components"
          emptyTitle="No salary components configured"
        />
      </Card>

      {compOpen ? <ComponentDialog open onOpenChange={setCompOpen} /> : null}
      {structOpen ? <StructureDialog open onOpenChange={setStructOpen} components={components.data?.items ?? []} /> : null}
      {salOpen ? (
        <AssignSalaryDialog
          open
          onOpenChange={setSalOpen}
          employees={employees.data ?? []}
          structures={structures.data?.items ?? []}
        />
      ) : null}
    </div>
  );
}
