'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, FolderPlus, Lock, LockOpen, Pencil, Plus, Search } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, humanize } from '@/lib/utils';
import {
  ACCOUNT_TYPES,
  CASH_FLOW_SECTIONS,
  type AccountCategory,
  type AccountType,
  type CashFlowSection,
  type FiscalPeriod,
  type FiscalYear,
  type GlAccount,
  type NormalBalance,
} from './types';

const TYPE_TONE: Record<AccountType, 'info' | 'warning' | 'success' | 'neutral' | 'danger'> = {
  asset: 'info',
  liability: 'warning',
  equity: 'neutral',
  revenue: 'success',
  expense: 'danger',
};

export function AccountsFiscalTab() {
  const { can } = useSession();
  const toast = useToast();
  const qc = useQueryClient();

  const canView = can('accounting.reports.view');
  const canManageAccounts = can('accounting.accounts.manage');
  const canManageConfig = can('accounting.config.manage');
  const canClosePeriods = can('accounting.periods.close');

  // --- Accounts table state
  const [acctQuery, setAcctQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: 'code' });
  const [search, setSearch] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState<string>('');
  const [includeInactive, setIncludeInactive] = React.useState(false);

  const accountsQ = useQuery({
    queryKey: ['finance', 'accounts', acctQuery, search, typeFilter, includeInactive],
    enabled: canView,
    queryFn: () =>
      listOf<GlAccount>('/finance/accounts', {
        page: acctQuery.page,
        pageSize: acctQuery.pageSize,
        sort: acctQuery.sort,
        q: search.trim() || undefined,
        type: typeFilter || undefined,
        includeInactive: includeInactive ? 'true' : undefined,
      }),
  });

  const allAccountsQ = useQuery({
    queryKey: ['finance', 'accounts', 'lookup'],
    enabled: canView,
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 100, sort: 'code' })).items,
  });

  const categoriesQ = useQuery({
    queryKey: ['finance', 'account-categories'],
    enabled: canView,
    queryFn: async () => (await listOf<AccountCategory>('/finance/account-categories', { pageSize: 100, sort: 'code' })).items,
  });

  const fiscalYearsQ = useQuery({
    queryKey: ['finance', 'fiscal-years'],
    enabled: canView,
    queryFn: async () => (await listOf<FiscalYear>('/finance/fiscal-years', { pageSize: 50, sort: '-startDate' })).items,
  });

  // --- Create / Edit Account Dialog
  const [acctDialogOpen, setAcctDialogOpen] = React.useState(false);
  const [editingAccount, setEditingAccount] = React.useState<GlAccount | null>(null);
  const [acctCode, setAcctCode] = React.useState('');
  const [acctName, setAcctName] = React.useState('');
  const [acctType, setAcctType] = React.useState<AccountType>('asset');
  const [acctNormal, setAcctNormal] = React.useState<NormalBalance>('debit');
  const [acctCategoryId, setAcctCategoryId] = React.useState('');
  const [acctParentId, setAcctParentId] = React.useState('');
  const [acctPostable, setAcctPostable] = React.useState(true);
  const [acctCash, setAcctCash] = React.useState(false);
  const [acctActive, setAcctActive] = React.useState(true);
  const [acctDesc, setAcctDesc] = React.useState('');
  const [acctError, setAcctError] = React.useState<string | null>(null);

  const openCreateAccount = () => {
    setEditingAccount(null);
    setAcctCode('');
    setAcctName('');
    setAcctType('asset');
    setAcctNormal('debit');
    setAcctCategoryId('');
    setAcctParentId('');
    setAcctPostable(true);
    setAcctCash(false);
    setAcctActive(true);
    setAcctDesc('');
    setAcctError(null);
    setAcctDialogOpen(true);
  };

  const openEditAccount = (acc: GlAccount) => {
    setEditingAccount(acc);
    setAcctCode(acc.code);
    setAcctName(acc.name);
    setAcctType(acc.type);
    setAcctNormal(acc.normalBalance);
    setAcctCategoryId(acc.categoryId ?? '');
    setAcctParentId(acc.parentId ?? '');
    setAcctPostable(acc.isPostable);
    setAcctCash(acc.isCash);
    setAcctActive(acc.isActive);
    setAcctDesc(acc.description ?? '');
    setAcctError(null);
    setAcctDialogOpen(true);
  };

  const saveAccountMut = useMutation({
    mutationFn: async () => {
      if (editingAccount) {
        return api.patch<GlAccount>(`/finance/accounts/${editingAccount.id}`, {
          version: editingAccount.version,
          name: acctName.trim(),
          categoryId: acctCategoryId || null,
          parentId: acctParentId || null,
          isPostable: acctPostable,
          isCash: acctCash,
          isActive: acctActive,
          description: acctDesc.trim() || null,
        });
      }
      return api.post<GlAccount>('/finance/accounts', {
        code: acctCode.trim(),
        name: acctName.trim(),
        type: acctType,
        normalBalance: acctNormal,
        categoryId: acctCategoryId || null,
        parentId: acctParentId || null,
        isPostable: acctPostable,
        isCash: acctCash,
        description: acctDesc.trim() || null,
      });
    },
    onSuccess: async () => {
      toast.success(editingAccount ? 'GL account updated' : 'GL account created');
      setAcctDialogOpen(false);
      await qc.invalidateQueries({ queryKey: ['finance', 'accounts'] });
    },
    onError: (e) => setAcctError(errorMessage(e)),
  });

  // --- Create Account Category Dialog
  const [catOpen, setCatOpen] = React.useState(false);
  const [catCode, setCatCode] = React.useState('');
  const [catName, setCatName] = React.useState('');
  const [catSection, setCatSection] = React.useState<string>('');
  const [catError, setCatError] = React.useState<string | null>(null);

  const createCategoryMut = useMutation({
    mutationFn: () =>
      api.post<AccountCategory>('/finance/account-categories', {
        code: catCode.trim(),
        name: catName.trim(),
        cashFlowSection: (catSection || null) as CashFlowSection | null,
      }),
    onSuccess: async () => {
      toast.success('Account category created');
      setCatOpen(false);
      setCatCode('');
      setCatName('');
      setCatSection('');
      setCatError(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'account-categories'] });
    },
    onError: (e) => setCatError(errorMessage(e)),
  });

  // --- Create Fiscal Year Dialog
  const currentYear = new Date().getFullYear();
  const [fyOpen, setFyOpen] = React.useState(false);
  const [fyName, setFyName] = React.useState(`FY ${currentYear}`);
  const [fyStart, setFyStart] = React.useState(`${currentYear}-01-01`);
  const [fyEnd, setFyEnd] = React.useState(`${currentYear}-12-31`);
  const [fyError, setFyError] = React.useState<string | null>(null);

  const createFyMut = useMutation({
    mutationFn: () =>
      api.post<FiscalYear>('/finance/fiscal-years', {
        name: fyName.trim(),
        startDate: fyStart,
        endDate: fyEnd,
      }),
    onSuccess: async () => {
      toast.success('Fiscal year created with monthly periods');
      setFyOpen(false);
      setFyError(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'fiscal-years'] });
    },
    onError: (e) => setFyError(errorMessage(e)),
  });

  // --- Period close / reopen
  const [periodConfirm, setPeriodConfirm] = React.useState<{ period: FiscalPeriod; action: 'close' | 'reopen' } | null>(null);
  const [selectedFyId, setSelectedFyId] = React.useState<string>('');

  const transitionPeriodMut = useMutation({
    mutationFn: ({ period, action }: { period: FiscalPeriod; action: 'close' | 'reopen' }) =>
      api.post<FiscalPeriod>(`/finance/fiscal-periods/${period.id}/${action}`, { version: period.version }),
    onSuccess: async (_res, vars) => {
      toast.success(`Period ${vars.period.name} ${vars.action === 'close' ? 'closed' : 'reopened'}`);
      setPeriodConfirm(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'fiscal-years'] });
    },
    onError: (e) => {
      toast.error(e);
      setPeriodConfirm(null);
    },
  });

  const activeFy = React.useMemo(() => {
    const years = fiscalYearsQ.data ?? [];
    if (years.length === 0) return null;
    return years.find((y) => y.id === selectedFyId) ?? years[0] ?? null;
  }, [fiscalYearsQ.data, selectedFyId]);

  const accountColumns: Column<GlAccount>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (a) => <span className="font-mono font-medium">{a.code}</span> },
    {
      key: 'name',
      header: 'Account',
      sortKey: 'name',
      cell: (a) => (
        <div>
          <p className="font-medium">{a.name}</p>
          {a.description ? <p className="text-xs text-muted-foreground">{a.description}</p> : null}
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      sortKey: 'type',
      cell: (a) => <Badge tone={TYPE_TONE[a.type]}>{humanize(a.type)}</Badge>,
    },
    { key: 'normal', header: 'Normal', cell: (a) => <span className="capitalize text-muted-foreground">{a.normalBalance}</span> },
    { key: 'category', header: 'Category', cell: (a) => a.category ? `${a.category.code} — ${a.category.name}` : <span className="text-muted-foreground">-</span> },
    {
      key: 'flags',
      header: 'Flags',
      cell: (a) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={a.isPostable ? 'neutral' : 'warning'}>{a.isPostable ? 'Postable' : 'Header'}</Badge>
          {a.isCash ? <Badge tone="success">Cash/Bank</Badge> : null}
          {!a.isActive ? <Badge tone="danger">Inactive</Badge> : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (a) =>
        canManageAccounts ? (
          <Button variant="ghost" size="sm" onClick={() => openEditAccount(a)} aria-label={`Edit ${a.code}`}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            Edit
          </Button>
        ) : null,
    },
  ];

  const parentCandidates = React.useMemo(
    () => (allAccountsQ.data ?? []).filter((a) => a.type === acctType && a.id !== editingAccount?.id),
    [allAccountsQ.data, acctType, editingAccount],
  );

  if (!canView) {
    return <EmptyState title="Read permission required" description="You need accounting.reports.view to inspect the chart of accounts and fiscal periods." />;
  }

  return (
    <div className="space-y-6">
      {/* Chart of Accounts */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Chart of Accounts</CardTitle>
            <CardDescription>General ledger accounts, account types, normal balances, and cash/bank flags.</CardDescription>
          </div>
          {canManageAccounts ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => { setCatError(null); setCatOpen(true); }}>
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                New category
              </Button>
              <Button size="sm" onClick={openCreateAccount}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New GL account
              </Button>
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
            <div className="relative flex-1 min-w-[12rem] max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setAcctQuery((q) => ({ ...q, page: 1 })); }}
                placeholder="Search code or name..."
                className="pl-8"
                aria-label="Search GL accounts"
              />
            </div>
            <Select
              aria-label="Filter by account type"
              className="w-40"
              value={typeFilter}
              onChange={(e) => { setTypeFilter(e.target.value); setAcctQuery((q) => ({ ...q, page: 1 })); }}
            >
              <option value="">All types</option>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {humanize(t)}
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <Checkbox checked={includeInactive} onChange={(e) => { setIncludeInactive(e.target.checked); setAcctQuery((q) => ({ ...q, page: 1 })); }} />
              Include inactive
            </label>
          </div>
          <DataTable
            columns={accountColumns}
            rows={accountsQ.data?.items}
            meta={accountsQ.data?.meta}
            query={acctQuery}
            onQueryChange={(p) => setAcctQuery((prev) => ({ ...prev, ...p }))}
            loading={accountsQ.isPending}
            error={accountsQ.error}
            onRetry={() => void accountsQ.refetch()}
            rowKey={(a) => a.id}
            caption="Chart of Accounts"
            emptyTitle="No GL accounts found"
            emptyDescription="Create your first general ledger account or adjust the active filters."
          />
        </CardContent>
      </Card>

      {/* Fiscal Years & Periods */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Fiscal Years &amp; Periods</CardTitle>
            <CardDescription>Open and close accounting periods to control journal posting windows.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {fiscalYearsQ.data && fiscalYearsQ.data.length > 0 ? (
              <Select
                aria-label="Select fiscal year"
                className="w-48"
                value={activeFy?.id ?? ''}
                onChange={(e) => setSelectedFyId(e.target.value)}
              >
                {fiscalYearsQ.data.map((fy) => (
                  <option key={fy.id} value={fy.id}>
                    {fy.name} ({fy.startDate} to {fy.endDate})
                  </option>
                ))}
              </Select>
            ) : null}
            {canManageConfig ? (
              <Button size="sm" onClick={() => { setFyError(null); setFyOpen(true); }}>
                <Calendar className="h-4 w-4" aria-hidden="true" />
                New fiscal year
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {fiscalYearsQ.isPending ? <TableSkeleton rows={5} cols={5} /> : null}
          {fiscalYearsQ.isError ? <ErrorState error={fiscalYearsQ.error} onRetry={() => void fiscalYearsQ.refetch()} /> : null}
          {!fiscalYearsQ.isPending && !fiscalYearsQ.isError && !activeFy ? (
            <EmptyState
              title="No fiscal years configured"
              description="Create a fiscal year to automatically generate monthly accounting periods."
            />
          ) : null}
          {activeFy ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2 font-medium">#</th>
                    <th className="px-4 py-2 font-medium">Period</th>
                    <th className="px-4 py-2 font-medium">Start</th>
                    <th className="px-4 py-2 font-medium">End</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {activeFy.periods.map((p) => (
                    <tr key={p.id} className="border-b border-border last:border-0 hover:bg-muted/40">
                      <td className="px-4 py-2.5 font-mono text-muted-foreground">{p.number}</td>
                      <td className="px-4 py-2.5 font-medium">{p.name}</td>
                      <td className="px-4 py-2.5 tabular-nums">{formatDate(p.startDate)}</td>
                      <td className="px-4 py-2.5 tabular-nums">{formatDate(p.endDate)}</td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={p.status} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canClosePeriods ? (
                          p.status === 'open' ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setPeriodConfirm({ period: p, action: 'close' })}
                            >
                              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                              Close
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setPeriodConfirm({ period: p, action: 'reopen' })}
                            >
                              <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                              Reopen
                            </Button>
                          )
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Create / Edit GL Account Dialog */}
      <Dialog open={acctDialogOpen} onOpenChange={setAcctDialogOpen}>
        <DialogContent
          title={editingAccount ? `Edit GL account ${editingAccount.code}` : 'Create GL account'}
          description="Define account classification, normal balance, and posting controls."
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setAcctError(null);
              saveAccountMut.mutate();
            }}
          >
            <FormError message={acctError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Account code" htmlFor="gl-code" required>
                <Input
                  id="gl-code"
                  value={acctCode}
                  onChange={(e) => setAcctCode(e.target.value)}
                  disabled={!!editingAccount}
                  placeholder="e.g. 1010"
                  required
                />
              </Field>
              <Field label="Type" htmlFor="gl-type" required>
                <Select
                  id="gl-type"
                  value={acctType}
                  disabled={!!editingAccount}
                  onChange={(e) => {
                    const next = e.target.value as AccountType;
                    setAcctType(next);
                    setAcctNormal(next === 'asset' || next === 'expense' ? 'debit' : 'credit');
                    if (next !== 'asset') setAcctCash(false);
                  }}
                >
                  {ACCOUNT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {humanize(t)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Account name" htmlFor="gl-name" required>
              <Input id="gl-name" value={acctName} onChange={(e) => setAcctName(e.target.value)} placeholder="e.g. Cash at Bank" required />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Normal balance" htmlFor="gl-normal">
                <Select
                  id="gl-normal"
                  value={acctNormal}
                  disabled={!!editingAccount}
                  onChange={(e) => setAcctNormal(e.target.value as NormalBalance)}
                >
                  <option value="debit">Debit</option>
                  <option value="credit">Credit</option>
                </Select>
              </Field>
              <Field label="Category" htmlFor="gl-cat">
                <Select id="gl-cat" value={acctCategoryId} onChange={(e) => setAcctCategoryId(e.target.value)}>
                  <option value="">None</option>
                  {(categoriesQ.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Parent account" htmlFor="gl-parent">
              <Select id="gl-parent" value={acctParentId} onChange={(e) => setAcctParentId(e.target.value)}>
                <option value="">Top-level account</option>
                {parentCandidates.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={acctPostable} onChange={(e) => { setAcctPostable(e.target.checked); if (!e.target.checked) setAcctCash(false); }} />
                Postable account
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={acctCash} disabled={acctType !== 'asset' || !acctPostable} onChange={(e) => setAcctCash(e.target.checked)} />
                Cash / Bank account
              </label>
              {editingAccount ? (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={acctActive} onChange={(e) => setAcctActive(e.target.checked)} />
                  Active
                </label>
              ) : null}
            </div>
            <Field label="Description" htmlFor="gl-desc">
              <Textarea id="gl-desc" value={acctDesc} onChange={(e) => setAcctDesc(e.target.value)} placeholder="Optional usage notes..." />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setAcctDialogOpen(false)}>Cancel</Button>
              <Button type="submit" loading={saveAccountMut.isPending}>{editingAccount ? 'Save changes' : 'Create account'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Category Dialog */}
      <Dialog open={catOpen} onOpenChange={setCatOpen}>
        <DialogContent title="New account category" description="Group GL accounts and optionally assign a cash flow statement section.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setCatError(null);
              createCategoryMut.mutate();
            }}
          >
            <FormError message={catError} />
            <Field label="Code" htmlFor="cat-code" required>
              <Input id="cat-code" value={catCode} onChange={(e) => setCatCode(e.target.value)} placeholder="e.g. CUR_ASSET" required />
            </Field>
            <Field label="Name" htmlFor="cat-name" required>
              <Input id="cat-name" value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="e.g. Current Assets" required />
            </Field>
            <Field label="Cash flow section" htmlFor="cat-cf">
              <Select id="cat-cf" value={catSection} onChange={(e) => setCatSection(e.target.value)}>
                <option value="">Default (Operating / Financing for Equity)</option>
                {CASH_FLOW_SECTIONS.map((s) => (
                  <option key={s} value={s}>
                    {humanize(s)}
                  </option>
                ))}
              </Select>
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setCatOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createCategoryMut.isPending}>Create category</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Fiscal Year Dialog */}
      <Dialog open={fyOpen} onOpenChange={setFyOpen}>
        <DialogContent
          title="New fiscal year"
          description="Monthly fiscal periods covering the selected date range will be created automatically."
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setFyError(null);
              createFyMut.mutate();
            }}
          >
            <FormError message={fyError} />
            <Field label="Fiscal year name" htmlFor="fy-name" required>
              <Input id="fy-name" value={fyName} onChange={(e) => setFyName(e.target.value)} placeholder="e.g. FY 2026" required />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Start date" htmlFor="fy-start" required>
                <Input id="fy-start" type="date" value={fyStart} onChange={(e) => setFyStart(e.target.value)} required />
              </Field>
              <Field label="End date" htmlFor="fy-end" required>
                <Input id="fy-end" type="date" value={fyEnd} onChange={(e) => setFyEnd(e.target.value)} required />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setFyOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createFyMut.isPending}>Create fiscal year</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Close / Reopen Period Confirm */}
      <ConfirmDialog
        open={!!periodConfirm}
        onOpenChange={(open) => { if (!open) setPeriodConfirm(null); }}
        title={periodConfirm?.action === 'close' ? `Close ${periodConfirm.period.name}?` : `Reopen ${periodConfirm?.period.name ?? ''}?`}
        description={
          periodConfirm?.action === 'close'
            ? 'Closing this period prevents any new journal postings dated within this period until reopened.'
            : 'Reopening allows journal entries dated in this period to be posted again.'
        }
        confirmLabel={periodConfirm?.action === 'close' ? 'Close period' : 'Reopen period'}
        destructive={periodConfirm?.action === 'close'}
        loading={transitionPeriodMut.isPending}
        onConfirm={() => {
          if (periodConfirm) transitionPeriodMut.mutate(periodConfirm);
        }}
      />
    </div>
  );
}
