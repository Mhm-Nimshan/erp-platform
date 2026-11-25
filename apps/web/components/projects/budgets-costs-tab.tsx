'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import {
  BUDGET_CATEGORIES,
  EXPENSE_CATEGORIES,
  useEmployeesLookup,
  useProjectsLookup,
  type BudgetCategory,
  type BudgetLinesResponse,
  type ExpenseCategory,
  type ProjectCostRate,
  type ProjectExpense,
} from './types';

export function BudgetsCostsTab() {
  const { can } = useSession();
  const canManage = can('projects.manage');
  const canView = can('projects.view') || canManage;
  const canSeeEmployees = can('employees.view');
  const qc = useQueryClient();
  const toast = useToast();

  const projects = useProjectsLookup();
  const employees = useEmployeesLookup(canManage && canSeeEmployees);

  const [selectedProjectId, setSelectedProjectId] = React.useState('');
  const activeProjectId = selectedProjectId || projects.data?.[0]?.id || '';

  // Budget form
  const [bCat, setBCat] = React.useState<BudgetCategory>('labour');
  const [bAmount, setBAmount] = React.useState('');

  // Expenses state & modal
  const [expQuery, setExpQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-expenseDate' });
  const [expOpen, setExpOpen] = React.useState(false);
  const [expCat, setExpCat] = React.useState<ExpenseCategory>('materials');
  const [expDate, setExpDate] = React.useState(todayIso());
  const [expDesc, setExpDesc] = React.useState('');
  const [expAmount, setExpAmount] = React.useState('');
  const [expRef, setExpRef] = React.useState('');
  const [expError, setExpError] = React.useState<string | null>(null);
  const [voidTarget, setVoidTarget] = React.useState<ProjectExpense | null>(null);
  const [voidReason, setVoidReason] = React.useState('');

  // Cost rates state & modal
  const [rateQuery, setRateQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-effectiveFrom' });
  const [rateOpen, setRateOpen] = React.useState(false);
  const [rEmpId, setREmpId] = React.useState('');
  const [rRate, setRRate] = React.useState('');
  const [rDate, setRDate] = React.useState(todayIso());
  const [rError, setRError] = React.useState<string | null>(null);

  const budgetLines = useQuery({
    queryKey: ['projects', activeProjectId, 'budget-lines'],
    enabled: !!activeProjectId && canView,
    queryFn: async () => (await api.get<BudgetLinesResponse>(`/projects/${activeProjectId}/budget-lines`)).data,
  });

  const expenses = useQuery({
    queryKey: ['projects', activeProjectId, 'expenses', expQuery],
    enabled: !!activeProjectId && canView,
    queryFn: () =>
      apiRequest<ProjectExpense[], PageMeta>(`/projects/${activeProjectId}/expenses`, {
        query: { page: expQuery.page, pageSize: expQuery.pageSize, sort: expQuery.sort },
      }),
    placeholderData: (prev) => prev,
  });

  const costRates = useQuery({
    queryKey: ['projects', 'cost-rates', rateQuery],
    enabled: canManage,
    queryFn: () =>
      apiRequest<ProjectCostRate[], PageMeta>('/projects/cost-rates', {
        query: { page: rateQuery.page, pageSize: rateQuery.pageSize, sort: rateQuery.sort },
      }),
    placeholderData: (prev) => prev,
  });

  const invalidateProjectCosts = () => {
    void qc.invalidateQueries({ queryKey: ['projects', activeProjectId] });
    void qc.invalidateQueries({ queryKey: ['projects', 'cost-rates'] });
  };

  const upsertBudget = useMutation({
    mutationFn: () => api.put(`/projects/${activeProjectId}/budget-lines`, { category: bCat, amount: bAmount.trim() }),
    onSuccess: (res) => {
      toast.success(res.message);
      setBAmount('');
      invalidateProjectCosts();
    },
    onError: (err) => toast.error(err),
  });

  const deleteBudget = useMutation({
    mutationFn: (category: string) => api.delete(`/projects/${activeProjectId}/budget-lines/${category}`),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateProjectCosts();
    },
    onError: (err) => toast.error(err),
  });

  const createExpense = useMutation({
    mutationFn: () =>
      api.post<ProjectExpense>(`/projects/${activeProjectId}/expenses`, {
        category: expCat,
        expenseDate: expDate,
        description: expDesc.trim(),
        amount: expAmount.trim(),
        reference: expRef.trim() || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setExpOpen(false);
      setExpDesc('');
      setExpAmount('');
      setExpRef('');
      setExpError(null);
      invalidateProjectCosts();
    },
    onError: (err) => setExpError(errorMessage(err)),
  });

  const voidExpense = useMutation({
    mutationFn: () => {
      if (!voidTarget) throw new Error('No expense selected');
      return api.post(`/projects/${activeProjectId}/expenses/${voidTarget.id}/void`, { reason: voidReason.trim() });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setVoidTarget(null);
      setVoidReason('');
      invalidateProjectCosts();
    },
    onError: (err) => toast.error(err),
  });

  const createCostRate = useMutation({
    mutationFn: () =>
      api.post<ProjectCostRate>('/projects/cost-rates', {
        employeeId: rEmpId,
        hourlyRate: rRate.trim(),
        effectiveFrom: rDate,
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setRateOpen(false);
      setREmpId('');
      setRRate('');
      setRError(null);
      invalidateProjectCosts();
    },
    onError: (err) => setRError(errorMessage(err)),
  });

  const deleteCostRate = useMutation({
    mutationFn: (id: string) => api.delete(`/projects/cost-rates/${id}`),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateProjectCosts();
    },
    onError: (err) => toast.error(err),
  });

  const expColumns: Column<ProjectExpense>[] = [
    { key: 'date', header: 'Date', sortKey: 'expenseDate', cell: (e) => formatDate(e.expenseDate) },
    { key: 'cat', header: 'Category', sortKey: 'category', cell: (e) => humanize(e.category) },
    {
      key: 'desc',
      header: 'Description',
      cell: (e) => (
        <div>
          <p className="font-medium">{e.description}</p>
          {e.reference ? <p className="font-mono text-xs text-muted-foreground">Ref: {e.reference}</p> : null}
        </div>
      ),
    },
    { key: 'amount', header: 'Amount', sortKey: 'amount', cell: (e) => <span className="font-mono">{formatDecimal(e.amount)}</span> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (e) => <StatusBadge status={e.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (e) =>
        canManage && e.status === 'recorded' ? (
          <Button variant="ghost" size="sm" onClick={() => { setVoidTarget(e); setVoidReason(''); }}>
            <Ban className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Void
          </Button>
        ) : null,
    },
  ];

  const rateColumns: Column<ProjectCostRate>[] = [
    { key: 'emp', header: 'Employee', cell: (r) => r.employee ? `${r.employee.employeeNo} — ${r.employee.fullName}` : '-' },
    { key: 'rate', header: 'Hourly rate', sortKey: 'hourlyRate', cell: (r) => <span className="font-mono font-medium">{formatDecimal(r.hourlyRate)} / hr</span> },
    { key: 'from', header: 'Effective from', sortKey: 'effectiveFrom', cell: (r) => formatDate(r.effectiveFrom) },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (r) => (
        <Button variant="ghost" size="sm" aria-label="Delete cost rate" onClick={() => deleteCostRate.mutate(r.id)}>
          <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Project Selector */}
      {canView ? (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="budget-proj-sel" className="text-sm font-medium">
            Project:
          </label>
          <Select
            id="budget-proj-sel"
            className="w-72"
            value={activeProjectId}
            onChange={(e) => {
              setSelectedProjectId(e.target.value);
              setExpQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.projectNo} — {p.name}
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      {/* Budget Lines */}
      {canView && activeProjectId ? (
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Project Budget Lines</CardTitle>
              <CardDescription>
                Total allocated budget: <strong className="font-mono">{formatDecimal(budgetLines.data?.totalBudget ?? '0')}</strong>
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {(budgetLines.data?.lines ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No budget lines set for this project yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border">
                {(budgetLines.data?.lines ?? []).map((b) => (
                  <div key={b.id} className="flex items-center justify-between p-2.5 text-sm">
                    <span className="font-medium">{humanize(b.category)}</span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono">{formatDecimal(b.amount)}</span>
                      {canManage ? (
                        <Button variant="ghost" size="sm" aria-label={`Delete ${b.category} budget`} onClick={() => deleteBudget.mutate(b.category)}>
                          <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {canManage ? (
              <form
                className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-muted/30 p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  upsertBudget.mutate();
                }}
              >
                <Field label="Category" htmlFor="bl-cat" className="w-44">
                  <Select id="bl-cat" value={bCat} onChange={(e) => setBCat(e.target.value as BudgetCategory)}>
                    {BUDGET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {humanize(c)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Budget amount" htmlFor="bl-amt" required className="w-44">
                  <Input id="bl-amt" required placeholder="e.g. 25000" value={bAmount} onChange={(e) => setBAmount(e.target.value)} />
                </Field>
                <Button type="submit" size="sm" loading={upsertBudget.isPending}>
                  Save budget line
                </Button>
              </form>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Project Expenses */}
      {canView && activeProjectId ? (
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Project Expenses</CardTitle>
              <CardDescription>Non-labour project costs posted to the immutable project cost ledger.</CardDescription>
            </div>
            {canManage ? (
              <Button onClick={() => { setExpError(null); setExpOpen(true); }}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Record expense
              </Button>
            ) : null}
          </CardHeader>
          <DataTable
            caption="Project expenses"
            columns={expColumns}
            rows={expenses.data?.data}
            meta={expenses.data?.meta}
            query={expQuery}
            onQueryChange={(p) => setExpQuery((c) => ({ ...c, ...p }))}
            loading={expenses.isFetching}
            error={expenses.error}
            onRetry={() => void expenses.refetch()}
            rowKey={(e) => e.id}
            emptyTitle="No project expenses"
            emptyDescription="Record materials, travel, or subcontractor expenses for this project."
          />
        </Card>
      ) : null}

      {/* Employee Cost Rates */}
      {canManage ? (
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Employee Cost Rates</CardTitle>
              <CardDescription>Effective-dated hourly labour cost rates used to cost approved timesheets.</CardDescription>
            </div>
            <Button onClick={() => { setRError(null); setRateOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Add cost rate
            </Button>
          </CardHeader>
          <DataTable
            caption="Employee cost rates"
            columns={rateColumns}
            rows={costRates.data?.data}
            meta={costRates.data?.meta}
            query={rateQuery}
            onQueryChange={(p) => setRateQuery((c) => ({ ...c, ...p }))}
            loading={costRates.isFetching}
            error={costRates.error}
            onRetry={() => void costRates.refetch()}
            rowKey={(r) => r.id}
            emptyTitle="No cost rates configured"
            emptyDescription="Configure hourly employee rates so approved timesheets calculate labour costs."
          />
        </Card>
      ) : null}

      {/* Record Expense Dialog */}
      <Dialog open={expOpen} onOpenChange={setExpOpen}>
        <DialogContent title="Record project expense" description="Immediately posts a cost entry to the project ledger.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              createExpense.mutate();
            }}
          >
            <FormError message={expError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Category" htmlFor="ex-cat" required>
                <Select id="ex-cat" value={expCat} onChange={(e) => setExpCat(e.target.value as ExpenseCategory)}>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {humanize(c)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Expense date" htmlFor="ex-date" required>
                <Input id="ex-date" type="date" required value={expDate} onChange={(e) => setExpDate(e.target.value)} />
              </Field>
              <Field label="Amount" htmlFor="ex-amt" required>
                <Input id="ex-amt" required placeholder="e.g. 450.00" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} />
              </Field>
              <Field label="Reference" htmlFor="ex-ref">
                <Input id="ex-ref" placeholder="Receipt / invoice #" value={expRef} onChange={(e) => setExpRef(e.target.value)} />
              </Field>
            </div>
            <Field label="Description" htmlFor="ex-desc" required>
              <Textarea id="ex-desc" required rows={2} value={expDesc} onChange={(e) => setExpDesc(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setExpOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createExpense.isPending}>
                Record expense
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Void Expense Dialog */}
      <Dialog open={!!voidTarget} onOpenChange={(o) => !o && setVoidTarget(null)}>
        <DialogContent title="Void project expense" description="Voiding appends a reversing cost entry to the project ledger.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              voidExpense.mutate();
            }}
          >
            <Field label="Reason" htmlFor="v-reason" required>
              <Textarea id="v-reason" required rows={2} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setVoidTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" loading={voidExpense.isPending}>
                Void expense
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Cost Rate Dialog */}
      <Dialog open={rateOpen} onOpenChange={setRateOpen}>
        <DialogContent title="Add employee cost rate" description="Set an effective-dated hourly labour cost rate for an employee.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              createCostRate.mutate();
            }}
          >
            <FormError message={rError} />
            <Field label="Employee" htmlFor="cr-emp" required>
              <Select id="cr-emp" required value={rEmpId} onChange={(e) => setREmpId(e.target.value)}>
                <option value="">Select employee...</option>
                {(employees.data ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeNo} — {e.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Hourly rate" htmlFor="cr-rate" required>
                <Input id="cr-rate" required placeholder="e.g. 65.00" value={rRate} onChange={(e) => setRRate(e.target.value)} />
              </Field>
              <Field label="Effective from" htmlFor="cr-date" required>
                <Input id="cr-date" type="date" required value={rDate} onChange={(e) => setRDate(e.target.value)} />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createCostRate.isPending}>
                Save cost rate
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
