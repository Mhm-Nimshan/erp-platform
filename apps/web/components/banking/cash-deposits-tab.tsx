'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Calculator, Plus, XCircle } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { formatMoney, type BankAccount, type GlAccount } from '@/components/finance/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import { LKR_DENOMINATIONS, txnTone, type BankTransaction } from './types';

export function CashDepositsTab() {
  const toast = useToast();
  const qc = useQueryClient();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 20, sort: '-txnDate' });
  const [search, setSearch] = React.useState('');
  const [modeFilter, setModeFilter] = React.useState<'cash_deposit,cash_withdrawal' | 'cash_deposit' | 'cash_withdrawal'>('cash_deposit,cash_withdrawal');
  const [bankFilter, setBankFilter] = React.useState('');

  const banksQ = useQuery({
    queryKey: ['finance', 'bank-accounts', 'all-active'],
    queryFn: async () => (await listOf<BankAccount>('/finance/bank-accounts', { pageSize: 100, sort: 'name' })).items,
  });

  const postableGlQ = useQuery({
    queryKey: ['finance', 'accounts', 'postable'],
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 200, isPostable: 'true', sort: 'code' })).items,
  });

  const txnsQ = useQuery({
    queryKey: ['banking', 'transactions', 'cash', query, search, modeFilter, bankFilter],
    queryFn: () =>
      listOf<BankTransaction>('/finance/banking/transactions', {
        txnTypes: modeFilter,
        bankAccountId: bankFilter || undefined,
        page: query.page,
        pageSize: query.pageSize,
        sort: query.sort,
        q: search || undefined,
      }),
  });

  const invalidate = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['banking', 'transactions'] }),
      qc.invalidateQueries({ queryKey: ['banking', 'summary'] }),
      qc.invalidateQueries({ queryKey: ['finance', 'bank-accounts'] }),
    ]);

  // --- Record Cash Deposit / Withdrawal Dialog
  const [open, setOpen] = React.useState(false);
  const [txnType, setTxnType] = React.useState<'cash_deposit' | 'cash_withdrawal'>('cash_deposit');
  const [bankAccountId, setBankAccountId] = React.useState('');
  const [txnDate, setTxnDate] = React.useState(todayIso());
  const [amount, setAmount] = React.useState('');
  const [channel, setChannel] = React.useState('cash');
  const [slipNo, setSlipNo] = React.useState('');
  const [depositedBy, setDepositedBy] = React.useState('');
  const [counterAccountId, setCounterAccountId] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [showDenoms, setShowDenoms] = React.useState(false);
  const [denoms, setDenoms] = React.useState<Record<string, string>>({});
  const [err, setErr] = React.useState<string | null>(null);

  const denomTotal = React.useMemo(() => {
    let sum = 0;
    for (const d of LKR_DENOMINATIONS) {
      const cnt = Number(denoms[String(d)] || 0);
      if (Number.isFinite(cnt) && cnt > 0) sum += d * cnt;
    }
    return sum;
  }, [denoms]);

  const applyDenomTotal = () => {
    if (denomTotal > 0) setAmount(denomTotal.toFixed(2));
  };

  const openModal = (kind: 'cash_deposit' | 'cash_withdrawal') => {
    setTxnType(kind);
    setBankAccountId('');
    setTxnDate(todayIso());
    setAmount('');
    setChannel(kind === 'cash_deposit' ? 'cash' : 'atm');
    setSlipNo('');
    setDepositedBy('');
    setCounterAccountId('');
    setNotes('');
    setShowDenoms(false);
    setDenoms({});
    setErr(null);
    setOpen(true);
  };

  const createMut = useMutation({
    mutationFn: () => {
      const parsedDenoms: Record<string, number> = {};
      for (const [k, v] of Object.entries(denoms)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) parsedDenoms[k] = Math.floor(n);
      }
      return api.post('/finance/banking/transactions', {
        bankAccountId,
        txnType,
        txnDate,
        amount: amount.trim(),
        paymentChannel: channel,
        depositSlipNo: slipNo.trim() || null,
        depositedBy: depositedBy.trim() || null,
        counterAccountId: counterAccountId || null,
        cashDenominations: Object.keys(parsedDenoms).length > 0 ? parsedDenoms : null,
        notes: notes.trim() || null,
      });
    },
    onSuccess: async () => {
      toast.success(txnType === 'cash_deposit' ? 'Cash deposit recorded' : 'Cash withdrawal recorded');
      setOpen(false);
      await invalidate();
    },
    onError: (e) => setErr(errorMessage(e)),
  });

  const [voidTarget, setVoidTarget] = React.useState<BankTransaction | null>(null);
  const voidMut = useMutation({
    mutationFn: (t: BankTransaction) => api.post(`/finance/banking/transactions/${t.id}/void`, { version: t.version }),
    onSuccess: async () => {
      toast.success('Transaction voided');
      setVoidTarget(null);
      await invalidate();
    },
    onError: toast.error,
  });

  const columns: Column<BankTransaction>[] = [
    {
      key: 'txnNo',
      header: 'Ref #',
      sortKey: 'txnNo',
      cell: (t) => (
        <div className="space-y-0.5 text-xs">
          <div className="font-mono font-semibold">{t.txnNo}</div>
          {t.depositSlipNo ? <div className="text-[11px] text-muted-foreground">Slip: {t.depositSlipNo}</div> : null}
        </div>
      ),
    },
    { key: 'txnDate', header: 'Date', sortKey: 'txnDate', cell: (t) => formatDate(t.txnDate) },
    {
      key: 'type',
      header: 'Type',
      cell: (t) => (
        <Badge tone={t.txnType === 'cash_deposit' ? 'success' : 'warning'}>
          {t.txnType === 'cash_deposit' ? 'Cash Deposit' : 'Cash Withdrawal'}
        </Badge>
      ),
    },
    {
      key: 'bank',
      header: 'Company Bank Account',
      cell: (t) => (
        <div className="text-xs">
          <div className="font-medium">{t.bankAccountName}</div>
          <div className="text-[11px] text-muted-foreground">
            {t.bankName} · ****{t.accountNumberLast4}
          </div>
        </div>
      ),
    },
    {
      key: 'channel',
      header: 'Channel / By',
      cell: (t) => (
        <div className="text-xs">
          <div>{t.paymentChannel === 'cdm' ? 'CDM Machine' : humanize(t.paymentChannel ?? 'cash')}</div>
          {t.depositedBy ? <div className="text-[11px] text-muted-foreground">{t.depositedBy}</div> : null}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      sortKey: 'amount',
      className: 'text-right font-semibold tabular-nums',
      cell: (t) => (
        <span className={t.direction === 'inflow' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
          {t.direction === 'inflow' ? '+' : '-'}
          {formatMoney(t.amount, t.currency)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (t) => <Badge tone={txnTone(t.status)}>{humanize(t.status)}</Badge> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (t) =>
        t.status !== 'voided' ? (
          <Button variant="ghost" size="sm" onClick={() => setVoidTarget(t)} title="Void transaction">
            <XCircle className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Banknote className="h-4 w-4" aria-hidden="true" />
              Cash Deposits &amp; Withdrawals
            </CardTitle>
            <CardDescription>
              Record counter cash deposits, CDM deposits, and ATM/counter cash withdrawals with optional LKR denomination breakdown and automatic GL posting.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => openModal('cash_withdrawal')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Cash withdrawal
            </Button>
            <Button size="sm" onClick={() => openModal('cash_deposit')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New cash deposit
            </Button>
          </div>
        </CardHeader>
        <div className="flex flex-wrap gap-2 border-t border-border px-4 py-2.5">
          <SearchBox value={search} onChange={(v) => { setSearch(v); setQuery((p) => ({ ...p, page: 1 })); }} placeholder="Search ref #, slip #, notes..." />
          <Select aria-label="Filter type" className="w-44" value={modeFilter} onChange={(e) => setModeFilter(e.target.value as typeof modeFilter)}>
            <option value="cash_deposit,cash_withdrawal">All cash movements</option>
            <option value="cash_deposit">Deposits only</option>
            <option value="cash_withdrawal">Withdrawals only</option>
          </Select>
          <Select aria-label="Filter bank" className="w-56" value={bankFilter} onChange={(e) => setBankFilter(e.target.value)}>
            <option value="">All bank accounts</option>
            {(banksQ.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.accountNumberMasked})
              </option>
            ))}
          </Select>
        </div>
        <CardContent className="p-0">
          <DataTable
            columns={columns}
            rows={txnsQ.data?.items}
            meta={txnsQ.data?.meta}
            query={query}
            onQueryChange={(p) => setQuery((prev) => ({ ...prev, ...p }))}
            loading={txnsQ.isPending}
            error={txnsQ.error}
            onRetry={() => void txnsQ.refetch()}
            rowKey={(t) => t.id}
            caption="Cash Deposits & Withdrawals"
            emptyTitle="No cash deposits or withdrawals"
            emptyDescription="Record a cash deposit to track cash banked from POS registers, petty cash, or vault."
          />
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[90vh] max-w-xl overflow-y-auto"
          title={txnType === 'cash_deposit' ? 'New cash deposit' : 'New cash withdrawal'}
          description="Select the company bank account and enter deposit slip details."
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setErr(null);
              createMut.mutate();
            }}
          >
            <FormError message={err} />
            <Field label="Company bank account" htmlFor="cd-ba" required>
              <Select id="cd-ba" required value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
                <option value="">Select bank account...</option>
                {(banksQ.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.bankName} ({b.accountNumberMasked})
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date" htmlFor="cd-dt" required>
                <Input id="cd-dt" type="date" required value={txnDate} onChange={(e) => setTxnDate(e.target.value)} />
              </Field>
              <Field label="Channel" htmlFor="cd-ch">
                <Select id="cd-ch" value={channel} onChange={(e) => setChannel(e.target.value)}>
                  <option value="cash">Bank Branch Counter</option>
                  <option value="cdm">CDM (Cash Deposit Machine)</option>
                  <option value="atm">ATM</option>
                  <option value="other">Other / Cash Pickup</option>
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount" htmlFor="cd-amt" required>
                <Input id="cd-amt" required inputMode="decimal" className="font-mono" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="Deposit slip / receipt #" htmlFor="cd-slip">
                <Input id="cd-slip" value={slipNo} onChange={(e) => setSlipNo(e.target.value)} placeholder="e.g. SLIP-44901" />
              </Field>
            </div>

            {txnType === 'cash_deposit' ? (
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <button
                  type="button"
                  className="flex w-full items-center justify-between text-xs font-semibold text-foreground"
                  onClick={() => setShowDenoms((v) => !v)}
                >
                  <span className="flex items-center gap-1.5">
                    <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                    LKR Cash Denomination Slip (optional)
                  </span>
                  <span className="font-mono text-primary">{denomTotal > 0 ? formatMoney(denomTotal, 'LKR') : showDenoms ? 'Hide' : 'Expand'}</span>
                </button>
                {showDenoms ? (
                  <div className="mt-3 space-y-2">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {LKR_DENOMINATIONS.map((d) => (
                        <label key={d} className="flex items-center gap-1.5 text-xs">
                          <span className="w-12 text-right font-mono text-muted-foreground">Rs.{d}</span>
                          <span className="text-muted-foreground">×</span>
                          <Input
                            type="number"
                            min={0}
                            className="h-7 font-mono text-xs"
                            value={denoms[String(d)] ?? ''}
                            onChange={(e) => setDenoms((p) => ({ ...p, [String(d)]: e.target.value }))}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="flex items-center justify-between border-t border-border pt-2 text-xs">
                      <span className="font-semibold">Total: {formatMoney(denomTotal, 'LKR')}</span>
                      <Button type="button" size="sm" variant="secondary" disabled={denomTotal <= 0} onClick={applyDenomTotal}>
                        Use as amount
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={txnType === 'cash_deposit' ? 'Deposited by' : 'Withdrawn by'} htmlFor="cd-by">
                <Input id="cd-by" value={depositedBy} onChange={(e) => setDepositedBy(e.target.value)} placeholder="Staff name" />
              </Field>
              <Field label="Contra GL account (optional)" htmlFor="cd-gl">
                <Select id="cd-gl" value={counterAccountId} onChange={(e) => setCounterAccountId(e.target.value)}>
                  <option value="">None (skip GL journal)</option>
                  {(postableGlQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Notes" htmlFor="cd-notes">
              <Textarea id="cd-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createMut.isPending}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!voidTarget}
        onOpenChange={(v) => !v && setVoidTarget(null)}
        title="Void cash transaction?"
        description={voidTarget ? `This will void ${voidTarget.txnNo} and reverse its GL journal if posted.` : ''}
        confirmLabel="Void"
        destructive
        loading={voidMut.isPending}
        onConfirm={() => { if (voidTarget) voidMut.mutate(voidTarget); }}
      />
    </div>
  );
}
