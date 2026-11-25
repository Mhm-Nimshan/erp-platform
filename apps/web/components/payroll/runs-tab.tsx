'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CreditCard, Eye, Plus, RefreshCw, Send, XCircle } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useBranchChoices } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import { PayslipDialog } from './payslip-dialog';
import {
  MONTHS,
  formatMoney,
  monthName,
  type PayrollRun,
  type PayrollRunDetail,
  type Payslip,
} from './types';

const createRunSchema = z.object({
  year: z.string().regex(/^\d{4}$/, 'Enter a 4-digit year'),
  month: z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 12, 'Select a month'),
  payDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid pay date'),
  currency: z.string().refine((v) => v === '' || /^[A-Za-z]{3}$/.test(v.trim()), 'Use a 3-letter ISO currency code'),
  branchId: z.string(),
});
type CreateRunValues = z.infer<typeof createRunSchema>;

function CreateRunDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const branches = useBranchChoices(can('branches.manage'));
  const [error, setError] = React.useState<string | null>(null);
  const now = new Date();

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<CreateRunValues>({
    resolver: zodResolver(createRunSchema),
    defaultValues: {
      year: String(now.getFullYear()),
      month: String(now.getMonth() + 1),
      payDate: todayIso(),
      currency: '',
      branchId: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      const res = await api.post<PayrollRunDetail>('/payroll/runs', {
        year: Number(v.year),
        month: Number(v.month),
        payDate: v.payDate,
        ...(v.currency.trim() ? { currency: v.currency.trim().toUpperCase() } : {}),
        ...(v.branchId ? { branchId: v.branchId } : {}),
      });
      toast.success(`Payroll run ${res.data.runNo} created`);
      await qc.invalidateQueries({ queryKey: ['payroll', 'runs'] });
      onOpenChange(false);
      onCreated(res.data.id);
    } catch (e) {
      setError(applyServerErrors(e, setField, ['year', 'month', 'payDate', 'currency', 'branchId']));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New payroll run" description="Generates draft payslips for all active employees with an effective salary on the pay date.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Year" htmlFor="pr-year" error={errors.year} required>
            <Input inputMode="numeric" {...fieldAria('pr-year', errors.year)} {...register('year')} />
          </Field>
          <Field label="Month" htmlFor="pr-month" error={errors.month} required>
            <Select {...fieldAria('pr-month', errors.month)} {...register('month')}>
              {MONTHS.map((m, idx) => (
                <option key={m} value={idx + 1}>{m}</option>
              ))}
            </Select>
          </Field>
          <Field label="Pay date" htmlFor="pr-paydate" error={errors.payDate} required>
            <Input type="date" {...fieldAria('pr-paydate', errors.payDate)} {...register('payDate')} />
          </Field>
          <Field label="Currency (optional)" htmlFor="pr-cur" error={errors.currency} hint="Defaults to company base currency">
            <Input placeholder="e.g. LKR" maxLength={3} {...fieldAria('pr-cur', errors.currency)} {...register('currency')} />
          </Field>
          {branches.data && branches.data.length > 0 ? (
            <Field label="Branch (optional)" htmlFor="pr-branch" error={errors.branchId} className="sm:col-span-2" hint="Leave empty for all branches in scope">
              <Select {...fieldAria('pr-branch', errors.branchId)} {...register('branchId')}>
                <option value="">All branches in scope</option>
                {branches.data.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create run</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PayrollRunsTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canProcess = can('payroll.process');
  const canApprove = can('payroll.approve');
  const canPost = can('payroll.post');

  const [statusFilter, setStatusFilter] = React.useState('');
  const [yearFilter, setYearFilter] = React.useState('');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [createOpen, setCreateOpen] = React.useState(false);
  const [selectedRunId, setSelectedRunId] = React.useState<string | null>(null);
  const [selectedPayslip, setSelectedPayslip] = React.useState<Payslip | null>(null);
  const [markPaidOpen, setMarkPaidOpen] = React.useState(false);
  const [paymentRef, setPaymentRef] = React.useState('');
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState('');

  const runsQuery = useQuery({
    queryKey: ['payroll', 'runs', tableQuery, statusFilter, yearFilter],
    queryFn: async () =>
      listOf<PayrollRun>('/payroll/runs', {
        ...tableQuery,
        status: statusFilter || undefined,
        year: yearFilter ? Number(yearFilter) : undefined,
      }),
  });

  const detailQuery = useQuery({
    queryKey: ['payroll', 'run', selectedRunId],
    enabled: !!selectedRunId,
    queryFn: async () => (await api.get<PayrollRunDetail>(`/payroll/runs/${selectedRunId}`)).data,
  });

  const runAction = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: Record<string, unknown> }) => (await api.post<PayrollRunDetail>(path, body)).data,
    onSuccess: async (updated, vars) => {
      const label = vars.path.endsWith('/recalculate')
        ? 'Payroll run recalculated'
        : vars.path.endsWith('/submit')
          ? 'Payroll run submitted for approval'
          : vars.path.endsWith('/approve')
            ? 'Payroll run approved'
            : vars.path.endsWith('/mark-paid')
              ? 'Payroll run marked paid'
              : 'Payroll run cancelled';
      toast.success(label);
      setMarkPaidOpen(false);
      setCancelOpen(false);
      setPaymentRef('');
      setCancelReason('');
      qc.setQueryData(['payroll', 'run', updated.id], updated);
      await qc.invalidateQueries({ queryKey: ['payroll', 'runs'] });
    },
    onError: (e) => toast.error(e),
  });

  const runs = runsQuery.data?.items ?? [];
  const latest = runs[0];
  const pendingCount = runs.filter((r) => r.status === 'pending_approval' || r.status === 'draft').length;
  const paidCount = runs.filter((r) => r.status === 'paid').length;

  const columns: Column<PayrollRun>[] = [
    { key: 'runNo', header: 'Run No.', sortKey: 'runNo', cell: (r) => <span className="font-mono text-xs font-medium">{r.runNo}</span> },
    { key: 'period', header: 'Period', sortKey: 'year', cell: (r) => `${monthName(r.month)} ${r.year}` },
    { key: 'payDate', header: 'Pay Date', sortKey: 'payDate', cell: (r) => formatDate(r.payDate) },
    { key: 'gross', header: 'Total Gross', cell: (r) => <span className="tabular-nums">{formatMoney(r.totalGross, r.currency)}</span> },
    { key: 'net', header: 'Total Net', cell: (r) => <span className="font-medium tabular-nums">{formatMoney(r.totalNet, r.currency)}</span> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'w-24 text-right',
      cell: (r) => (
        <Button size="sm" variant={selectedRunId === r.id ? 'default' : 'secondary'} onClick={() => setSelectedRunId(r.id)}>
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          View
        </Button>
      ),
    },
  ];

  const run = detailQuery.data;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Total Runs</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{runsQuery.data?.meta.total ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Draft / Pending</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-warning">{pendingCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Paid Runs (page)</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-success">{paidCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Latest Net Payroll</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {latest ? formatMoney(latest.totalNet, latest.currency) : '-'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Payroll Runs</CardTitle>
            <CardDescription>Create monthly runs, review itemized payslips, submit/approve, and mark paid.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="number"
              aria-label="Filter by year"
              placeholder="Year"
              className="h-8 w-24"
              value={yearFilter}
              onChange={(e) => {
                setYearFilter(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            />
            <Select
              aria-label="Filter by status"
              className="h-8 w-40"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {(['draft', 'pending_approval', 'approved', 'paid', 'cancelled'] as const).map((s) => (
                <option key={s} value={s}>{humanize(s)}</option>
              ))}
            </Select>
            {canProcess ? (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New Payroll Run
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <DataTable
          columns={columns}
          rows={runsQuery.data?.items}
          meta={runsQuery.data?.meta}
          query={tableQuery}
          onQueryChange={(p) => setTableQuery((q) => ({ ...q, ...p }))}
          loading={runsQuery.isPending}
          error={runsQuery.error}
          onRetry={() => void runsQuery.refetch()}
          rowKey={(r) => r.id}
          caption="Payroll runs"
          emptyTitle="No payroll runs yet"
          emptyDescription="Create a payroll run after assigning salaries to active employees."
        />
      </Card>

      {selectedRunId ? (
        <Card>
          {detailQuery.isPending ? (
            <CardContent><Skeleton className="h-40 w-full" /></CardContent>
          ) : detailQuery.isError ? (
            <ErrorState error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
          ) : run ? (
            <>
              <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>{run.runNo} — {monthName(run.month)} {run.year}</CardTitle>
                    <StatusBadge status={run.status} />
                    <Badge>{run.items.length} payslip(s)</Badge>
                  </div>
                  <CardDescription>
                    Pay date {formatDate(run.payDate)} · Gross {formatMoney(run.totalGross, run.currency)} · Deductions {formatMoney(run.totalDeductions, run.currency)} · Net {formatMoney(run.totalNet, run.currency)} · Employer Contrib {formatMoney(run.totalEmployerContrib, run.currency)}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  {run.status === 'draft' && canProcess ? (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={runAction.isPending}
                        onClick={() => runAction.mutate({ path: `/payroll/runs/${run.id}/recalculate`, body: { version: run.version } })}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Recalculate
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={runAction.isPending}
                        onClick={() => runAction.mutate({ path: `/payroll/runs/${run.id}/submit`, body: { version: run.version } })}
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        Submit
                      </Button>
                    </>
                  ) : null}
                  {(run.status === 'draft' || run.status === 'pending_approval') && canApprove ? (
                    <Button
                      size="sm"
                      loading={runAction.isPending}
                      onClick={() => runAction.mutate({ path: `/payroll/runs/${run.id}/approve`, body: { version: run.version } })}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Approve
                    </Button>
                  ) : null}
                  {run.status === 'approved' && canPost ? (
                    <Button size="sm" onClick={() => setMarkPaidOpen(true)}>
                      <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                      Mark Paid
                    </Button>
                  ) : null}
                  {(run.status === 'draft' || run.status === 'pending_approval') && canProcess ? (
                    <Button size="sm" variant="destructive" onClick={() => setCancelOpen(true)}>
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Cancel
                    </Button>
                  ) : null}
                </div>
              </CardHeader>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[48rem] border-collapse text-sm">
                  <caption className="sr-only">Payslips in run {run.runNo}</caption>
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                      <th scope="col" className="px-4 py-2 font-medium">Payslip No</th>
                      <th scope="col" className="px-4 py-2 font-medium">Employee</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Basic</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Gross</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Deductions</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Net Pay</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Employer</th>
                      <th scope="col" className="w-24 px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {run.items.map((item) => (
                      <tr key={item.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                        <td className="px-4 py-2.5 font-mono text-xs">{item.payslipNo}</td>
                        <td className="px-4 py-2.5">
                          <p className="font-medium">{item.employee?.fullName ?? item.employeeId}</p>
                          {item.employee ? <p className="font-mono text-xs text-muted-foreground">{item.employee.employeeNo}</p> : null}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(item.basicSalary, run.currency)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(item.grossPay, run.currency)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-destructive">{formatMoney(item.totalDeductions, run.currency)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-success">{formatMoney(item.netPay, run.currency)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">{formatMoney(item.employerContrib, run.currency)}</td>
                        <td className="px-4 py-2.5 text-right">
                          <Button size="sm" variant="ghost" onClick={() => setSelectedPayslip(item)}>
                            Breakdown
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </Card>
      ) : null}

      {createOpen ? (
        <CreateRunDialog open onOpenChange={setCreateOpen} onCreated={(id) => setSelectedRunId(id)} />
      ) : null}

      <PayslipDialog
        payslip={selectedPayslip}
        currency={run?.currency}
        open={!!selectedPayslip}
        onOpenChange={(o) => !o && setSelectedPayslip(null)}
      />

      <ConfirmDialog
        open={markPaidOpen}
        onOpenChange={setMarkPaidOpen}
        title={`Mark ${run?.runNo ?? 'run'} as paid?`}
        description="Marks the approved payroll run as paid and triggers accounting posting if configured."
        confirmLabel="Mark Paid"
        loading={runAction.isPending}
        onConfirm={() => {
          if (run) {
            runAction.mutate({
              path: `/payroll/runs/${run.id}/mark-paid`,
              body: { version: run.version, ...(paymentRef.trim() ? { paymentReference: paymentRef.trim() } : {}) },
            });
          }
        }}
      >
        <Field label="Payment reference (optional)" htmlFor="pr-pay-ref">
          <Input id="pr-pay-ref" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} placeholder="e.g. BANK-BATCH-2026-03" />
        </Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={`Cancel ${run?.runNo ?? 'run'}?`}
        description="This cancels the payroll run so a new run can be created for the period."
        confirmLabel="Cancel Run"
        destructive
        loading={runAction.isPending}
        onConfirm={() => {
          if (run) {
            runAction.mutate({
              path: `/payroll/runs/${run.id}/cancel`,
              body: { version: run.version, ...(cancelReason.trim() ? { reason: cancelReason.trim() } : {}) },
            });
          }
        }}
      >
        <Field label="Reason (optional)" htmlFor="pr-cancel-reason">
          <Input id="pr-cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Reason for cancelling" />
        </Field>
      </ConfirmDialog>
    </div>
  );
}
