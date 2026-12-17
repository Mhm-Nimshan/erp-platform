'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CreditCard, Plus, XCircle } from 'lucide-react';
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
import { txnTone, type BankTransaction } from './types';

export function CardPaymentsTab() {
  const toast = useToast();
  const qc = useQueryClient();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 20, sort: '-txnDate' });
  const [search, setSearch] = React.useState('');
  const [kindFilter, setKindFilter] = React.useState<'card_receipt,card_payment' | 'card_receipt' | 'card_payment'>('card_receipt,card_payment');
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
    queryKey: ['banking', 'transactions', 'cards', query, search, kindFilter, bankFilter],
    queryFn: () =>
      listOf<BankTransaction>('/finance/banking/transactions', {
        txnTypes: kindFilter,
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

  // --- Record Card Receipt / Payment Dialog
  const [open, setOpen] = React.useState(false);
  const [txnType, setTxnType] = React.useState<'card_receipt' | 'card_payment'>('card_receipt');
  const [bankAccountId, setBankAccountId] = React.useState('');
  const [txnDate, setTxnDate] = React.useState(todayIso());
  const [amount, setAmount] = React.useState('');
  const [feeAmount, setFeeAmount] = React.useState('0.00');
  const [channel, setChannel] = React.useState<'card_pos' | 'card_online'>('card_pos');
  const [cardBrand, setCardBrand] = React.useState('visa');
  const [cardType, setCardType] = React.useState('credit');
  const [cardLast4, setCardLast4] = React.useState('');
  const [approvalCode, setApprovalCode] = React.useState('');
  const [terminalId, setTerminalId] = React.useState('');
  const [batchNo, setBatchNo] = React.useState('');
  const [counterparty, setCounterparty] = React.useState('');
  const [status, setStatus] = React.useState<'posted' | 'pending' | 'cleared'>('posted');
  const [counterAccountId, setCounterAccountId] = React.useState('');
  const [feeAccountId, setFeeAccountId] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);

  const openModal = (kind: 'card_receipt' | 'card_payment') => {
    setTxnType(kind);
    setBankAccountId('');
    setTxnDate(todayIso());
    setAmount('');
    setFeeAmount('0.00');
    setChannel('card_pos');
    setCardBrand('visa');
    setCardType('credit');
    setCardLast4('');
    setApprovalCode('');
    setTerminalId('');
    setBatchNo('');
    setCounterparty('');
    setStatus(kind === 'card_receipt' ? 'posted' : 'posted');
    setCounterAccountId('');
    setFeeAccountId('');
    setNotes('');
    setErr(null);
    setOpen(true);
  };

  const netPreview = React.useMemo(() => {
    const a = Number(amount || 0);
    const f = Number(feeAmount || 0);
    if (!Number.isFinite(a) || !Number.isFinite(f)) return 0;
    return txnType === 'card_receipt' ? a - f : a + f;
  }, [amount, feeAmount, txnType]);

  const createMut = useMutation({
    mutationFn: () =>
      api.post('/finance/banking/transactions', {
        bankAccountId,
        txnType,
        txnDate,
        amount: amount.trim(),
        feeAmount: feeAmount.trim() || '0',
        paymentChannel: channel,
        cardBrand,
        cardType,
        cardLast4: cardLast4.trim() || null,
        approvalCode: approvalCode.trim() || null,
        terminalId: terminalId.trim() || null,
        batchNo: batchNo.trim() || null,
        counterpartyName: counterparty.trim() || null,
        status,
        counterAccountId: counterAccountId || null,
        feeAccountId: feeAccountId || null,
        notes: notes.trim() || null,
      }),
    onSuccess: async () => {
      toast.success(txnType === 'card_receipt' ? 'Card receipt recorded' : 'Card payment recorded');
      setOpen(false);
      await invalidate();
    },
    onError: (e) => setErr(errorMessage(e)),
  });

  const clearMut = useMutation({
    mutationFn: (t: BankTransaction) => api.post(`/finance/banking/transactions/${t.id}/clear`, { version: t.version }),
    onSuccess: async () => {
      toast.success('Card settlement marked as cleared');
      await invalidate();
    },
    onError: toast.error,
  });

  const [voidTarget, setVoidTarget] = React.useState<BankTransaction | null>(null);
  const voidMut = useMutation({
    mutationFn: (t: BankTransaction) => api.post(`/finance/banking/transactions/${t.id}/void`, { version: t.version }),
    onSuccess: async () => {
      toast.success('Card transaction voided');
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
          {t.approvalCode ? <div className="font-mono text-[11px] text-muted-foreground">Auth: {t.approvalCode}</div> : null}
        </div>
      ),
    },
    { key: 'txnDate', header: 'Date', sortKey: 'txnDate', cell: (t) => formatDate(t.txnDate) },
    {
      key: 'type',
      header: 'Type',
      cell: (t) => (
        <Badge tone={t.txnType === 'card_receipt' ? 'success' : 'warning'}>
          {t.txnType === 'card_receipt' ? 'Card Receipt' : 'Card Payment'}
        </Badge>
      ),
    },
    {
      key: 'card',
      header: 'Card / Terminal',
      cell: (t) => (
        <div className="text-xs">
          <div className="font-medium uppercase">
            {t.cardBrand?.replace('_', ' ') ?? 'Card'} {t.cardType ?? ''}
            {t.cardLast4 ? ` · •••• ${t.cardLast4}` : ''}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {t.terminalId ? `TID ${t.terminalId}` : t.paymentChannel === 'card_online' ? 'Online Gateway' : 'POS'}
            {t.batchNo ? ` · Batch ${t.batchNo}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'bank',
      header: 'Bank Account',
      cell: (t) => (
        <div className="text-xs">
          <div className="font-medium">{t.bankAccountName}</div>
          {t.counterpartyName ? <div className="text-[11px] text-muted-foreground">{t.counterpartyName}</div> : null}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Gross / MDR Fee',
      className: 'text-right tabular-nums text-xs',
      cell: (t) => (
        <div>
          <div>{formatMoney(t.amount, t.currency)}</div>
          {Number(t.feeAmount) > 0 ? <div className="text-[11px] text-muted-foreground">Fee: {formatMoney(t.feeAmount)}</div> : null}
        </div>
      ),
    },
    {
      key: 'net',
      header: 'Net',
      sortKey: 'netAmount',
      className: 'text-right font-semibold tabular-nums',
      cell: (t) => (
        <span className={t.direction === 'inflow' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
          {t.direction === 'inflow' ? '+' : '-'}
          {formatMoney(t.netAmount, t.currency)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (t) => <Badge tone={txnTone(t.status)}>{humanize(t.status)}</Badge> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (t) => (
        <div className="flex justify-end gap-1">
          {t.status === 'pending' ? (
            <Button variant="ghost" size="sm" onClick={() => clearMut.mutate(t)} title="Mark settled/cleared">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            </Button>
          ) : null}
          {t.status !== 'voided' ? (
            <Button variant="ghost" size="sm" onClick={() => setVoidTarget(t)} title="Void">
              <XCircle className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              Card Payments &amp; POS Settlements
            </CardTitle>
            <CardDescription>
              Track Visa, Mastercard, Amex, LankaPay/JCB &amp; UnionPay card receipts (with MDR commission) and company debit/credit card payments.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => openModal('card_payment')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Record card payment
            </Button>
            <Button size="sm" onClick={() => openModal('card_receipt')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Record card receipt
            </Button>
          </div>
        </CardHeader>
        <div className="flex flex-wrap gap-2 border-t border-border px-4 py-2.5">
          <SearchBox value={search} onChange={(v) => { setSearch(v); setQuery((p) => ({ ...p, page: 1 })); }} placeholder="Search ref #, auth code, batch, party..." />
          <Select aria-label="Filter kind" className="w-48" value={kindFilter} onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}>
            <option value="card_receipt,card_payment">All card transactions</option>
            <option value="card_receipt">Card receipts / settlements</option>
            <option value="card_payment">Card payments (out)</option>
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
            caption="Card Payments & Receipts"
            emptyTitle="No card transactions"
            emptyDescription="Record a POS card batch settlement, online payment gateway receipt, or company card payment."
          />
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[90vh] max-w-xl overflow-y-auto"
          title={txnType === 'card_receipt' ? 'Record card receipt / POS settlement' : 'Record company card payment'}
          description="MDR/bank charges are automatically deducted from receipts or added to payments."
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
            <Field label="Company bank account" htmlFor="cp-ba" required>
              <Select id="cp-ba" required value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
                <option value="">Select bank account...</option>
                {(banksQ.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.bankName} ({b.accountNumberMasked})
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Date" htmlFor="cp-dt" required>
                <Input id="cp-dt" type="date" required value={txnDate} onChange={(e) => setTxnDate(e.target.value)} />
              </Field>
              <Field label="Channel" htmlFor="cp-ch">
                <Select id="cp-ch" value={channel} onChange={(e) => setChannel(e.target.value as 'card_pos' | 'card_online')}>
                  <option value="card_pos">POS Machine / Terminal</option>
                  <option value="card_online">Online / Gateway (IPG)</option>
                </Select>
              </Field>
              <Field label="Settlement status" htmlFor="cp-st">
                <Select id="cp-st" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                  <option value="posted">Posted</option>
                  <option value="pending">Pending settlement</option>
                  <option value="cleared">Cleared / Settled</option>
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Gross amount" htmlFor="cp-amt" required>
                <Input id="cp-amt" required inputMode="decimal" className="font-mono" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="MDR / Bank fee" htmlFor="cp-fee">
                <Input id="cp-fee" inputMode="decimal" className="font-mono" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} />
              </Field>
              <Field label="Net amount" htmlFor="cp-net">
                <Input id="cp-net" disabled className="font-mono font-semibold" value={formatMoney(netPreview)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Card brand" htmlFor="cp-br">
                <Select id="cp-br" value={cardBrand} onChange={(e) => setCardBrand(e.target.value)}>
                  <option value="visa">Visa</option>
                  <option value="mastercard">Mastercard</option>
                  <option value="amex">American Express</option>
                  <option value="lankapay_jcb">LankaPay / JCB</option>
                  <option value="unionpay">UnionPay</option>
                  <option value="other">Other</option>
                </Select>
              </Field>
              <Field label="Card type" htmlFor="cp-ct">
                <Select id="cp-ct" value={cardType} onChange={(e) => setCardType(e.target.value)}>
                  <option value="credit">Credit</option>
                  <option value="debit">Debit</option>
                </Select>
              </Field>
              <Field label="Card last 4 digits" htmlFor="cp-l4">
                <Input id="cp-l4" maxLength={4} className="font-mono" placeholder="4242" value={cardLast4} onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, ''))} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Approval / Auth code" htmlFor="cp-auth">
                <Input id="cp-auth" className="font-mono" value={approvalCode} onChange={(e) => setApprovalCode(e.target.value)} />
              </Field>
              <Field label="Terminal ID (TID)" htmlFor="cp-tid">
                <Input id="cp-tid" className="font-mono" value={terminalId} onChange={(e) => setTerminalId(e.target.value)} />
              </Field>
              <Field label="Batch #" htmlFor="cp-bat">
                <Input id="cp-bat" className="font-mono" value={batchNo} onChange={(e) => setBatchNo(e.target.value)} />
              </Field>
            </div>
            <Field label={txnType === 'card_receipt' ? 'Customer / Acquirer / Branch' : 'Merchant / Vendor'} htmlFor="cp-pty">
              <Input id="cp-pty" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Contra GL account (optional)" htmlFor="cp-gl">
                <Select id="cp-gl" value={counterAccountId} onChange={(e) => setCounterAccountId(e.target.value)}>
                  <option value="">None (skip GL journal)</option>
                  {(postableGlQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Fee expense GL (if fee > 0 & GL set)" htmlFor="cp-fgl">
                <Select id="cp-fgl" value={feeAccountId} onChange={(e) => setFeeAccountId(e.target.value)}>
                  <option value="">None</option>
                  {(postableGlQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Notes" htmlFor="cp-notes">
              <Textarea id="cp-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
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
        title="Void card transaction?"
        description={voidTarget ? `This will void ${voidTarget.txnNo} and reverse its GL journal if posted.` : ''}
        confirmLabel="Void"
        destructive
        loading={voidMut.isPending}
        onConfirm={() => { if (voidTarget) voidMut.mutate(voidTarget); }}
      />
    </div>
  );
}
