'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, CheckCircle2, Plus, XCircle } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { formatMoney, type BankAccount, type GlAccount } from '@/components/finance/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import { TXN_TYPE_LABELS, txnTone, type BankTransaction, type BankTxnType } from './types';

export function TransfersLedgerTab() {
  const toast = useToast();
  const qc = useQueryClient();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-txnDate' });
  const [search, setSearch] = React.useState('');
  const [bankFilter, setBankFilter] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  const banksQ = useQuery({
    queryKey: ['finance', 'bank-accounts', 'all-active'],
    queryFn: async () => (await listOf<BankAccount>('/finance/bank-accounts', { pageSize: 100, sort: 'name' })).items,
  });

  const postableGlQ = useQuery({
    queryKey: ['finance', 'accounts', 'postable'],
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 200, isPostable: 'true', sort: 'code' })).items,
  });

  const txnsQ = useQuery({
    queryKey: ['banking', 'transactions', 'all', query, search, bankFilter, typeFilter, statusFilter],
    queryFn: () =>
      listOf<BankTransaction>('/finance/banking/transactions', {
        bankAccountId: bankFilter || undefined,
        txnType: typeFilter || undefined,
        status: statusFilter || undefined,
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

  // --- Record Transfer / Charge / Interest Dialog
  const [open, setOpen] = React.useState(false);
  const [txnType, setTxnType] = React.useState<BankTxnType>('internal_transfer');
  const [bankAccountId, setBankAccountId] = React.useState('');
  const [toBankAccountId, setToBankAccountId] = React.useState('');
  const [txnDate, setTxnDate] = React.useState(todayIso());
  const [amount, setAmount] = React.useState('');
  const [feeAmount, setFeeAmount] = React.useState('0.00');
  const [channel, setChannel] = React.useState('slips');
  const [reference, setReference] = React.useState('');
  const [counterparty, setCounterparty] = React.useState('');
  const [counterpartyBank, setCounterpartyBank] = React.useState('');
  const [counterAccountId, setCounterAccountId] = React.useState('');
  const [feeAccountId, setFeeAccountId] = React.useState('');
  const [postToGl, setPostToGl] = React.useState(false);
  const [notes, setNotes] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);

  const openModal = (kind: BankTxnType) => {
    setTxnType(kind);
    setBankAccountId('');
    setToBankAccountId('');
    setTxnDate(todayIso());
    setAmount('');
    setFeeAmount('0.00');
    setChannel(kind === 'bank_charge' || kind === 'interest_income' ? 'other' : 'slips');
    setReference('');
    setCounterparty('');
    setCounterpartyBank('');
    setCounterAccountId('');
    setFeeAccountId('');
    setPostToGl(false);
    setNotes('');
    setErr(null);
    setOpen(true);
  };

  const createMut = useMutation({
    mutationFn: () =>
      api.post('/finance/banking/transactions', {
        bankAccountId,
        txnType,
        txnDate,
        amount: amount.trim(),
        feeAmount: feeAmount.trim() || '0',
        paymentChannel: channel,
        reference: reference.trim() || null,
        counterpartyName: counterparty.trim() || null,
        counterpartyBank: counterpartyBank.trim() || null,
        transferToBankAccountId: txnType === 'internal_transfer' ? toBankAccountId || null : null,
        counterAccountId: txnType === 'internal_transfer' ? null : counterAccountId || null,
        feeAccountId: feeAccountId || null,
        postToGl: txnType === 'internal_transfer' ? postToGl : !!counterAccountId,
        notes: notes.trim() || null,
      }),
    onSuccess: async () => {
      toast.success('Bank transaction recorded');
      setOpen(false);
      await invalidate();
    },
    onError: (e) => setErr(errorMessage(e)),
  });

  const clearMut = useMutation({
    mutationFn: (t: BankTransaction) => api.post(`/finance/banking/transactions/${t.id}/clear`, { version: t.version }),
    onSuccess: async () => {
      toast.success('Transaction cleared');
      await invalidate();
    },
    onError: toast.error,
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
          {t.reference ? <div className="text-[11px] text-muted-foreground">{t.reference}</div> : null}
        </div>
      ),
    },
    { key: 'txnDate', header: 'Date', sortKey: 'txnDate', cell: (t) => formatDate(t.txnDate) },
    {
      key: 'type',
      header: 'Type',
      cell: (t) => (
        <div className="space-y-0.5">
          <Badge tone={t.direction === 'inflow' ? 'success' : 'neutral'}>{TXN_TYPE_LABELS[t.txnType] ?? t.txnType}</Badge>
          {t.paymentChannel ? <div className="text-[10px] uppercase text-muted-foreground">{t.paymentChannel.replace('_', ' ')}</div> : null}
        </div>
      ),
    },
    {
      key: 'bank',
      header: 'Bank Account',
      cell: (t) => (
        <div className="text-xs">
          <div className="font-medium">{t.bankAccountName}</div>
          <div className="text-[11px] text-muted-foreground">{t.bankName}</div>
        </div>
      ),
    },
    {
      key: 'party',
      header: 'Counterparty / Details',
      cell: (t) => (
        <div className="max-w-52 text-xs">
          <div className="truncate font-medium">{t.counterpartyName ?? (t.chequeNo ? `Cheque #${t.chequeNo}` : '—')}</div>
          {t.notes ? <div className="truncate text-[11px] text-muted-foreground">{t.notes}</div> : null}
        </div>
      ),
    },
    {
      key: 'net',
      header: 'Net Amount',
      sortKey: 'netAmount',
      className: 'text-right font-semibold tabular-nums',
      cell: (t) => (
        <span className={t.direction === 'inflow' ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground'}>
          {t.direction === 'inflow' ? '+' : '-'}
          {formatMoney(t.netAmount, t.currency)}
        </span>
      ),
    },
    {
      key: 'gl',
      header: 'GL',
      cell: (t) => (t.journalEntryId ? <Badge tone="info">Posted</Badge> : <span className="text-xs text-muted-foreground">—</span>),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (t) => <Badge tone={txnTone(t.status)}>{humanize(t.status)}</Badge> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (t) => (
        <div className="flex justify-end gap-1">
          {t.status === 'pending' && !t.chequeId ? (
            <Button variant="ghost" size="sm" onClick={() => clearMut.mutate(t)} title="Mark cleared">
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
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              Transfers &amp; Full Bank Ledger
            </CardTitle>
            <CardDescription>
              SLIPS / CEFTS / RTGS / SWIFT bank transfers, internal transfers between company accounts, bank charges, interest income, and every bank transaction.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => openModal('bank_charge')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Bank charge / interest
            </Button>
            <Button size="sm" variant="secondary" onClick={() => openModal('bank_transfer_in')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              SLIPS / CEFTS transfer
            </Button>
            <Button size="sm" onClick={() => openModal('internal_transfer')}>
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              Internal transfer
            </Button>
          </div>
        </CardHeader>
        <div className="flex flex-wrap gap-2 border-t border-border px-4 py-2.5">
          <SearchBox value={search} onChange={(v) => { setSearch(v); setQuery((p) => ({ ...p, page: 1 })); }} placeholder="Search ref #, counterparty, notes..." />
          <Select aria-label="Filter bank" className="w-56" value={bankFilter} onChange={(e) => setBankFilter(e.target.value)}>
            <option value="">All bank accounts</option>
            {(banksQ.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.accountNumberMasked})
              </option>
            ))}
          </Select>
          <Select aria-label="Filter type" className="w-52" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">All transaction types</option>
            {Object.entries(TXN_TYPE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter status" className="w-36" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            <option value="posted">Posted</option>
            <option value="cleared">Cleared</option>
            <option value="pending">Pending</option>
            <option value="bounced">Bounced</option>
            <option value="voided">Voided</option>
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
            caption="Bank Transactions Ledger"
            emptyTitle="No bank transactions"
            emptyDescription="All cash deposits, cheque deposits, cheque payments, card settlements, and transfers appear here."
          />
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[90vh] max-w-xl overflow-y-auto"
          title="Record bank transfer / entry"
          description="Record inter-bank transfers (SLIPS, CEFTS, RTGS, SWIFT), internal transfers, bank charges, or interest."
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
            <Field label="Transaction type" htmlFor="tl-type" required>
              <Select id="tl-type" value={txnType} onChange={(e) => setTxnType(e.target.value as BankTxnType)}>
                <option value="internal_transfer">Internal Transfer (Between Company Accounts)</option>
                <option value="bank_transfer_in">Bank Transfer In (SLIPS / CEFTS / Wire)</option>
                <option value="bank_transfer_out">Bank Transfer Out (SLIPS / CEFTS / Wire)</option>
                <option value="bank_charge">Bank Charge / Fee</option>
                <option value="interest_income">Interest Income</option>
              </Select>
            </Field>
            <Field label={txnType === 'internal_transfer' ? 'From company bank account' : 'Company bank account'} htmlFor="tl-ba" required>
              <Select id="tl-ba" required value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)}>
                <option value="">Select bank account...</option>
                {(banksQ.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.bankName} ({b.accountNumberMasked})
                  </option>
                ))}
              </Select>
            </Field>
            {txnType === 'internal_transfer' ? (
              <Field label="To company bank account" htmlFor="tl-toba" required>
                <Select id="tl-toba" required value={toBankAccountId} onChange={(e) => setToBankAccountId(e.target.value)}>
                  <option value="">Select destination bank account...</option>
                  {(banksQ.data ?? [])
                    .filter((b) => b.id !== bankAccountId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} — {b.bankName} ({b.accountNumberMasked})
                      </option>
                    ))}
                </Select>
              </Field>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Date" htmlFor="tl-dt" required>
                <Input id="tl-dt" type="date" required value={txnDate} onChange={(e) => setTxnDate(e.target.value)} />
              </Field>
              <Field label="Channel" htmlFor="tl-ch">
                <Select id="tl-ch" value={channel} onChange={(e) => setChannel(e.target.value)}>
                  <option value="slips">SLIPS (Sri Lanka)</option>
                  <option value="cefts">CEFTS (Instant)</option>
                  <option value="rtgs">RTGS (High Value)</option>
                  <option value="swift">SWIFT / Wire</option>
                  <option value="other">Other</option>
                </Select>
              </Field>
              <Field label="Reference #" htmlFor="tl-ref">
                <Input id="tl-ref" className="font-mono" value={reference} onChange={(e) => setReference(e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount" htmlFor="tl-amt" required>
                <Input id="tl-amt" required inputMode="decimal" className="font-mono" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="Bank fee (optional)" htmlFor="tl-fee">
                <Input id="tl-fee" inputMode="decimal" className="font-mono" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} />
              </Field>
            </div>
            {txnType !== 'internal_transfer' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Counterparty name" htmlFor="tl-pty">
                  <Input id="tl-pty" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
                </Field>
                <Field label="Counterparty bank" htmlFor="tl-pbank">
                  <Input id="tl-pbank" value={counterpartyBank} onChange={(e) => setCounterpartyBank(e.target.value)} />
                </Field>
              </div>
            ) : null}
            {txnType === 'internal_transfer' ? (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={postToGl} onChange={(e) => setPostToGl(e.target.checked)} />
                Post GL transfer journal entry (requires an open fiscal period)
              </label>
            ) : (
              <Field label="Contra GL account (optional — posts journal)" htmlFor="tl-gl">
                <Select id="tl-gl" value={counterAccountId} onChange={(e) => setCounterAccountId(e.target.value)}>
                  <option value="">None (skip GL journal)</option>
                  {(postableGlQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {Number(feeAmount) > 0 && (postToGl || counterAccountId) ? (
              <Field label="Fee expense GL account" htmlFor="tl-fgl" required={txnType !== 'internal_transfer'}>
                <Select id="tl-fgl" value={feeAccountId} onChange={(e) => setFeeAccountId(e.target.value)}>
                  <option value="">Select fee expense GL...</option>
                  {(postableGlQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label="Notes" htmlFor="tl-notes">
              <Textarea id="tl-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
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
        title="Void bank transaction?"
        description={voidTarget ? `This will void ${voidTarget.txnNo} (and any paired internal transfer leg) and reverse its GL journal if posted.` : ''}
        confirmLabel="Void"
        destructive
        loading={voidMut.isPending}
        onConfirm={() => { if (voidTarget) voidMut.mutate(voidTarget); }}
      />
    </div>
  );
}
