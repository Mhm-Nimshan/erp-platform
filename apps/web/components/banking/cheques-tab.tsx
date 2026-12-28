'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  BookOpen,
  CheckCircle2,
  Landmark,
  Plus,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { formatMoney, type BankAccount, type GlAccount } from '@/components/finance/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import {
  chequeTone,
  CROSSING_LABELS,
  type ChequeBook,
  type ChequeRecord,
  type SriLankaBankDirectory,
} from './types';

export function ChequesTab({ direction }: { direction: 'incoming' | 'outgoing' }) {
  const isIncoming = direction === 'incoming';
  const toast = useToast();
  const qc = useQueryClient();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 20, sort: '-chequeDate' });
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [bankFilter, setBankFilter] = React.useState('');
  const [pdcOnly, setPdcOnly] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);

  const dirQ = useQuery({
    queryKey: ['banking', 'lk-directory'],
    staleTime: Infinity,
    queryFn: async () => (await api.get<SriLankaBankDirectory>('/finance/bank-directory/sri-lanka')).data,
  });

  const banksQ = useQuery({
    queryKey: ['finance', 'bank-accounts', 'all-active'],
    queryFn: async () => (await listOf<BankAccount>('/finance/bank-accounts', { pageSize: 100, sort: 'name' })).items,
  });

  const postableGlQ = useQuery({
    queryKey: ['finance', 'accounts', 'postable'],
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 200, isPostable: 'true', sort: 'code' })).items,
  });

  const chequesQ = useQuery({
    queryKey: ['banking', 'cheques', direction, query, search, statusFilter, bankFilter, pdcOnly],
    queryFn: () =>
      listOf<ChequeRecord>('/finance/banking/cheques', {
        direction,
        page: query.page,
        pageSize: query.pageSize,
        sort: query.sort,
        q: search || undefined,
        status: statusFilter || undefined,
        bankAccountId: bankFilter || undefined,
        isPostDated: pdcOnly ? 'true' : undefined,
      }),
  });

  const booksQ = useQuery({
    queryKey: ['banking', 'cheque-books'],
    enabled: !isIncoming,
    queryFn: async () => (await listOf<ChequeBook>('/finance/banking/cheque-books', { pageSize: 100 })).items,
  });

  const invalidate = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['banking', 'cheques'] }),
      qc.invalidateQueries({ queryKey: ['banking', 'cheque-books'] }),
      qc.invalidateQueries({ queryKey: ['banking', 'transactions'] }),
      qc.invalidateQueries({ queryKey: ['banking', 'summary'] }),
      qc.invalidateQueries({ queryKey: ['finance', 'bank-accounts'] }),
    ]);

  const syncMut = useMutation({
    mutationFn: () => api.post<{ imported: number }>('/finance/banking/cheques/sync'),
    onSuccess: async (res) => {
      toast.success(res.data.imported > 0 ? `Synced ${res.data.imported} cheque(s) from payments` : 'All payment cheques are already synced');
      await invalidate();
    },
    onError: toast.error,
  });

  // --- Create Cheque Dialog
  const [createOpen, setCreateOpen] = React.useState(false);
  const [cBookId, setCBookId] = React.useState('');
  const [cBankAccountId, setCBankAccountId] = React.useState('');
  const [cChequeNo, setCChequeNo] = React.useState('');
  const [cChequeDate, setCChequeDate] = React.useState(todayIso());
  const [cIssueDate, setCIssueDate] = React.useState(todayIso());
  const [cAmount, setCAmount] = React.useState('');
  const [cPayee, setCPayee] = React.useState('');
  const [cCrossing, setCCrossing] = React.useState('account_payee');
  const [cDrawerBankCode, setCDrawerBankCode] = React.useState('');
  const [cDrawerBankName, setCDrawerBankName] = React.useState('');
  const [cDrawerBranch, setCDrawerBranch] = React.useState('');
  const [cDrawerBranchCode, setCDrawerBranchCode] = React.useState('');
  const [cStatus, setCStatus] = React.useState<'pending' | 'deposited'>('pending');
  const [cSlipNo, setCSlipNo] = React.useState('');
  const [cCounterAcct, setCCounterAcct] = React.useState('');
  const [cMemo, setCMemo] = React.useState('');
  const [cErr, setCErr] = React.useState<string | null>(null);

  const openCreate = () => {
    setCBookId('');
    setCBankAccountId('');
    setCChequeNo('');
    setCChequeDate(todayIso());
    setCIssueDate(todayIso());
    setCAmount('');
    setCPayee('');
    setCCrossing('account_payee');
    setCDrawerBankCode('');
    setCDrawerBankName('');
    setCDrawerBranch('');
    setCDrawerBranchCode('');
    setCStatus('pending');
    setCSlipNo('');
    setCCounterAcct('');
    setCMemo('');
    setCErr(null);
    setCreateOpen(true);
  };

  const createMut = useMutation({
    mutationFn: () =>
      api.post<ChequeRecord>('/finance/banking/cheques', {
        direction,
        chequeBookId: cBookId || null,
        bankAccountId: cBankAccountId || null,
        chequeNo: cChequeNo.trim() || null,
        chequeDate: cChequeDate,
        issueDate: cIssueDate,
        amount: cAmount.trim(),
        payeeName: cPayee.trim(),
        crossingType: cCrossing,
        drawerBankName: cDrawerBankName.trim() || null,
        drawerBankCode: cDrawerBankCode.trim() || null,
        drawerBranchName: cDrawerBranch.trim() || null,
        drawerBranchCode: cDrawerBranchCode.trim() || null,
        status: isIncoming ? cStatus : 'pending',
        depositSlipNo: isIncoming && cStatus === 'deposited' ? cSlipNo.trim() || null : null,
        counterAccountId: cCounterAcct || null,
        memo: cMemo.trim() || null,
      }),
    onSuccess: async () => {
      toast.success(isIncoming ? 'Incoming cheque recorded' : 'Payment cheque issued');
      setCreateOpen(false);
      await invalidate();
    },
    onError: (e) => setCErr(errorMessage(e)),
  });

  // --- Batch Deposit Dialog (Incoming)
  const [depOpen, setDepOpen] = React.useState(false);
  const [depBankId, setDepBankId] = React.useState('');
  const [depDate, setDepDate] = React.useState(todayIso());
  const [depSlip, setDepSlip] = React.useState('');
  const [depBy, setDepBy] = React.useState('');
  const [depErr, setDepErr] = React.useState<string | null>(null);

  const depositMut = useMutation({
    mutationFn: () =>
      api.post('/finance/banking/cheques/deposit', {
        chequeIds: selectedIds,
        bankAccountId: depBankId,
        depositDate: depDate,
        depositSlipNo: depSlip.trim() || null,
        depositedBy: depBy.trim() || null,
      }),
    onSuccess: async () => {
      toast.success(`Deposited ${selectedIds.length} cheque(s)`);
      setDepOpen(false);
      setSelectedIds([]);
      await invalidate();
    },
    onError: (e) => setDepErr(errorMessage(e)),
  });

  // --- Transition Dialog (Clear / Bounce / Stop / Cancel / Deposit single)
  const [transTarget, setTransTarget] = React.useState<{
    cheque: ChequeRecord;
    status: 'deposited' | 'cleared' | 'bounced' | 'cancelled' | 'stopped';
  } | null>(null);
  const [tDate, setTDate] = React.useState(todayIso());
  const [tBankId, setTBankId] = React.useState('');
  const [tSlip, setTSlip] = React.useState('');
  const [tReason, setTReason] = React.useState('');
  const [tCharges, setTCharges] = React.useState('0.00');
  const [tCounterAcct, setTCounterAcct] = React.useState('');
  const [tFeeAcct, setTFeeAcct] = React.useState('');
  const [tErr, setTErr] = React.useState<string | null>(null);

  const openTransition = (cheque: ChequeRecord, status: 'deposited' | 'cleared' | 'bounced' | 'cancelled' | 'stopped') => {
    setTransTarget({ cheque, status });
    setTDate(todayIso());
    setTBankId(cheque.bankAccountId ?? '');
    setTSlip(cheque.depositSlipNo ?? '');
    setTReason(status === 'bounced' ? 'Refer to drawer (insufficient funds)' : '');
    setTCharges('0.00');
    setTCounterAcct(cheque.counterAccountId ?? '');
    setTFeeAcct('');
    setTErr(null);
  };

  const transMut = useMutation({
    mutationFn: () =>
      api.post(`/finance/banking/cheques/${transTarget!.cheque.id}/transition`, {
        version: transTarget!.cheque.version,
        status: transTarget!.status,
        actionDate: tDate,
        bankAccountId: tBankId || null,
        depositSlipNo: tSlip.trim() || null,
        reason: tReason.trim() || null,
        returnCharges: transTarget!.status === 'bounced' ? tCharges.trim() || '0' : null,
        counterAccountId: tCounterAcct || null,
        feeAccountId: tFeeAcct || null,
      }),
    onSuccess: async () => {
      toast.success(`Cheque marked as ${humanize(transTarget!.status)}`);
      setTransTarget(null);
      await invalidate();
    },
    onError: (e) => setTErr(errorMessage(e)),
  });

  // --- Cheque Book Dialog (Outgoing)
  const [bookOpen, setBookOpen] = React.useState(false);
  const [bBankId, setBBankId] = React.useState('');
  const [bNo, setBNo] = React.useState('');
  const [bPrefix, setBPrefix] = React.useState('');
  const [bStart, setBStart] = React.useState('100001');
  const [bEnd, setBEnd] = React.useState('100050');
  const [bDate, setBDate] = React.useState(todayIso());
  const [bErr, setBErr] = React.useState<string | null>(null);

  const createBookMut = useMutation({
    mutationFn: () =>
      api.post('/finance/banking/cheque-books', {
        bankAccountId: bBankId,
        bookNo: bNo.trim() || null,
        seriesPrefix: bPrefix.trim() || null,
        startNumber: Number(bStart),
        endNumber: Number(bEnd),
        numberPadding: 6,
        issuedDate: bDate,
      }),
    onSuccess: async () => {
      toast.success('Cheque book registered');
      setBookOpen(false);
      await invalidate();
    },
    onError: (e) => setBErr(errorMessage(e)),
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const columns: Column<ChequeRecord>[] = [
    ...(isIncoming
      ? [
          {
            key: 'sel',
            header: '',
            className: 'w-8',
            cell: (c: ChequeRecord) =>
              c.status === 'pending' || c.status === 'bounced' ? (
                <Checkbox
                  aria-label={`Select cheque ${c.chequeNo}`}
                  checked={selectedIds.includes(c.id)}
                  onChange={() => toggleSelect(c.id)}
                />
              ) : null,
          } as Column<ChequeRecord>,
        ]
      : []),
    {
      key: 'chequeNo',
      header: 'Cheque #',
      sortKey: 'chequeNo',
      cell: (c) => (
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold">
            <span>#{c.chequeNo}</span>
            {c.isPostDated && (c.status === 'pending' || c.status === 'deposited') ? <Badge tone="warning">PDC</Badge> : null}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {c.chequeRef} · {CROSSING_LABELS[c.crossingType] ?? c.crossingType}
          </div>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Cheque Date',
      sortKey: 'chequeDate',
      cell: (c) => (
        <div className="text-xs">
          <div className="font-medium">{formatDate(c.chequeDate)}</div>
          <div className="text-[11px] text-muted-foreground">
            {isIncoming ? 'Recd' : 'Issued'} {formatDate(c.issueDate)}
          </div>
        </div>
      ),
    },
    {
      key: 'payee',
      header: isIncoming ? 'From (Drawer / Customer)' : 'Payee (Supplier / Party)',
      cell: (c) => (
        <div className="text-xs">
          <div className="font-medium text-foreground">{c.payeeName}</div>
          {c.sourceType && c.sourceType !== 'manual' ? (
            <div className="text-[11px] text-muted-foreground">{humanize(c.sourceType)}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'bank',
      header: isIncoming ? 'Drawer Bank / Deposit Account' : 'Company Bank Account',
      cell: (c) => (
        <div className="text-xs">
          {isIncoming ? (
            <>
              <div>
                {c.drawerBankName ?? '—'}
                {c.drawerBankCode ? ` [${c.drawerBankCode}]` : ''}
                {c.drawerBranchName ? ` · ${c.drawerBranchName}` : ''}
              </div>
              {c.bankAccountName ? (
                <div className="text-[11px] text-muted-foreground">
                  → {c.bankAccountName}
                  {c.depositSlipNo ? ` (Slip ${c.depositSlipNo})` : ''}
                </div>
              ) : null}
              {c.endorsedToName ? (
                <div className="text-[11px] font-medium text-primary">
                  Endorsed → {c.endorsedToName}
                  {c.endorsedDate ? ` (${formatDate(c.endorsedDate)})` : ''}
                </div>
              ) : null}
            </>
          ) : (
            <div>
              <div className="font-medium">{c.bankAccountName ?? c.drawerBankName ?? '—'}</div>
              {c.chequeBookNo ? <div className="text-[11px] text-muted-foreground">Book {c.chequeBookNo}</div> : null}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      sortKey: 'amount',
      className: 'text-right font-semibold tabular-nums',
      cell: (c) => formatMoney(c.amount, c.currency),
    },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      cell: (c) => (
        <div className="space-y-0.5">
          <Badge tone={chequeTone(c.status)}>{humanize(c.status)}</Badge>
          {c.bounceReason && c.status === 'bounced' ? (
            <div className="max-w-36 truncate text-[10px] text-destructive" title={c.bounceReason}>
              {c.bounceReason}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (c) => (
        <div className="flex justify-end gap-1">
          {isIncoming && (c.status === 'pending' || c.status === 'bounced') ? (
            <Button size="sm" variant="secondary" onClick={() => openTransition(c, 'deposited')}>
              <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
              Deposit
            </Button>
          ) : null}
          {c.status === 'deposited' || c.status === 'pending' || c.status === 'endorsed' ? (
            <Button size="sm" variant="ghost" onClick={() => openTransition(c, 'cleared')} title="Mark cleared">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            </Button>
          ) : null}
          {c.status === 'deposited' || c.status === 'cleared' || c.status === 'endorsed' || (!isIncoming && c.status === 'pending') ? (
            <Button size="sm" variant="ghost" onClick={() => openTransition(c, 'bounced')} title="Mark bounced / returned">
              <RotateCcw className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            </Button>
          ) : null}
          {!isIncoming && c.status === 'pending' ? (
            <Button size="sm" variant="ghost" onClick={() => openTransition(c, 'stopped')} title="Stop payment">
              <Ban className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
            </Button>
          ) : null}
          {c.status === 'pending' || c.status === 'deposited' || c.status === 'bounced' ? (
            <Button size="sm" variant="ghost" onClick={() => openTransition(c, 'cancelled')} title="Cancel">
              <XCircle className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const activeBooks = (booksQ.data ?? []).filter((b) => b.status === 'active');

  return (
    <div className="space-y-6">
      {/* Cheque Books (Outgoing only) */}
      {!isIncoming ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                Company Cheque Books
              </CardTitle>
              <CardDescription>Register cheque books for your current accounts to auto-number outgoing cheque payments.</CardDescription>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setBErr(null);
                setBookOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Register cheque book
            </Button>
          </CardHeader>
          <CardContent>
            {(booksQ.data?.length ?? 0) === 0 ? (
              <p className="text-sm text-muted-foreground">No cheque books registered yet. You can still issue cheques by entering cheque numbers manually.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(booksQ.data ?? []).map((b) => (
                  <div key={b.id} className="rounded-lg border border-border p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold">{b.bookNo}</span>
                      <StatusBadge status={b.status} />
                    </div>
                    <div className="mt-1 font-medium text-foreground">{b.bankAccountName}</div>
                    <div className="text-muted-foreground">
                      {b.bankName} · ****{b.accountNumberLast4}
                    </div>
                    <div className="mt-2 flex items-center justify-between font-mono text-[11px]">
                      <span>
                        {b.startFormatted} – {b.endFormatted}
                      </span>
                      <span className="font-semibold">
                        {b.remainingCount}/{b.leafCount} left
                      </span>
                    </div>
                    {b.nextFormatted ? <div className="mt-1 text-[11px] text-primary">Next leaf: #{b.nextFormatted}</div> : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Cheques Register */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>{isIncoming ? 'Cheque Deposits & Received Cheques' : 'Cheque Payments & Issued Cheques'}</CardTitle>
            <CardDescription>
              {isIncoming
                ? 'Track received customer cheques & PDCs, deposit single or batch cheques into a company bank account, and record clearing or returns.'
                : 'Issue outgoing cheques from company bank accounts or cheque books, track clearing, stop payments, and manage returned cheques.'}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isIncoming && selectedIds.length > 0 ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setDepErr(null);
                  setDepOpen(true);
                }}
              >
                <Landmark className="h-4 w-4" aria-hidden="true" />
                Deposit {selectedIds.length} selected
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" loading={syncMut.isPending} onClick={() => syncMut.mutate()}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Sync from payments
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {isIncoming ? 'Receive cheque' : 'Issue cheque payment'}
            </Button>
          </div>
        </CardHeader>
        <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5">
          <SearchBox value={search} onChange={(v) => { setSearch(v); setQuery((p) => ({ ...p, page: 1 })); }} placeholder="Search cheque #, ref, party, bank, slip..." />
          <Select aria-label="Filter status" className="w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="deposited">Deposited</option>
            {isIncoming ? <option value="endorsed">Endorsed (Party)</option> : null}
            <option value="cleared">Cleared</option>
            <option value="bounced">Bounced / Returned</option>
            {!isIncoming ? <option value="stopped">Stopped</option> : null}
            <option value="cancelled">Cancelled</option>
          </Select>
          <Select aria-label="Filter bank account" className="w-56" value={bankFilter} onChange={(e) => setBankFilter(e.target.value)}>
            <option value="">All company bank accounts</option>
            {(banksQ.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.accountNumberMasked})
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Checkbox checked={pdcOnly} onChange={(e) => setPdcOnly(e.target.checked)} />
            PDC only
          </label>
        </div>
        <CardContent className="p-0">
          <DataTable
            columns={columns}
            rows={chequesQ.data?.items}
            meta={chequesQ.data?.meta}
            query={query}
            onQueryChange={(p) => setQuery((prev) => ({ ...prev, ...p }))}
            loading={chequesQ.isPending}
            error={chequesQ.error}
            onRetry={() => void chequesQ.refetch()}
            rowKey={(c) => c.id}
            caption={isIncoming ? 'Incoming Cheques' : 'Outgoing Cheques'}
            exportFilename={isIncoming ? 'incoming-cheques' : 'outgoing-cheques'}
            emptyTitle={isIncoming ? 'No received cheques' : 'No issued cheques'}
            emptyDescription={
              isIncoming
                ? 'Record a received cheque or click "Sync from payments" to import cheques from Sales & Finance.'
                : 'Issue a cheque payment or click "Sync from payments" to import supplier cheques.'
            }
          />
        </CardContent>
      </Card>

      {/* Create Cheque Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          className="max-h-[90vh] max-w-xl overflow-y-auto"
          title={isIncoming ? 'Receive cheque' : 'Issue cheque payment'}
          description="Cheques dated after the issue/receipt date are automatically flagged as Post-Dated (PDC)."
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setCErr(null);
              createMut.mutate();
            }}
          >
            <FormError message={cErr} />

            {!isIncoming && activeBooks.length > 0 ? (
              <Field label="Cheque book (optional — auto-assigns next leaf)" htmlFor="chq-book">
                <Select
                  id="chq-book"
                  value={cBookId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setCBookId(id);
                    const found = activeBooks.find((b) => b.id === id);
                    if (found) {
                      setCBankAccountId(found.bankAccountId);
                      setCChequeNo('');
                    }
                  }}
                >
                  <option value="">Enter cheque # manually</option>
                  {activeBooks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bookNo} — {b.bankAccountName} (Next #{b.nextFormatted}, {b.remainingCount} left)
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}

            <Field
              label={isIncoming ? 'Deposit bank account (required if depositing now)' : 'Company bank account'}
              htmlFor="chq-ba"
              required={!isIncoming || cStatus === 'deposited'}
            >
              <Select
                id="chq-ba"
                required={!isIncoming || cStatus === 'deposited'}
                disabled={!!cBookId}
                value={cBankAccountId}
                onChange={(e) => setCBankAccountId(e.target.value)}
              >
                <option value="">Select company bank account...</option>
                {(banksQ.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.bankName} ({b.accountNumberMasked})
                  </option>
                ))}
              </Select>
            </Field>

            {isIncoming ? (
              <>
                <Field label="Drawer's bank (Sri Lankan directory)" htmlFor="chq-lk">
                  <Select
                    id="chq-lk"
                    value={cDrawerBankCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      setCDrawerBankCode(code);
                      const found = (dirQ.data?.banks ?? []).find((b) => b.bankCode === code);
                      if (found) setCDrawerBankName(found.name);
                    }}
                  >
                    <option value="">Select drawer bank...</option>
                    {(dirQ.data?.banks ?? []).map((b) => (
                      <option key={b.bankCode} value={b.bankCode}>
                        {b.bankCode} — {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Drawer bank name" htmlFor="chq-dbank" className="sm:col-span-2">
                    <Input id="chq-dbank" value={cDrawerBankName} onChange={(e) => setCDrawerBankName(e.target.value)} placeholder="e.g. Bank of Ceylon" />
                  </Field>
                  <Field label="Branch code" htmlFor="chq-dbrcode">
                    <Input id="chq-dbrcode" className="font-mono" value={cDrawerBranchCode} onChange={(e) => setCDrawerBranchCode(e.target.value)} placeholder="001" />
                  </Field>
                </div>
                <Field label="Drawer branch name" htmlFor="chq-dbranch">
                  <Input id="chq-dbranch" value={cDrawerBranch} onChange={(e) => setCDrawerBranch(e.target.value)} placeholder="e.g. Pettah" />
                </Field>
              </>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={isIncoming ? 'Received from (Drawer / Customer)' : 'Payee name'} htmlFor="chq-payee" required>
                <Input id="chq-payee" required value={cPayee} onChange={(e) => setCPayee(e.target.value)} />
              </Field>
              <Field label="Amount" htmlFor="chq-amt" required>
                <Input id="chq-amt" required inputMode="decimal" className="font-mono" placeholder="0.00" value={cAmount} onChange={(e) => setCAmount(e.target.value)} />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Cheque # (6-digit)" htmlFor="chq-no" required={!cBookId} hint={cBookId ? 'Leave blank for auto' : undefined}>
                <Input
                  id="chq-no"
                  required={!cBookId}
                  className="font-mono"
                  placeholder="004512"
                  value={cChequeNo}
                  onChange={(e) => setCChequeNo(e.target.value)}
                />
              </Field>
              <Field label="Cheque date" htmlFor="chq-cdate" required>
                <Input id="chq-cdate" type="date" required value={cChequeDate} onChange={(e) => setCChequeDate(e.target.value)} />
              </Field>
              <Field label={isIncoming ? 'Receipt date' : 'Issue date'} htmlFor="chq-idate" required>
                <Input id="chq-idate" type="date" required value={cIssueDate} onChange={(e) => setCIssueDate(e.target.value)} />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Crossing type" htmlFor="chq-cross">
                <Select id="chq-cross" value={cCrossing} onChange={(e) => setCCrossing(e.target.value)}>
                  {Object.entries(CROSSING_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              {isIncoming ? (
                <Field label="Initial status" htmlFor="chq-st">
                  <Select id="chq-st" value={cStatus} onChange={(e) => setCStatus(e.target.value as 'pending' | 'deposited')}>
                    <option value="pending">Pending (Cheque in hand)</option>
                    <option value="deposited">Deposited (Banked now)</option>
                  </Select>
                </Field>
              ) : (
                <Field label="Contra GL account (optional)" htmlFor="chq-gl">
                  <Select id="chq-gl" value={cCounterAcct} onChange={(e) => setCCounterAcct(e.target.value)}>
                    <option value="">None (no auto-journal)</option>
                    {(postableGlQ.data ?? []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>

            {isIncoming && cStatus === 'deposited' ? (
              <Field label="Deposit slip # (optional)" htmlFor="chq-slip">
                <Input id="chq-slip" value={cSlipNo} onChange={(e) => setCSlipNo(e.target.value)} />
              </Field>
            ) : null}

            {isIncoming ? (
              <Field label="Contra GL account (optional — posted on clear)" htmlFor="chq-gl-in">
                <Select id="chq-gl-in" value={cCounterAcct} onChange={(e) => setCCounterAcct(e.target.value)}>
                  <option value="">None (no auto-journal)</option>
                  {(postableGlQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}

            <Field label="Memo / Notes" htmlFor="chq-memo">
              <Textarea id="chq-memo" rows={2} value={cMemo} onChange={(e) => setCMemo(e.target.value)} />
            </Field>

            <DialogFooter>
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createMut.isPending}>
                {isIncoming ? 'Save cheque' : 'Issue cheque'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Batch Deposit Dialog */}
      <Dialog open={depOpen} onOpenChange={setDepOpen}>
        <DialogContent title={`Deposit ${selectedIds.length} cheque(s)`} description="Select the company bank account and deposit date.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setDepErr(null);
              depositMut.mutate();
            }}
          >
            <FormError message={depErr} />
            <Field label="Company bank account" htmlFor="bdep-ba" required>
              <Select id="bdep-ba" required value={depBankId} onChange={(e) => setDepBankId(e.target.value)}>
                <option value="">Select bank account...</option>
                {(banksQ.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.bankName} ({b.accountNumberMasked})
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Deposit date" htmlFor="bdep-date" required>
                <Input id="bdep-date" type="date" required value={depDate} onChange={(e) => setDepDate(e.target.value)} />
              </Field>
              <Field label="Deposit slip # (optional)" htmlFor="bdep-slip">
                <Input id="bdep-slip" placeholder="Auto-generated if blank" value={depSlip} onChange={(e) => setDepSlip(e.target.value)} />
              </Field>
            </div>
            <Field label="Deposited by" htmlFor="bdep-by">
              <Input id="bdep-by" value={depBy} onChange={(e) => setDepBy(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setDepOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={depositMut.isPending}>
                Confirm deposit
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Transition Cheque Dialog */}
      <Dialog open={!!transTarget} onOpenChange={(v) => !v && setTransTarget(null)}>
        <DialogContent
          title={transTarget ? `Mark cheque #${transTarget.cheque.chequeNo} as ${humanize(transTarget.status)}` : ''}
          description={
            transTarget
              ? `${transTarget.cheque.payeeName} · ${formatMoney(transTarget.cheque.amount, transTarget.cheque.currency)}`
              : undefined
          }
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setTErr(null);
              transMut.mutate();
            }}
          >
            <FormError message={tErr} />
            <Field label="Action date" htmlFor="tr-date" required>
              <Input id="tr-date" type="date" required value={tDate} onChange={(e) => setTDate(e.target.value)} />
            </Field>
            {transTarget &&
            (transTarget.status === 'deposited' ||
              (transTarget.status === 'cleared' && transTarget.cheque.status !== 'endorsed')) ? (
              <Field label="Company bank account" htmlFor="tr-ba" required>
                <Select id="tr-ba" required value={tBankId} onChange={(e) => setTBankId(e.target.value)}>
                  <option value="">Select bank account...</option>
                  {(banksQ.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} — {b.bankName} ({b.accountNumberMasked})
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {transTarget?.status === 'deposited' ? (
              <Field label="Deposit slip #" htmlFor="tr-slip">
                <Input id="tr-slip" value={tSlip} onChange={(e) => setTSlip(e.target.value)} placeholder="Auto-generated if blank" />
              </Field>
            ) : null}
            {transTarget?.status === 'cleared' ? (
              <Field label="Contra GL account (optional — posts clearing journal)" htmlFor="tr-gl">
                <Select id="tr-gl" value={tCounterAcct} onChange={(e) => setTCounterAcct(e.target.value)}>
                  <option value="">None (skip GL journal)</option>
                  {(postableGlQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            {transTarget?.status === 'bounced' ? (
              <>
                <Field label="Return / bounce reason (LankaPay CITS)" htmlFor="tr-reason" required>
                  <Select id="tr-reason" value={tReason} onChange={(e) => setTReason(e.target.value)}>
                    {(dirQ.data?.chequeReturnReasons ?? ['Refer to drawer (insufficient funds)', 'Other']).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Bank return charges" htmlFor="tr-chg">
                    <Input id="tr-chg" inputMode="decimal" className="font-mono" value={tCharges} onChange={(e) => setTCharges(e.target.value)} />
                  </Field>
                  <Field label="Fee expense GL (optional)" htmlFor="tr-feegl">
                    <Select id="tr-feegl" value={tFeeAcct} onChange={(e) => setTFeeAcct(e.target.value)}>
                      <option value="">None</option>
                      {(postableGlQ.data ?? []).map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} — {a.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              </>
            ) : null}
            {transTarget && (transTarget.status === 'cancelled' || transTarget.status === 'stopped') ? (
              <Field label="Reason" htmlFor="tr-creason">
                <Input id="tr-creason" value={tReason} onChange={(e) => setTReason(e.target.value)} />
              </Field>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setTransTarget(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={transTarget?.status === 'bounced' || transTarget?.status === 'cancelled' ? 'destructive' : 'default'}
                loading={transMut.isPending}
              >
                Confirm
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Register Cheque Book Dialog */}
      <Dialog open={bookOpen} onOpenChange={setBookOpen}>
        <DialogContent title="Register company cheque book" description="Enter the starting and ending 6-digit cheque leaf numbers.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setBErr(null);
              createBookMut.mutate();
            }}
          >
            <FormError message={bErr} />
            <Field label="Company bank account" htmlFor="cbk-ba" required>
              <Select id="cbk-ba" required value={bBankId} onChange={(e) => setBBankId(e.target.value)}>
                <option value="">Select bank account...</option>
                {(banksQ.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.bankName} ({b.accountNumberMasked})
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Book # (optional)" htmlFor="cbk-no">
                <Input id="cbk-no" placeholder="Auto" value={bNo} onChange={(e) => setBNo(e.target.value)} />
              </Field>
              <Field label="Prefix (optional)" htmlFor="cbk-pre">
                <Input id="cbk-pre" placeholder="e.g. A" value={bPrefix} onChange={(e) => setBPrefix(e.target.value)} />
              </Field>
              <Field label="Issued date" htmlFor="cbk-dt" required>
                <Input id="cbk-dt" type="date" required value={bDate} onChange={(e) => setBDate(e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Start leaf number" htmlFor="cbk-st" required>
                <Input id="cbk-st" type="number" required className="font-mono" value={bStart} onChange={(e) => setBStart(e.target.value)} />
              </Field>
              <Field label="End leaf number" htmlFor="cbk-en" required>
                <Input id="cbk-en" type="number" required className="font-mono" value={bEnd} onChange={(e) => setBEnd(e.target.value)} />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setBookOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createBookMut.isPending}>
                Register book
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
