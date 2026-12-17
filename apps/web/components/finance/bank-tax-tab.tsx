'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Calculator, CheckCircle2, Eye, Landmark, Link2, Plus, Unlink, Upload } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button, buttonVariants } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, todayIso } from '@/lib/utils';
import {
  formatMoney,
  type BankAccount,
  type BankReconciliation,
  type GlAccount,
  type StatementLine,
  type TaxCalculationResult,
  type TaxCode,
} from './types';

export function BankTaxTab() {
  const { can } = useSession();
  const toast = useToast();
  const qc = useQueryClient();

  const canViewReports = can('accounting.reports.view');
  const canManageConfig = can('accounting.config.manage');
  const canManageBank = can('accounting.bank.manage');

  // --- Tax Codes
  const [taxQuery, setTaxQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: 'code' });
  const [taxIncludeInactive, setTaxIncludeInactive] = React.useState(false);

  const taxCodesQ = useQuery({
    queryKey: ['finance', 'tax-codes', taxQuery, taxIncludeInactive],
    enabled: canViewReports,
    queryFn: () =>
      listOf<TaxCode>('/finance/tax-codes', {
        page: taxQuery.page,
        pageSize: taxQuery.pageSize,
        sort: taxQuery.sort,
        includeInactive: taxIncludeInactive ? 'true' : undefined,
      }),
  });

  const postableAccountsQ = useQuery({
    queryKey: ['finance', 'accounts', 'postable'],
    enabled: canViewReports,
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 100, isPostable: 'true', sort: 'code' })).items,
  });

  const cashAccountsQ = useQuery({
    queryKey: ['finance', 'accounts', 'cash'],
    enabled: canViewReports,
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 100, isCash: 'true', sort: 'code' })).items,
  });

  // --- Create Tax Code Dialog
  const [taxOpen, setTaxOpen] = React.useState(false);
  const [tCode, setTCode] = React.useState('');
  const [tName, setTName] = React.useState('');
  const [tRate, setTRate] = React.useState('18');
  const [tInclusive, setTInclusive] = React.useState(false);
  const [tFrom, setTFrom] = React.useState(todayIso());
  const [tTo, setTTo] = React.useState('');
  const [tInputAcct, setTInputAcct] = React.useState('');
  const [tOutputAcct, setTOutputAcct] = React.useState('');
  const [tError, setTError] = React.useState<string | null>(null);

  const createTaxMut = useMutation({
    mutationFn: () =>
      api.post<TaxCode>('/finance/tax-codes', {
        code: tCode.trim(),
        name: tName.trim(),
        rate: tRate.trim(),
        isInclusive: tInclusive,
        effectiveFrom: tFrom,
        effectiveTo: tTo || null,
        inputAccountId: tInputAcct || null,
        outputAccountId: tOutputAcct || null,
      }),
    onSuccess: async () => {
      toast.success('Tax code created');
      setTaxOpen(false);
      setTCode('');
      setTName('');
      setTError(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'tax-codes'] });
    },
    onError: (e) => setTError(errorMessage(e)),
  });

  const toggleTaxActiveMut = useMutation({
    mutationFn: (tc: TaxCode) =>
      api.patch<TaxCode>(`/finance/tax-codes/${tc.id}`, { version: tc.version, isActive: !tc.isActive }),
    onSuccess: async () => {
      toast.success('Tax code updated');
      await qc.invalidateQueries({ queryKey: ['finance', 'tax-codes'] });
    },
    onError: toast.error,
  });

  // --- Tax Calculator
  const [calcCode, setCalcCode] = React.useState('');
  const [calcAmount, setCalcAmount] = React.useState('1000.00');
  const [calcDate, setCalcDate] = React.useState(todayIso());
  const [calcMode, setCalcMode] = React.useState<'default' | 'inclusive' | 'exclusive'>('default');
  const [calcResult, setCalcResult] = React.useState<TaxCalculationResult | null>(null);
  const [calcError, setCalcError] = React.useState<string | null>(null);

  const calcTaxMut = useMutation({
    mutationFn: () =>
      api.post<TaxCalculationResult>('/finance/tax-codes/calculate', {
        code: calcCode,
        amount: calcAmount.trim(),
        date: calcDate || undefined,
        ...(calcMode === 'default' ? {} : { isInclusive: calcMode === 'inclusive' }),
      }),
    onSuccess: (res) => {
      setCalcError(null);
      setCalcResult(res.data);
    },
    onError: (e) => {
      setCalcResult(null);
      setCalcError(errorMessage(e));
    },
  });

  // --- Bank Accounts
  const [bankQuery, setBankQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: 'name' });
  const bankAccountsQ = useQuery({
    queryKey: ['finance', 'bank-accounts', bankQuery],
    enabled: canManageBank,
    queryFn: () => listOf<BankAccount>('/finance/bank-accounts', { page: bankQuery.page, pageSize: bankQuery.pageSize, sort: bankQuery.sort }),
  });

  const [selectedBankId, setSelectedBankId] = React.useState<string>('');
  const activeBank = React.useMemo(() => {
    const items = bankAccountsQ.data?.items ?? [];
    if (items.length === 0) return null;
    return items.find((b) => b.id === selectedBankId) ?? items[0] ?? null;
  }, [bankAccountsQ.data, selectedBankId]);

  const [revealedNumbers, setRevealedNumbers] = React.useState<Record<string, string>>({});
  const revealMut = useMutation({
    mutationFn: (id: string) => api.get<BankAccount>(`/finance/bank-accounts/${id}`, { reveal: 'true' }),
    onSuccess: (res) => {
      if (res.data.accountNumber) {
        setRevealedNumbers((prev) => ({ ...prev, [res.data.id]: res.data.accountNumber! }));
      }
    },
    onError: toast.error,
  });

  // --- Create Bank Account Dialog
  const [bankOpen, setBankOpen] = React.useState(false);
  const [bGlAcct, setBGlAcct] = React.useState('');
  const [bName, setBName] = React.useState('');
  const [bBankName, setBBankName] = React.useState('');
  const [bBranch, setBBranch] = React.useState('');
  const [bAcctNum, setBAcctNum] = React.useState('');
  const [bCurrency, setBCurrency] = React.useState('LKR');
  const [bError, setBError] = React.useState<string | null>(null);

  const createBankMut = useMutation({
    mutationFn: () =>
      api.post<BankAccount>('/finance/bank-accounts', {
        glAccountId: bGlAcct,
        name: bName.trim(),
        bankName: bBankName.trim(),
        branchName: bBranch.trim() || null,
        accountNumber: bAcctNum.trim(),
        currency: bCurrency.trim().toUpperCase(),
      }),
    onSuccess: async (res) => {
      toast.success('Bank account created');
      setBankOpen(false);
      setBName('');
      setBBankName('');
      setBBranch('');
      setBAcctNum('');
      setBError(null);
      setSelectedBankId(res.data.id);
      await qc.invalidateQueries({ queryKey: ['finance', 'bank-accounts'] });
    },
    onError: (e) => setBError(errorMessage(e)),
  });

  // --- Statement Lines & Reconciliations for activeBank
  const [stmtQuery, setStmtQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-lineDate' });
  const [stmtMatchedFilter, setStmtMatchedFilter] = React.useState('');

  const stmtLinesQ = useQuery({
    queryKey: ['finance', 'statement-lines', activeBank?.id, stmtQuery, stmtMatchedFilter],
    enabled: canManageBank && !!activeBank,
    queryFn: () =>
      listOf<StatementLine>(`/finance/bank-accounts/${activeBank!.id}/statement-lines`, {
        page: stmtQuery.page,
        pageSize: stmtQuery.pageSize,
        sort: stmtQuery.sort,
        matched: stmtMatchedFilter || undefined,
      }),
  });

  const [recQuery, setRecQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-statementDate' });
  const recsQ = useQuery({
    queryKey: ['finance', 'reconciliations', activeBank?.id, recQuery],
    enabled: canManageBank && !!activeBank,
    queryFn: () =>
      listOf<BankReconciliation>(`/finance/bank-accounts/${activeBank!.id}/reconciliations`, {
        page: recQuery.page,
        pageSize: recQuery.pageSize,
        sort: recQuery.sort,
      }),
  });

  // --- Import Statement Lines Dialog (CSV lines: YYYY-MM-DD,description,amount,reference)
  const [importOpen, setImportOpen] = React.useState(false);
  const [importText, setImportText] = React.useState(`${todayIso()},Customer deposit,1500.00,DEP-001`);
  const [importError, setImportError] = React.useState<string | null>(null);

  const importStmtMut = useMutation({
    mutationFn: () => {
      const parsed = importText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((row) => {
          const parts = row.split(',').map((p) => p.trim());
          return {
            lineDate: parts[0] ?? '',
            description: parts[1] ?? '',
            amount: parts[2] ?? '',
            reference: parts[3] || null,
          };
        });
      return api.post<{ total: number; imported: number; duplicates: number }>(
        `/finance/bank-accounts/${activeBank!.id}/statement-lines/import`,
        { lines: parsed },
      );
    },
    onSuccess: async (res) => {
      toast.success(`Imported ${res.data.imported} of ${res.data.total} statement lines (${res.data.duplicates} duplicates skipped)`);
      setImportOpen(false);
      setImportError(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'statement-lines', activeBank?.id] });
    },
    onError: (e) => setImportError(errorMessage(e)),
  });

  // --- Match / Unmatch statement line
  const [matchLine, setMatchLine] = React.useState<StatementLine | null>(null);
  const [matchJournalLineId, setMatchJournalLineId] = React.useState('');
  const [matchError, setMatchError] = React.useState<string | null>(null);

  const matchMut = useMutation({
    mutationFn: () =>
      api.post<StatementLine>(`/finance/bank-accounts/${activeBank!.id}/statement-lines/${matchLine!.id}/match`, {
        journalLineId: matchJournalLineId.trim(),
      }),
    onSuccess: async () => {
      toast.success('Statement line matched');
      setMatchLine(null);
      setMatchJournalLineId('');
      setMatchError(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'statement-lines', activeBank?.id] });
    },
    onError: (e) => setMatchError(errorMessage(e)),
  });

  const unmatchMut = useMutation({
    mutationFn: (lineId: string) =>
      api.post<StatementLine>(`/finance/bank-accounts/${activeBank!.id}/statement-lines/${lineId}/unmatch`),
    onSuccess: async () => {
      toast.success('Statement line unmatched');
      await qc.invalidateQueries({ queryKey: ['finance', 'statement-lines', activeBank?.id] });
    },
    onError: toast.error,
  });

  // --- Start & Complete Reconciliation
  const [recOpen, setRecOpen] = React.useState(false);
  const [recDate, setRecDate] = React.useState(todayIso());
  const [recBal, setRecBal] = React.useState('0.00');
  const [recError, setRecError] = React.useState<string | null>(null);
  const [completeRecTarget, setCompleteRecTarget] = React.useState<BankReconciliation | null>(null);

  const createRecMut = useMutation({
    mutationFn: () =>
      api.post<BankReconciliation>(`/finance/bank-accounts/${activeBank!.id}/reconciliations`, {
        statementDate: recDate,
        statementBalance: recBal.trim(),
      }),
    onSuccess: async () => {
      toast.success('Bank reconciliation started');
      setRecOpen(false);
      setRecError(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'reconciliations', activeBank?.id] });
    },
    onError: (e) => setRecError(errorMessage(e)),
  });

  const completeRecMut = useMutation({
    mutationFn: (id: string) => api.post<BankReconciliation>(`/finance/reconciliations/${id}/complete`),
    onSuccess: async () => {
      toast.success('Reconciliation completed');
      setCompleteRecTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance', 'reconciliations', activeBank?.id] }),
        qc.invalidateQueries({ queryKey: ['finance', 'statement-lines', activeBank?.id] }),
      ]);
    },
    onError: (e) => {
      toast.error(e);
      setCompleteRecTarget(null);
    },
  });

  const taxColumns: Column<TaxCode>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (t) => <span className="font-mono font-medium">{t.code}</span> },
    { key: 'name', header: 'Name', sortKey: 'name', cell: (t) => t.name },
    { key: 'rate', header: 'Rate %', sortKey: 'rate', className: 'text-right tabular-nums', cell: (t) => `${Number(t.rate).toFixed(2)}%` },
    { key: 'mode', header: 'Pricing', cell: (t) => <Badge tone="neutral">{t.isInclusive ? 'Inclusive' : 'Exclusive'}</Badge> },
    {
      key: 'effective',
      header: 'Effective',
      sortKey: 'effectiveFrom',
      cell: (t) => `${formatDate(t.effectiveFrom)}${t.effectiveTo ? ` – ${formatDate(t.effectiveTo)}` : ' onwards'}`,
    },
    { key: 'status', header: 'Status', cell: (t) => <StatusBadge status={t.isActive ? 'active' : 'inactive'} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (t) =>
        canManageConfig ? (
          <Button variant="ghost" size="sm" loading={toggleTaxActiveMut.isPending} onClick={() => toggleTaxActiveMut.mutate(t)}>
            {t.isActive ? 'Deactivate' : 'Activate'}
          </Button>
        ) : null,
    },
  ];

  const bankColumns: Column<BankAccount>[] = [
    {
      key: 'name',
      header: 'Account',
      sortKey: 'name',
      cell: (b) => (
        <button
          type="button"
          className="text-left font-medium text-primary hover:underline"
          onClick={() => setSelectedBankId(b.id)}
        >
          {b.name}
        </button>
      ),
    },
    {
      key: 'bankName',
      header: 'Bank',
      sortKey: 'bankName',
      cell: (b) => (
        <span>
          {b.bankName}
          {b.branchName ? ` · ${b.branchName}` : ''}
        </span>
      ),
    },
    {
      key: 'number',
      header: 'Account #',
      cell: (b) => (
        <div className="flex items-center gap-1.5 font-mono text-xs">
          <span>{revealedNumbers[b.id] ?? b.accountNumberMasked}</span>
          {!revealedNumbers[b.id] ? (
            <Button variant="ghost" size="sm" className="h-6 px-1.5" onClick={() => revealMut.mutate(b.id)} aria-label="Reveal account number">
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ),
    },
    { key: 'gl', header: 'GL Account', cell: (b) => <span className="font-mono text-xs">{b.glAccountCode} {b.glAccountName}</span> },
    { key: 'currency', header: 'CCY', sortKey: 'currency', cell: (b) => <Badge tone="info">{b.currency}</Badge> },
    { key: 'status', header: 'Status', cell: (b) => <StatusBadge status={b.isActive ? 'active' : 'inactive'} /> },
  ];

  const stmtColumns: Column<StatementLine>[] = [
    { key: 'lineDate', header: 'Date', sortKey: 'lineDate', cell: (l) => formatDate(l.lineDate) },
    { key: 'description', header: 'Description', cell: (l) => l.description },
    { key: 'reference', header: 'Reference', cell: (l) => l.reference ?? '-' },
    { key: 'amount', header: 'Amount', sortKey: 'amount', className: 'text-right tabular-nums font-medium', cell: (l) => formatMoney(l.amount) },
    {
      key: 'matched',
      header: 'Match',
      cell: (l) => (l.matchedJournalLineId ? <Badge tone="success">Matched</Badge> : <Badge tone="warning">Unmatched</Badge>),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (l) =>
        l.reconciliationId ? (
          <Badge tone="neutral">Reconciled</Badge>
        ) : l.matchedJournalLineId ? (
          <Button variant="ghost" size="sm" loading={unmatchMut.isPending} onClick={() => unmatchMut.mutate(l.id)}>
            <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
            Unmatch
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setMatchLine(l);
              setMatchJournalLineId('');
              setMatchError(null);
            }}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            Match
          </Button>
        ),
    },
  ];

  const recColumns: Column<BankReconciliation>[] = [
    { key: 'statementDate', header: 'Statement Date', sortKey: 'statementDate', cell: (r) => formatDate(r.statementDate) },
    { key: 'statementBalance', header: 'Statement Balance', className: 'text-right tabular-nums', cell: (r) => formatMoney(r.statementBalance) },
    { key: 'bookBalance', header: 'Book Balance', className: 'text-right tabular-nums', cell: (r) => (r.bookBalance !== null ? formatMoney(r.bookBalance) : '-') },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (r) =>
        r.status === 'draft' ? (
          <Button variant="secondary" size="sm" onClick={() => setCompleteRecTarget(r)}>
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Complete
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Tax Codes + Tax Calculator */}
      {canViewReports ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Tax Codes</CardTitle>
                <CardDescription>Effective-dated VAT/GST/WHT tax codes linked to input and output GL accounts.</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Checkbox checked={taxIncludeInactive} onChange={(e) => setTaxIncludeInactive(e.target.checked)} />
                  Inactive
                </label>
                {canManageConfig ? (
                  <Button size="sm" onClick={() => { setTError(null); setTaxOpen(true); }}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    New tax code
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                columns={taxColumns}
                rows={taxCodesQ.data?.items}
                meta={taxCodesQ.data?.meta}
                query={taxQuery}
                onQueryChange={(p) => setTaxQuery((prev) => ({ ...prev, ...p }))}
                loading={taxCodesQ.isPending}
                error={taxCodesQ.error}
                onRetry={() => void taxCodesQ.refetch()}
                rowKey={(t) => t.id}
                caption="Tax Codes"
                emptyTitle="No tax codes configured"
                emptyDescription="Add effective-dated tax codes to calculate taxes on invoices and bills."
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Calculator className="h-4 w-4" aria-hidden="true" />
                Tax Calculator
              </CardTitle>
              <CardDescription>Preview exact net, tax, and gross breakdown using server tax rules.</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  calcTaxMut.mutate();
                }}
              >
                <FormError message={calcError} />
                <Field label="Tax code" htmlFor="tc-calc-code" required>
                  <Select id="tc-calc-code" value={calcCode} onChange={(e) => setCalcCode(e.target.value)} required>
                    <option value="">Select tax code...</option>
                    {(taxCodesQ.data?.items ?? []).map((t) => (
                      <option key={t.id} value={t.code}>
                        {t.code} ({Number(t.rate).toFixed(2)}%)
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Amount" htmlFor="tc-calc-amt" required>
                    <Input id="tc-calc-amt" inputMode="decimal" value={calcAmount} onChange={(e) => setCalcAmount(e.target.value)} required />
                  </Field>
                  <Field label="As of date" htmlFor="tc-calc-date">
                    <Input id="tc-calc-date" type="date" value={calcDate} onChange={(e) => setCalcDate(e.target.value)} />
                  </Field>
                </div>
                <Field label="Pricing mode" htmlFor="tc-calc-mode">
                  <Select id="tc-calc-mode" value={calcMode} onChange={(e) => setCalcMode(e.target.value as typeof calcMode)}>
                    <option value="default">Use tax code default</option>
                    <option value="exclusive">Exclusive (add tax)</option>
                    <option value="inclusive">Inclusive (extract tax)</option>
                  </Select>
                </Field>
                <Button type="submit" className="w-full" loading={calcTaxMut.isPending}>
                  Calculate tax
                </Button>
              </form>

              {calcResult ? (
                <dl className="mt-4 space-y-1.5 rounded-md border border-border bg-muted/30 p-3 text-sm tabular-nums">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Effective Rate</dt>
                    <dd className="font-medium">{Number(calcResult.rate).toFixed(2)}% ({calcResult.isInclusive ? 'Inc.' : 'Excl.'})</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Net Amount</dt>
                    <dd className="font-medium">{formatMoney(calcResult.net)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Tax Amount</dt>
                    <dd className="font-medium">{formatMoney(calcResult.tax)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-border pt-1.5 font-semibold">
                    <dt>Gross Total</dt>
                    <dd>{formatMoney(calcResult.gross)}</dd>
                  </div>
                </dl>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Bank Accounts, Statements & Reconciliations */}
      {canManageBank ? (
        <>
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Landmark className="h-4 w-4" aria-hidden="true" />
                  Bank Accounts
                </CardTitle>
                <CardDescription>Encrypted bank accounts linked 1:1 with cash GL accounts. Click an account to manage statements &amp; reconciliations.</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link href="/banking" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
                  Open Full Banking
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
                <Button size="sm" onClick={() => { setBError(null); setBankOpen(true); }}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New bank account
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                columns={bankColumns}
                rows={bankAccountsQ.data?.items}
                meta={bankAccountsQ.data?.meta}
                query={bankQuery}
                onQueryChange={(p) => setBankQuery((prev) => ({ ...prev, ...p }))}
                loading={bankAccountsQ.isPending}
                error={bankAccountsQ.error}
                onRetry={() => void bankAccountsQ.refetch()}
                rowKey={(b) => b.id}
                caption="Bank Accounts"
                emptyTitle="No bank accounts"
                emptyDescription="Link a cash GL account to a bank account to import statements and reconcile."
              />
            </CardContent>
          </Card>

          {activeBank ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Statement Lines — {activeBank.name}</CardTitle>
                    <CardDescription>{activeBank.bankName} ({activeBank.accountNumberMasked})</CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Select aria-label="Match filter" className="w-32" value={stmtMatchedFilter} onChange={(e) => setStmtMatchedFilter(e.target.value)}>
                      <option value="">All lines</option>
                      <option value="false">Unmatched</option>
                      <option value="true">Matched</option>
                    </Select>
                    <Button size="sm" variant="secondary" onClick={() => { setImportError(null); setImportOpen(true); }}>
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      Import
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  <DataTable
                    columns={stmtColumns}
                    rows={stmtLinesQ.data?.items}
                    meta={stmtLinesQ.data?.meta}
                    query={stmtQuery}
                    onQueryChange={(p) => setStmtQuery((prev) => ({ ...prev, ...p }))}
                    loading={stmtLinesQ.isPending}
                    error={stmtLinesQ.error}
                    onRetry={() => void stmtLinesQ.refetch()}
                    rowKey={(l) => l.id}
                    caption="Statement Lines"
                    emptyTitle="No statement lines"
                    emptyDescription="Import bank statement lines to match them against posted GL journal lines."
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Reconciliations — {activeBank.name}</CardTitle>
                    <CardDescription>Verify bank statement balance against matched GL book balance.</CardDescription>
                  </div>
                  <Button size="sm" onClick={() => { setRecError(null); setRecDate(todayIso()); setRecOpen(true); }}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Start reconciliation
                  </Button>
                </CardHeader>
                <CardContent className="p-0">
                  <DataTable
                    columns={recColumns}
                    rows={recsQ.data?.items}
                    meta={recsQ.data?.meta}
                    query={recQuery}
                    onQueryChange={(p) => setRecQuery((prev) => ({ ...prev, ...p }))}
                    loading={recsQ.isPending}
                    error={recsQ.error}
                    onRetry={() => void recsQ.refetch()}
                    rowKey={(r) => r.id}
                    caption="Bank Reconciliations"
                    emptyTitle="No reconciliations"
                    emptyDescription="Start a reconciliation with the closing date and balance from your bank statement."
                  />
                </CardContent>
              </Card>
            </div>
          ) : null}
        </>
      ) : (
        <Card>
          <CardContent>
            <EmptyState
              title="Bank management restricted"
              description="You need accounting.bank.manage permission to view and reconcile bank accounts."
            />
          </CardContent>
        </Card>
      )}

      {/* Create Tax Code Dialog */}
      <Dialog open={taxOpen} onOpenChange={setTaxOpen}>
        <DialogContent title="New tax code" description="Configure an effective-dated tax code and its input/output GL accounts.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setTError(null);
              createTaxMut.mutate();
            }}
          >
            <FormError message={tError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Code" htmlFor="tc-code" required>
                <Input id="tc-code" value={tCode} onChange={(e) => setTCode(e.target.value)} placeholder="e.g. VAT18" required />
              </Field>
              <Field label="Rate (%)" htmlFor="tc-rate" required>
                <Input id="tc-rate" inputMode="decimal" value={tRate} onChange={(e) => setTRate(e.target.value)} required />
              </Field>
            </div>
            <Field label="Name" htmlFor="tc-name" required>
              <Input id="tc-name" value={tName} onChange={(e) => setTName(e.target.value)} placeholder="e.g. Standard VAT 18%" required />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Effective from" htmlFor="tc-from" required>
                <Input id="tc-from" type="date" value={tFrom} onChange={(e) => setTFrom(e.target.value)} required />
              </Field>
              <Field label="Effective to (optional)" htmlFor="tc-to">
                <Input id="tc-to" type="date" value={tTo} onChange={(e) => setTTo(e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Input tax GL (AP)" htmlFor="tc-in">
                <Select id="tc-in" value={tInputAcct} onChange={(e) => setTInputAcct(e.target.value)}>
                  <option value="">None</option>
                  {(postableAccountsQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Output tax GL (AR)" htmlFor="tc-out">
                <Select id="tc-out" value={tOutputAcct} onChange={(e) => setTOutputAcct(e.target.value)}>
                  <option value="">None</option>
                  {(postableAccountsQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={tInclusive} onChange={(e) => setTInclusive(e.target.checked)} />
              Tax inclusive by default
            </label>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setTaxOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createTaxMut.isPending}>Create tax code</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Bank Account Dialog */}
      <Dialog open={bankOpen} onOpenChange={setBankOpen}>
        <DialogContent title="New bank account" description="Link a cash/bank GL account (marked isCash=true) to a real bank account.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setBError(null);
              createBankMut.mutate();
            }}
          >
            <FormError message={bError} />
            <Field label="Cash GL account" htmlFor="ba-gl" required>
              <Select id="ba-gl" value={bGlAcct} onChange={(e) => setBGlAcct(e.target.value)} required>
                <option value="">Select cash GL account...</option>
                {(cashAccountsQ.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Display name" htmlFor="ba-name" required>
                <Input id="ba-name" value={bName} onChange={(e) => setBName(e.target.value)} placeholder="e.g. Main Operating Account" required />
              </Field>
              <Field label="Currency (3-letter)" htmlFor="ba-ccy" required>
                <Input id="ba-ccy" maxLength={3} value={bCurrency} onChange={(e) => setBCurrency(e.target.value.toUpperCase())} required />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Bank name" htmlFor="ba-bank" required>
                <Input id="ba-bank" value={bBankName} onChange={(e) => setBBankName(e.target.value)} required />
              </Field>
              <Field label="Branch name" htmlFor="ba-branch">
                <Input id="ba-branch" value={bBranch} onChange={(e) => setBBranch(e.target.value)} />
              </Field>
            </div>
            <Field label="Account number" htmlFor="ba-num" required hint="Stored encrypted; only the last 4 digits are displayed by default.">
              <Input id="ba-num" value={bAcctNum} onChange={(e) => setBAcctNum(e.target.value)} required />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setBankOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createBankMut.isPending}>Create bank account</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Import Statement Lines Dialog */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent
          className="max-w-xl"
          title="Import statement lines"
          description="Enter one line per row as: YYYY-MM-DD,description,amount,reference (positive = deposit, negative = withdrawal)."
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setImportError(null);
              importStmtMut.mutate();
            }}
          >
            <FormError message={importError} />
            <Field label="Statement rows (CSV)" htmlFor="stmt-csv" required>
              <Textarea
                id="stmt-csv"
                className="min-h-36 font-mono text-xs"
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                required
              />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setImportOpen(false)}>Cancel</Button>
              <Button type="submit" loading={importStmtMut.isPending}>Import lines</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Match Statement Line Dialog */}
      <Dialog open={!!matchLine} onOpenChange={(open) => { if (!open) setMatchLine(null); }}>
        <DialogContent
          title="Match statement line"
          description={matchLine ? `${formatDate(matchLine.lineDate)} · ${matchLine.description} · ${formatMoney(matchLine.amount)}` : undefined}
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setMatchError(null);
              matchMut.mutate();
            }}
          >
            <FormError message={matchError} />
            <Field label="Posted Journal Line UUID" htmlFor="match-jl" required hint="Must belong to this bank account's GL account with matching signed amount.">
              <Input id="match-jl" value={matchJournalLineId} onChange={(e) => setMatchJournalLineId(e.target.value)} placeholder="Journal line UUID" required />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setMatchLine(null)}>Cancel</Button>
              <Button type="submit" loading={matchMut.isPending}>Match line</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Start Reconciliation Dialog */}
      <Dialog open={recOpen} onOpenChange={setRecOpen}>
        <DialogContent title="Start bank reconciliation" description={activeBank ? `For ${activeBank.name}` : undefined}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setRecError(null);
              createRecMut.mutate();
            }}
          >
            <FormError message={recError} />
            <Field label="Statement closing date" htmlFor="rec-date" required>
              <Input id="rec-date" type="date" value={recDate} onChange={(e) => setRecDate(e.target.value)} required />
            </Field>
            <Field label="Statement closing balance" htmlFor="rec-bal" required>
              <Input id="rec-bal" inputMode="decimal" value={recBal} onChange={(e) => setRecBal(e.target.value)} required />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRecOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createRecMut.isPending}>Start reconciliation</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Complete Reconciliation Confirm */}
      <ConfirmDialog
        open={!!completeRecTarget}
        onOpenChange={(open) => { if (!open) setCompleteRecTarget(null); }}
        title="Complete bank reconciliation?"
        description="Requires all statement lines up to the statement date to be matched and the statement balance to equal the reconciled GL balance."
        confirmLabel="Complete reconciliation"
        loading={completeRecMut.isPending}
        onConfirm={() => { if (completeRecTarget) completeRecMut.mutate(completeRecTarget.id); }}
      />
    </div>
  );
}
