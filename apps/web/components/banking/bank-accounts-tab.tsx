'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CreditCard,
  Eye,
  Landmark,
  Pencil,
  Plus,
  Star,
  Wallet,
} from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { formatMoney, type BankAccount, type BankAccountType, type GlAccount } from '@/components/finance/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { todayIso } from '@/lib/utils';
import { ACCOUNT_TYPE_LABELS, type BankingSummary, type SriLankaBankDirectory } from './types';

function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'default',
}: {
  label: string;
  value: string;
  sub?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'default' | 'success' | 'warning' | 'danger';
}) {
  const toneCls =
    tone === 'success'
      ? 'text-emerald-600 dark:text-emerald-400'
      : tone === 'warning'
        ? 'text-amber-600 dark:text-amber-400'
        : tone === 'danger'
          ? 'text-destructive'
          : 'text-foreground';
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <p className={`mt-1 truncate text-lg font-semibold tabular-nums ${toneCls}`}>{value}</p>
            {sub ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</p> : null}
          </div>
          <div className="rounded-md bg-muted p-2 text-muted-foreground">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

interface AccountFormState {
  id: string | null;
  version: number;
  glAccountId: string;
  autoCreateGlAccount: boolean;
  name: string;
  bankCode: string;
  bankName: string;
  branchName: string;
  branchCode: string;
  swiftCode: string;
  accountHolderName: string;
  accountType: BankAccountType;
  accountNumber: string;
  iban: string;
  currency: string;
  openingBalance: string;
  openingBalanceDate: string;
  openingOffsetAccountId: string;
  overdraftLimit: string;
  isDefault: boolean;
  isActive: boolean;
  address: string;
  contactPhone: string;
  contactEmail: string;
  relationshipManager: string;
  notes: string;
}

const emptyForm = (): AccountFormState => ({
  id: null,
  version: 1,
  glAccountId: '',
  autoCreateGlAccount: true,
  name: '',
  bankCode: '',
  bankName: '',
  branchName: '',
  branchCode: '',
  swiftCode: '',
  accountHolderName: '',
  accountType: 'current',
  accountNumber: '',
  iban: '',
  currency: 'LKR',
  openingBalance: '0.00',
  openingBalanceDate: todayIso(),
  openingOffsetAccountId: '',
  overdraftLimit: '0.00',
  isDefault: false,
  isActive: true,
  address: '',
  contactPhone: '',
  contactEmail: '',
  relationshipManager: '',
  notes: '',
});

export function BankAccountsTab() {
  const toast = useToast();
  const qc = useQueryClient();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 20, sort: 'name' });
  const [search, setSearch] = React.useState('');
  const [includeInactive, setIncludeInactive] = React.useState(false);
  const [revealed, setRevealed] = React.useState<Record<string, string>>({});

  const summaryQ = useQuery({
    queryKey: ['banking', 'summary'],
    queryFn: async () => (await api.get<BankingSummary>('/finance/banking/summary')).data,
  });

  const dirQ = useQuery({
    queryKey: ['banking', 'lk-directory'],
    staleTime: Infinity,
    queryFn: async () => (await api.get<SriLankaBankDirectory>('/finance/bank-directory/sri-lanka')).data,
  });

  const accountsQ = useQuery({
    queryKey: ['finance', 'bank-accounts', query, search, includeInactive],
    queryFn: () =>
      listOf<BankAccount>('/finance/bank-accounts', {
        page: query.page,
        pageSize: query.pageSize,
        sort: query.sort,
        q: search || undefined,
        includeInactive: includeInactive ? 'true' : undefined,
      }),
  });

  const cashGlQ = useQuery({
    queryKey: ['finance', 'accounts', 'cash'],
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 100, isCash: 'true', sort: 'code' })).items,
  });

  const postableGlQ = useQuery({
    queryKey: ['finance', 'accounts', 'postable'],
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 200, isPostable: 'true', sort: 'code' })).items,
  });

  const revealMut = useMutation({
    mutationFn: (id: string) => api.get<BankAccount>(`/finance/bank-accounts/${id}`, { reveal: 'true' }),
    onSuccess: (res) => {
      if (res.data.accountNumber) setRevealed((p) => ({ ...p, [res.data.id]: res.data.accountNumber! }));
    },
    onError: toast.error,
  });

  const [open, setOpen] = React.useState(false);
  const [form, setForm] = React.useState<AccountFormState>(emptyForm);
  const [err, setErr] = React.useState<string | null>(null);

  const openCreate = () => {
    setForm(emptyForm());
    setErr(null);
    setOpen(true);
  };

  const openEdit = (b: BankAccount) => {
    setForm({
      id: b.id,
      version: b.version,
      glAccountId: b.glAccountId,
      autoCreateGlAccount: false,
      name: b.name,
      bankCode: b.bankCode ?? '',
      bankName: b.bankName,
      branchName: b.branchName ?? '',
      branchCode: b.branchCode ?? '',
      swiftCode: b.swiftCode ?? '',
      accountHolderName: b.accountHolderName ?? '',
      accountType: b.accountType ?? 'current',
      accountNumber: '',
      iban: b.iban ?? '',
      currency: b.currency,
      openingBalance: Number(b.openingBalance ?? 0).toFixed(2),
      openingBalanceDate: b.openingBalanceDate ?? '',
      openingOffsetAccountId: '',
      overdraftLimit: Number(b.overdraftLimit ?? 0).toFixed(2),
      isDefault: b.isDefault,
      isActive: b.isActive,
      address: b.address ?? '',
      contactPhone: b.contactPhone ?? '',
      contactEmail: b.contactEmail ?? '',
      relationshipManager: b.relationshipManager ?? '',
      notes: b.notes ?? '',
    });
    setErr(null);
    setOpen(true);
  };

  const handleBankPreset = (bankCode: string) => {
    const found = (dirQ.data?.banks ?? []).find((b) => b.bankCode === bankCode);
    if (!found) {
      setForm((f) => ({ ...f, bankCode }));
      return;
    }
    setForm((f) => ({
      ...f,
      bankCode: found.bankCode,
      bankName: found.name,
      swiftCode: found.swiftCode || f.swiftCode,
      name: f.name || `${found.shortName} ${f.accountType === 'current' ? 'Current' : 'Account'}`,
    }));
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      if (form.id) {
        return api.patch<BankAccount>(`/finance/bank-accounts/${form.id}`, {
          version: form.version,
          name: form.name.trim(),
          bankName: form.bankName.trim(),
          bankCode: form.bankCode.trim() || null,
          branchName: form.branchName.trim() || null,
          branchCode: form.branchCode.trim() || null,
          swiftCode: form.swiftCode.trim() || null,
          accountHolderName: form.accountHolderName.trim() || null,
          accountType: form.accountType,
          iban: form.iban.trim() || null,
          openingBalance: form.openingBalance.trim() || '0',
          openingBalanceDate: form.openingBalanceDate || null,
          overdraftLimit: form.overdraftLimit.trim() || '0',
          isDefault: form.isDefault,
          isActive: form.isActive,
          address: form.address.trim() || null,
          contactPhone: form.contactPhone.trim() || null,
          contactEmail: form.contactEmail.trim() || null,
          relationshipManager: form.relationshipManager.trim() || null,
          notes: form.notes.trim() || null,
        });
      }
      return api.post<BankAccount>('/finance/bank-accounts', {
        glAccountId: form.autoCreateGlAccount ? null : form.glAccountId || null,
        autoCreateGlAccount: form.autoCreateGlAccount,
        name: form.name.trim(),
        bankName: form.bankName.trim(),
        bankCode: form.bankCode.trim() || null,
        branchName: form.branchName.trim() || null,
        branchCode: form.branchCode.trim() || null,
        swiftCode: form.swiftCode.trim() || null,
        accountHolderName: form.accountHolderName.trim() || null,
        accountType: form.accountType,
        iban: form.iban.trim() || null,
        accountNumber: form.accountNumber.trim(),
        currency: form.currency.trim().toUpperCase(),
        openingBalance: form.openingBalance.trim() || '0',
        openingBalanceDate: form.openingBalanceDate || null,
        openingOffsetAccountId: form.openingOffsetAccountId || null,
        overdraftLimit: form.overdraftLimit.trim() || '0',
        isDefault: form.isDefault,
        address: form.address.trim() || null,
        contactPhone: form.contactPhone.trim() || null,
        contactEmail: form.contactEmail.trim() || null,
        relationshipManager: form.relationshipManager.trim() || null,
        notes: form.notes.trim() || null,
      });
    },
    onSuccess: async () => {
      toast.success(form.id ? 'Company bank account updated' : 'Company bank account created');
      setOpen(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance', 'bank-accounts'] }),
        qc.invalidateQueries({ queryKey: ['banking', 'summary'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'accounts'] }),
      ]);
    },
    onError: (e) => setErr(errorMessage(e)),
  });

  const s = summaryQ.data;
  const ccy = s?.baseCurrency ?? 'LKR';

  const columns: Column<BankAccount>[] = [
    {
      key: 'name',
      header: 'Account',
      sortKey: 'name',
      cell: (b) => (
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 font-medium">
            <span>{b.name}</span>
            {b.isDefault ? (
              <Badge tone="info" className="gap-1">
                <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                Primary
              </Badge>
            ) : null}
          </div>
          {b.accountHolderName ? <div className="text-xs text-muted-foreground">{b.accountHolderName}</div> : null}
        </div>
      ),
    },
    {
      key: 'bank',
      header: 'Bank & Branch (SLIPS)',
      sortKey: 'bankName',
      cell: (b) => (
        <div className="space-y-0.5 text-xs">
          <div className="font-medium text-foreground">
            {b.bankName}
            {b.bankCode ? <span className="ml-1.5 font-mono text-muted-foreground">[{b.bankCode}]</span> : null}
          </div>
          <div className="text-muted-foreground">
            {b.branchName || '—'}
            {b.branchCode ? ` · Br ${b.branchCode}` : ''}
            {b.swiftCode ? ` · ${b.swiftCode}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      cell: (b) => <Badge tone="neutral">{ACCOUNT_TYPE_LABELS[b.accountType] ?? b.accountType}</Badge>,
    },
    {
      key: 'number',
      header: 'Account #',
      cell: (b) => (
        <div className="flex items-center gap-1 font-mono text-xs">
          <span>{revealed[b.id] ?? b.accountNumberMasked}</span>
          {!revealed[b.id] ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5"
              onClick={() => revealMut.mutate(b.id)}
              aria-label="Reveal account number"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ),
    },
    {
      key: 'bookBalance',
      header: 'Book Balance',
      className: 'text-right tabular-nums',
      cell: (b) => (
        <div>
          <div className="font-semibold">{formatMoney(b.bookBalance, b.currency)}</div>
          {Number(b.overdraftLimit) > 0 ? (
            <div className="text-[11px] text-muted-foreground">OD: {formatMoney(b.overdraftLimit, b.currency)}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'available',
      header: 'Available',
      className: 'text-right tabular-nums text-xs',
      cell: (b) => (
        <div>
          <div className="font-medium">{formatMoney(b.availableBalance, b.currency)}</div>
          {Number(b.pendingInCheques) > 0 ? (
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400">+{formatMoney(b.pendingInCheques)} in chq</div>
          ) : null}
          {Number(b.pendingOutCheques) > 0 ? (
            <div className="text-[11px] text-amber-600 dark:text-amber-400">-{formatMoney(b.pendingOutCheques)} out chq</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'gl',
      header: 'GL Account',
      cell: (b) => <span className="font-mono text-xs text-muted-foreground">{b.glAccountCode}</span>,
    },
    { key: 'status', header: 'Status', cell: (b) => <StatusBadge status={b.isActive ? 'active' : 'inactive'} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (b) => (
        <Button variant="ghost" size="sm" onClick={() => openEdit(b)} aria-label={`Edit ${b.name}`}>
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label={`Total Bank Balance (${ccy})`}
          value={s ? formatMoney(s.totalBookBalance, ccy) : '—'}
          sub={s ? `${s.activeAccounts} active of ${s.totalAccounts} accounts · OD ${formatMoney(s.totalOverdraftLimit)}` : undefined}
          icon={Landmark}
        />
        <KpiCard
          label="Incoming Cheques (In Hand / Deposited)"
          value={s ? formatMoney(Number(s.cheques.incomingPendingTotal) + Number(s.cheques.incomingDepositedTotal), ccy) : '—'}
          sub={
            s
              ? `${s.cheques.incomingPendingCount} pending (${s.cheques.dueToDepositCount} due) · ${s.cheques.incomingDepositedCount} deposited`
              : undefined
          }
          icon={ArrowDownLeft}
          tone="success"
        />
        <KpiCard
          label="Outgoing Cheques (Pending)"
          value={s ? formatMoney(s.cheques.outgoingPendingTotal, ccy) : '—'}
          sub={s ? `${s.cheques.outgoingPendingCount} awaiting clearing · ${s.activeChequeBooks} cheque books` : undefined}
          icon={ArrowUpRight}
          tone="warning"
        />
        <KpiCard
          label="This Month Deposits & Cards"
          value={
            s
              ? formatMoney(
                  Number(s.thisMonth.cashDeposits) + Number(s.thisMonth.chequeDeposits) + Number(s.thisMonth.cardReceipts),
                  ccy,
                )
              : '—'
          }
          sub={s ? `Cash ${formatMoney(s.thisMonth.cashDeposits)} · Card ${formatMoney(s.thisMonth.cardReceipts)}` : undefined}
          icon={CreditCard}
        />
      </div>

      {/* Company Bank Accounts Table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4" aria-hidden="true" />
              Company Bank Accounts
            </CardTitle>
            <CardDescription>
              Structured for Sri Lankan CBSL / LankaPay (SLIPS &amp; CEFTS) routing with 4-digit bank codes, 3-digit branch codes, SWIFT/BIC, and encrypted account numbers.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox value={search} onChange={(v) => { setSearch(v); setQuery((p) => ({ ...p, page: 1 })); }} placeholder="Search bank, branch, code, last 4..." />
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Checkbox checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} />
              Show inactive
            </label>
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New company bank account
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable
            columns={columns}
            rows={accountsQ.data?.items}
            meta={accountsQ.data?.meta}
            query={query}
            onQueryChange={(p) => setQuery((prev) => ({ ...prev, ...p }))}
            loading={accountsQ.isPending}
            error={accountsQ.error}
            onRetry={() => void accountsQ.refetch()}
            rowKey={(b) => b.id}
            caption="Company Bank Accounts"
            emptyTitle="No company bank accounts"
            emptyDescription="Add your first Sri Lankan company bank account (e.g. BOC, Commercial Bank, HNB, Sampath, People's Bank) to track deposits, cheques, and card payments."
          />
        </CardContent>
      </Card>

      {/* Secondary quick month stats */}
      {s ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <KpiCard label="Card Payments (Out, Month)" value={formatMoney(s.thisMonth.cardPayments, ccy)} sub={`Card MDR/fees: ${formatMoney(s.thisMonth.cardFees, ccy)}`} icon={CreditCard} />
          <KpiCard label="SLIPS / CEFTS Transfers In (Month)" value={formatMoney(s.thisMonth.transfersIn, ccy)} sub={`Transfers out: ${formatMoney(s.thisMonth.transfersOut, ccy)}`} icon={Wallet} />
          <KpiCard
            label="Bounced / Returned Cheques"
            value={String(s.cheques.bouncedCount)}
            sub={s.cheques.bouncedCount > 0 ? 'Requires follow-up or re-presentation' : 'All clear'}
            icon={Landmark}
            tone={s.cheques.bouncedCount > 0 ? 'danger' : 'default'}
          />
        </div>
      ) : null}

      {/* Create / Edit Company Bank Account Dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[90vh] max-w-2xl overflow-y-auto"
          title={form.id ? 'Edit company bank account' : 'New company bank account'}
          description="Pick a Sri Lankan bank from the CBSL / LankaPay directory to auto-fill its 4-digit SLIPS code and SWIFT/BIC, or enter any foreign bank manually."
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setErr(null);
              saveMut.mutate();
            }}
          >
            <FormError message={err} />

            {/* Sri Lankan Bank Directory Picker */}
            <Field label="Sri Lankan bank directory (auto-fill)" htmlFor="cb-preset">
              <Select
                id="cb-preset"
                value={dirQ.data?.banks.some((b) => b.bankCode === form.bankCode) ? form.bankCode : ''}
                onChange={(e) => handleBankPreset(e.target.value)}
              >
                <option value="">Select a Sri Lankan bank (optional)...</option>
                <optgroup label="Licensed Commercial Banks (LCB)">
                  {(dirQ.data?.banks ?? [])
                    .filter((b) => b.category === 'lcb')
                    .map((b) => (
                      <option key={b.bankCode} value={b.bankCode}>
                        {b.bankCode} — {b.name} ({b.shortName})
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Licensed Specialised Banks (LSB)">
                  {(dirQ.data?.banks ?? [])
                    .filter((b) => b.category === 'lsb')
                    .map((b) => (
                      <option key={b.bankCode} value={b.bankCode}>
                        {b.bankCode} — {b.name}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Licensed Finance Companies">
                  {(dirQ.data?.banks ?? [])
                    .filter((b) => b.category === 'lfc')
                    .map((b) => (
                      <option key={b.bankCode} value={b.bankCode}>
                        {b.bankCode} — {b.name}
                      </option>
                    ))}
                </optgroup>
              </Select>
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Display name" htmlFor="cb-name" required>
                <Input
                  id="cb-name"
                  required
                  placeholder="e.g. Commercial Bank - Main Current"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
              </Field>
              <Field label="Account holder / legal title" htmlFor="cb-holder">
                <Input
                  id="cb-holder"
                  placeholder="e.g. Infinicodex (Pvt) Ltd"
                  value={form.accountHolderName}
                  onChange={(e) => setForm((f) => ({ ...f, accountHolderName: e.target.value }))}
                />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Bank name" htmlFor="cb-bank" required className="sm:col-span-2">
                <Input
                  id="cb-bank"
                  required
                  placeholder="e.g. Commercial Bank of Ceylon PLC"
                  value={form.bankName}
                  onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))}
                />
              </Field>
              <Field label="Bank code (SLIPS 4-digit)" htmlFor="cb-bcode">
                <Input
                  id="cb-bcode"
                  className="font-mono"
                  placeholder="7056"
                  maxLength={16}
                  value={form.bankCode}
                  onChange={(e) => setForm((f) => ({ ...f, bankCode: e.target.value }))}
                />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Branch name" htmlFor="cb-branch">
                <Input
                  id="cb-branch"
                  placeholder="e.g. Colombo Main / Pettah"
                  value={form.branchName}
                  onChange={(e) => setForm((f) => ({ ...f, branchName: e.target.value }))}
                />
              </Field>
              <Field label="Branch code (3-digit)" htmlFor="cb-brcode">
                <Input
                  id="cb-brcode"
                  className="font-mono"
                  placeholder="001"
                  maxLength={16}
                  value={form.branchCode}
                  onChange={(e) => setForm((f) => ({ ...f, branchCode: e.target.value }))}
                />
              </Field>
              <Field label="SWIFT / BIC code" htmlFor="cb-swift">
                <Input
                  id="cb-swift"
                  className="font-mono uppercase"
                  placeholder="CCEYLKLX"
                  maxLength={16}
                  value={form.swiftCode}
                  onChange={(e) => setForm((f) => ({ ...f, swiftCode: e.target.value.toUpperCase() }))}
                />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Account type" htmlFor="cb-type" required>
                <Select
                  id="cb-type"
                  value={form.accountType}
                  onChange={(e) => setForm((f) => ({ ...f, accountType: e.target.value as BankAccountType }))}
                >
                  {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Currency" htmlFor="cb-ccy" required>
                <Select
                  id="cb-ccy"
                  disabled={!!form.id}
                  value={form.currency}
                  onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
                >
                  <option value="LKR">LKR — Sri Lankan Rupee</option>
                  <option value="USD">USD — US Dollar</option>
                  <option value="EUR">EUR — Euro</option>
                  <option value="GBP">GBP — British Pound</option>
                  <option value="AUD">AUD — Australian Dollar</option>
                  <option value="SGD">SGD — Singapore Dollar</option>
                  <option value="AED">AED — UAE Dirham</option>
                </Select>
              </Field>
              {!form.id ? (
                <Field label="Account number" htmlFor="cb-num" required hint="Encrypted at rest">
                  <Input
                    id="cb-num"
                    required
                    className="font-mono"
                    placeholder="e.g. 1000456789"
                    value={form.accountNumber}
                    onChange={(e) => setForm((f) => ({ ...f, accountNumber: e.target.value }))}
                  />
                </Field>
              ) : (
                <Field label="IBAN (optional)" htmlFor="cb-iban">
                  <Input
                    id="cb-iban"
                    className="font-mono uppercase"
                    value={form.iban}
                    onChange={(e) => setForm((f) => ({ ...f, iban: e.target.value.toUpperCase() }))}
                  />
                </Field>
              )}
            </div>

            {!form.id ? (
              <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <Checkbox
                    checked={form.autoCreateGlAccount}
                    onChange={(e) => setForm((f) => ({ ...f, autoCreateGlAccount: e.target.checked }))}
                  />
                  Automatically create &amp; link a Cash/Bank GL account (recommended)
                </label>
                {!form.autoCreateGlAccount ? (
                  <Field label="Link existing Cash GL account" htmlFor="cb-gl" required>
                    <Select
                      id="cb-gl"
                      required
                      value={form.glAccountId}
                      onChange={(e) => setForm((f) => ({ ...f, glAccountId: e.target.value }))}
                    >
                      <option value="">Select cash GL account...</option>
                      {(cashGlQ.data ?? []).map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} — {a.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : null}
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Opening balance" htmlFor="cb-open">
                <Input
                  id="cb-open"
                  inputMode="decimal"
                  className="font-mono"
                  value={form.openingBalance}
                  onChange={(e) => setForm((f) => ({ ...f, openingBalance: e.target.value }))}
                />
              </Field>
              <Field label="Opening balance date" htmlFor="cb-opendate">
                <Input
                  id="cb-opendate"
                  type="date"
                  value={form.openingBalanceDate}
                  onChange={(e) => setForm((f) => ({ ...f, openingBalanceDate: e.target.value }))}
                />
              </Field>
              <Field label="Overdraft (OD) limit" htmlFor="cb-od">
                <Input
                  id="cb-od"
                  inputMode="decimal"
                  className="font-mono"
                  value={form.overdraftLimit}
                  onChange={(e) => setForm((f) => ({ ...f, overdraftLimit: e.target.value }))}
                />
              </Field>
            </div>

            {!form.id && Number(form.openingBalance) !== 0 ? (
              <Field
                label="Opening balance offset GL account (optional — posts opening journal)"
                htmlFor="cb-offset"
              >
                <Select
                  id="cb-offset"
                  value={form.openingOffsetAccountId}
                  onChange={(e) => setForm((f) => ({ ...f, openingOffsetAccountId: e.target.value }))}
                >
                  <option value="">Do not post opening journal now</option>
                  {(postableGlQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Relationship manager" htmlFor="cb-rm">
                <Input
                  id="cb-rm"
                  value={form.relationshipManager}
                  onChange={(e) => setForm((f) => ({ ...f, relationshipManager: e.target.value }))}
                />
              </Field>
              <Field label="Branch phone" htmlFor="cb-phone">
                <Input
                  id="cb-phone"
                  placeholder="+94 11 ..."
                  value={form.contactPhone}
                  onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))}
                />
              </Field>
              <Field label="Branch email" htmlFor="cb-email">
                <Input
                  id="cb-email"
                  type="email"
                  value={form.contactEmail}
                  onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))}
                />
              </Field>
            </div>

            <Field label="Branch address" htmlFor="cb-addr">
              <Input
                id="cb-addr"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              />
            </Field>

            <Field label="Notes" htmlFor="cb-notes">
              <Textarea
                id="cb-notes"
                rows={2}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </Field>

            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.isDefault} onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))} />
                Set as primary company bank account
              </label>
              {form.id ? (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />
                  Active
                </label>
              ) : null}
            </div>

            <DialogFooter>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saveMut.isPending}>
                {form.id ? 'Save changes' : 'Create bank account'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
