'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Link2, Pencil, Plus, Trash2, Wand2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import {
  CHEQUE_STATUSES,
  ChequeBankCell,
  emptyPaymentInstrument,
  PaymentInstrumentFields,
  type PaymentInstrumentValue,
} from './payment-instrument-fields';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import {
  formatMoney,
  type FinAllocation,
  type FinPayment,
  type GlAccount,
  type SubledgerDoc,
  type TaxCode,
} from './types';

interface DocLineForm {
  key: string;
  accountId: string;
  amount: string;
  taxCode: string;
  memo: string;
}

function makeUuid(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : '00000000-0000-4000-8000-000000000001';
}

export function SubledgerPaymentsTab() {
  const { can } = useSession();
  const toast = useToast();
  const qc = useQueryClient();

  const canView = can('accounting.reports.view');
  const canManageInvoices = can('accounting.invoices.manage');
  const canManagePayments = can('accounting.payments.manage');

  // --- Queries
  const [docQuery, setDocQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-docDate' });
  const [docLedger, setDocLedger] = React.useState('');
  const [docStatus, setDocStatus] = React.useState('');
  const [docSearch, setDocSearch] = React.useState('');

  const docsQ = useQuery({
    queryKey: ['finance', 'subledger-docs', docQuery, docLedger, docStatus, docSearch],
    enabled: canView,
    queryFn: () =>
      listOf<SubledgerDoc>('/finance/subledger-docs', {
        page: docQuery.page,
        pageSize: docQuery.pageSize,
        sort: docQuery.sort,
        ledger: docLedger || undefined,
        status: docStatus || undefined,
        q: docSearch.trim() || undefined,
      }),
  });

  const [payQuery, setPayQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-paymentDate' });
  const [payDir, setPayDir] = React.useState('');
  const [payStatus, setPayStatus] = React.useState('');
  const [payChequeStatus, setPayChequeStatus] = React.useState('');
  const [paySearch, setPaySearch] = React.useState('');

  const paymentsQ = useQuery({
    queryKey: ['finance', 'payments', payQuery, payDir, payStatus, payChequeStatus, paySearch],
    enabled: canView,
    queryFn: () =>
      listOf<FinPayment>('/finance/payments', {
        page: payQuery.page,
        pageSize: payQuery.pageSize,
        sort: payQuery.sort,
        direction: payDir || undefined,
        status: payStatus || undefined,
        chequeStatus: payChequeStatus || undefined,
        q: paySearch.trim() || undefined,
      }),
  });

  const postableAccountsQ = useQuery({
    queryKey: ['finance', 'accounts', 'postable'],
    enabled: canView,
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 100, isPostable: 'true', sort: 'code' })).items,
  });

  const cashAccountsQ = useQuery({
    queryKey: ['finance', 'accounts', 'cash'],
    enabled: canView,
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 100, isCash: 'true', sort: 'code' })).items,
  });

  const taxCodesQ = useQuery({
    queryKey: ['finance', 'tax-codes', 'lookup'],
    enabled: canView,
    queryFn: async () => (await listOf<TaxCode>('/finance/tax-codes', { pageSize: 100, sort: 'code' })).items,
  });

  const openDocsLookupQ = useQuery({
    queryKey: ['finance', 'subledger-docs', 'open-lookup'],
    enabled: canView,
    queryFn: async () => {
      const [openRes, partialRes] = await Promise.all([
        listOf<SubledgerDoc>('/finance/subledger-docs', { pageSize: 100, status: 'open' }),
        listOf<SubledgerDoc>('/finance/subledger-docs', { pageSize: 100, status: 'partial' }),
      ]);
      return [...openRes.items, ...partialRes.items];
    },
  });

  // --- Known counterparties from loaded docs for convenience
  const knownParties = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const d of docsQ.data?.items ?? []) map.set(d.partyId, d.partyName);
    for (const d of openDocsLookupQ.data ?? []) map.set(d.partyId, d.partyName);
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [docsQ.data, openDocsLookupQ.data]);

  // --- Issue Subledger Doc Dialog
  const [issueOpen, setIssueOpen] = React.useState(false);
  const [ledger, setLedger] = React.useState<'ar' | 'ap'>('ar');
  const [kind, setKind] = React.useState<'invoice' | 'credit_note' | 'bill' | 'debit_note'>('invoice');
  const [docNo, setDocNo] = React.useState('');
  const [partyId, setPartyId] = React.useState('');
  const [partyName, setPartyName] = React.useState('');
  const [docDate, setDocDate] = React.useState(todayIso());
  const [dueDate, setDueDate] = React.useState(todayIso());
  const [controlAccountId, setControlAccountId] = React.useState('');
  const [docRef, setDocRef] = React.useState('');
  const [docDesc, setDocDesc] = React.useState('');
  const [docLines, setDocLines] = React.useState<DocLineForm[]>([{ key: '1', accountId: '', amount: '', taxCode: '', memo: '' }]);
  const [issueError, setIssueError] = React.useState<string | null>(null);

  const issueDocMut = useMutation({
    mutationFn: () =>
      api.post<SubledgerDoc>('/finance/subledger-docs', {
        ledger,
        kind,
        docNo: docNo.trim() || undefined,
        partyId: partyId.trim(),
        partyName: partyName.trim(),
        docDate,
        dueDate,
        controlAccountId,
        reference: docRef.trim() || null,
        description: docDesc.trim() || null,
        lines: docLines.map((l) => ({
          accountId: l.accountId,
          amount: l.amount.trim(),
          taxCode: l.taxCode || undefined,
          memo: l.memo.trim() || null,
        })),
      }),
    onSuccess: async (res) => {
      toast.success(`Document ${res.data.docNo} issued`);
      setIssueOpen(false);
      setIssueError(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'subledger-docs'] });
      await qc.invalidateQueries({ queryKey: ['finance', 'journals'] });
    },
    onError: (e) => setIssueError(errorMessage(e)),
  });

  // --- Void Doc / Void Payment Dialog
  const [voidTarget, setVoidTarget] = React.useState<{ type: 'doc'; item: SubledgerDoc } | { type: 'payment'; item: FinPayment } | null>(null);
  const [voidReason, setVoidReason] = React.useState('');
  const [voidDate, setVoidDate] = React.useState(todayIso());
  const [voidError, setVoidError] = React.useState<string | null>(null);

  const voidMut = useMutation({
    mutationFn: () => {
      if (!voidTarget) throw new Error('Nothing selected');
      const path = voidTarget.type === 'doc' ? `/finance/subledger-docs/${voidTarget.item.id}/void` : `/finance/payments/${voidTarget.item.id}/void`;
      return api.post(path, {
        version: voidTarget.item.version,
        reversalDate: voidDate || undefined,
        reason: voidReason.trim() || undefined,
      });
    },
    onSuccess: async () => {
      toast.success(voidTarget?.type === 'doc' ? 'Subledger document voided' : 'Payment voided');
      setVoidTarget(null);
      setVoidReason('');
      setVoidError(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance', 'subledger-docs'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'payments'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'journals'] }),
      ]);
    },
    onError: (e) => setVoidError(errorMessage(e)),
  });

  // --- Record Payment Dialog
  const [payOpen, setPayOpen] = React.useState(false);
  const [payDirection, setPayDirection] = React.useState<'receipt' | 'payment'>('receipt');
  const [payPartyId, setPayPartyId] = React.useState('');
  const [payPartyName, setPayPartyName] = React.useState('');
  const [payDate, setPayDate] = React.useState(todayIso());
  const [payAmount, setPayAmount] = React.useState('');
  const [payMethod, setPayMethod] = React.useState('bank_transfer');
  const [payRef, setPayRef] = React.useState('');
  const [payInstrument, setPayInstrument] = React.useState<PaymentInstrumentValue>(() => emptyPaymentInstrument());
  const [payCashAcct, setPayCashAcct] = React.useState('');
  const [payControlAcct, setPayControlAcct] = React.useState('');
  const [payError, setPayError] = React.useState<string | null>(null);

  // --- Edit Payment Dialog
  const [editPayment, setEditPayment] = React.useState<FinPayment | null>(null);
  const [editPayDate, setEditPayDate] = React.useState(todayIso());
  const [editPayAmount, setEditPayAmount] = React.useState('');
  const [editPayMethod, setEditPayMethod] = React.useState('bank_transfer');
  const [editPayRef, setEditPayRef] = React.useState('');
  const [editPayInstrument, setEditPayInstrument] = React.useState<PaymentInstrumentValue>(() => emptyPaymentInstrument());
  const [editPayError, setEditPayError] = React.useState<string | null>(null);

  const createPayMut = useMutation({
    mutationFn: () =>
      api.post<FinPayment>('/finance/payments', {
        direction: payDirection,
        partyId: payPartyId.trim(),
        partyName: payPartyName.trim(),
        paymentDate: payDate,
        amount: payAmount.trim(),
        method: payMethod.trim(),
        reference: payRef.trim() || null,
        bankAccountId: payInstrument.bankAccountId || null,
        bankName: payInstrument.bankName.trim() || null,
        bankBranch: payInstrument.bankBranch.trim() || null,
        chequeNo: payMethod === 'cheque' ? payInstrument.chequeNo.trim() || null : null,
        chequeDate: payMethod === 'cheque' ? payInstrument.chequeDate || null : null,
        chequeStatus: payMethod === 'cheque' ? payInstrument.chequeStatus || 'pending' : null,
        cashAccountId: payCashAcct,
        controlAccountId: payControlAcct,
      }),
    onSuccess: async (res) => {
      toast.success(`Payment ${res.data.paymentNo} recorded`);
      setPayOpen(false);
      setPayError(null);
      setPayInstrument(emptyPaymentInstrument());
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance', 'payments'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'journals'] }),
      ]);
    },
    onError: (e) => setPayError(errorMessage(e)),
  });

  const updatePayMut = useMutation({
    mutationFn: () => {
      if (!editPayment) throw new Error('No payment selected');
      return api.patch<FinPayment>(`/finance/payments/${editPayment.id}`, {
        version: editPayment.version,
        paymentDate: editPayDate,
        amount: editPayAmount.trim(),
        method: editPayMethod.trim(),
        reference: editPayRef.trim() || null,
        bankAccountId: editPayInstrument.bankAccountId || null,
        bankName: editPayInstrument.bankName.trim() || null,
        bankBranch: editPayInstrument.bankBranch.trim() || null,
        chequeNo: editPayMethod === 'cheque' ? editPayInstrument.chequeNo.trim() || null : null,
        chequeDate: editPayMethod === 'cheque' ? editPayInstrument.chequeDate || null : null,
        chequeStatus: editPayMethod === 'cheque' ? editPayInstrument.chequeStatus || 'pending' : null,
      });
    },
    onSuccess: async (res) => {
      toast.success(`Payment ${res.data.paymentNo} updated`);
      setEditPayment(null);
      setEditPayError(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance', 'payments'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'journals'] }),
      ]);
    },
    onError: (e) => setEditPayError(errorMessage(e)),
  });

  // --- Allocate Payment Dialog
  const [allocPayment, setAllocPayment] = React.useState<FinPayment | null>(null);
  const [allocToDocId, setAllocToDocId] = React.useState('');
  const [allocAmount, setAllocAmount] = React.useState('');
  const [allocError, setAllocError] = React.useState<string | null>(null);

  const eligibleDocsForPayment = React.useMemo(() => {
    if (!allocPayment) return [];
    const expectedLedger = allocPayment.direction === 'receipt' ? 'ar' : 'ap';
    const expectedKind = allocPayment.direction === 'receipt' ? 'invoice' : 'bill';
    return (openDocsLookupQ.data ?? []).filter(
      (d) => d.partyId === allocPayment.partyId && d.ledger === expectedLedger && d.kind === expectedKind && Number(d.openAmount) > 0,
    );
  }, [allocPayment, openDocsLookupQ.data]);

  const allocateMut = useMutation({
    mutationFn: () =>
      api.post<FinAllocation>('/finance/allocations', {
        paymentId: allocPayment!.id,
        toDocId: allocToDocId,
        amount: allocAmount.trim(),
      }),
    onSuccess: async () => {
      toast.success('Payment allocated to document');
      setAllocPayment(null);
      setAllocToDocId('');
      setAllocAmount('');
      setAllocError(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance', 'payments'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'subledger-docs'] }),
      ]);
    },
    onError: (e) => setAllocError(errorMessage(e)),
  });

  const docColumns: Column<SubledgerDoc>[] = [
    { key: 'docNo', header: 'Doc #', sortKey: 'docNo', cell: (d) => <span className="font-mono font-medium">{d.docNo}</span> },
    {
      key: 'ledger',
      header: 'Ledger / Kind',
      cell: (d) => (
        <div className="flex items-center gap-1.5">
          <Badge tone={d.ledger === 'ar' ? 'info' : 'warning'}>{d.ledger.toUpperCase()}</Badge>
          <span className="text-xs text-muted-foreground">{humanize(d.kind)}</span>
        </div>
      ),
    },
    { key: 'partyName', header: 'Party', cell: (d) => d.partyName },
    { key: 'docDate', header: 'Doc date', sortKey: 'docDate', cell: (d) => formatDate(d.docDate) },
    { key: 'dueDate', header: 'Due date', sortKey: 'dueDate', cell: (d) => formatDate(d.dueDate) },
    { key: 'amount', header: 'Amount', sortKey: 'amount', className: 'text-right tabular-nums', cell: (d) => formatMoney(d.amount) },
    { key: 'openAmount', header: 'Open', className: 'text-right tabular-nums font-medium', cell: (d) => formatMoney(d.openAmount) },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (d) => <StatusBadge status={d.status === 'void' ? 'voided' : d.status === 'settled' ? 'paid' : d.status === 'partial' ? 'partially_paid' : d.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (d) =>
        canManageInvoices && d.status === 'open' && Number(d.allocated) === 0 ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setVoidTarget({ type: 'doc', item: d });
              setVoidReason('');
              setVoidDate(todayIso());
              setVoidError(null);
            }}
          >
            <Ban className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            Void
          </Button>
        ) : null,
    },
  ];

  const paymentColumns: Column<FinPayment>[] = [
    { key: 'paymentNo', header: 'Payment #', sortKey: 'paymentNo', cell: (p) => <span className="font-mono font-medium">{p.paymentNo}</span> },
    {
      key: 'direction',
      header: 'Direction',
      cell: (p) => <Badge tone={p.direction === 'receipt' ? 'success' : 'warning'}>{humanize(p.direction)}</Badge>,
    },
    { key: 'partyName', header: 'Party', cell: (p) => p.partyName },
    { key: 'paymentDate', header: 'Date', sortKey: 'paymentDate', cell: (p) => formatDate(p.paymentDate) },
    { key: 'method', header: 'Method', cell: (p) => humanize(p.method) },
    {
      key: 'chequeBank',
      header: 'Cheque / Bank / Ref',
      cell: (p) => (
        <ChequeBankCell
          method={p.method}
          chequeNo={p.chequeNo}
          chequeDate={p.chequeDate}
          chequeStatus={p.chequeStatus}
          bankName={p.bankName}
          bankBranch={p.bankBranch}
          reference={p.reference}
        />
      ),
    },
    { key: 'amount', header: 'Amount', sortKey: 'amount', className: 'text-right tabular-nums', cell: (p) => formatMoney(p.amount) },
    { key: 'unallocated', header: 'Unallocated', className: 'text-right tabular-nums font-medium', cell: (p) => formatMoney(p.unallocated) },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (p) => <StatusBadge status={p.status === 'void' ? 'voided' : p.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (p) => (
        <div className="flex justify-end gap-1">
          {canManagePayments && p.status === 'posted' ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setEditPayment(p);
                setEditPayDate(p.paymentDate);
                setEditPayAmount(p.amount);
                setEditPayMethod(p.method);
                setEditPayRef(p.reference ?? '');
                setEditPayInstrument({
                  bankAccountId: p.bankAccountId ?? '',
                  bankName: p.bankName ?? '',
                  bankBranch: p.bankBranch ?? '',
                  chequeNo: p.chequeNo ?? '',
                  chequeDate: p.chequeDate ?? p.paymentDate,
                  chequeStatus: p.chequeStatus ?? 'pending',
                });
                setEditPayError(null);
              }}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit
            </Button>
          ) : null}
          {canManagePayments && p.status === 'posted' && Number(p.unallocated) > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setAllocPayment(p);
                setAllocToDocId('');
                setAllocAmount(p.unallocated);
                setAllocError(null);
              }}
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              Allocate
            </Button>
          ) : null}
          {canManagePayments && p.status === 'posted' && Number(p.allocated) === 0 ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setVoidTarget({ type: 'payment', item: p });
                setVoidReason('');
                setVoidDate(todayIso());
                setVoidError(null);
              }}
            >
              <Ban className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
              Void
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  if (!canView) {
    return <EmptyState title="Read permission required" description="You need accounting.reports.view to inspect AR/AP documents and payments." />;
  }

  return (
    <div className="space-y-6">
      {/* Subledger Docs */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>AR / AP Subledger Documents</CardTitle>
            <CardDescription>Customer invoices, credit notes, supplier bills, and debit notes posted to GL control accounts.</CardDescription>
          </div>
          {canManageInvoices ? (
            <Button
              size="sm"
              onClick={() => {
                setIssueError(null);
                setDocNo('');
                setDocDate(todayIso());
                setDueDate(todayIso());
                setDocLines([{ key: makeUuid(), accountId: '', amount: '', taxCode: '', memo: '' }]);
                setIssueOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Issue document
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
            <Input
              className="w-56"
              placeholder="Search doc # or party..."
              value={docSearch}
              onChange={(e) => { setDocSearch(e.target.value); setDocQuery((q) => ({ ...q, page: 1 })); }}
              aria-label="Search subledger documents"
            />
            <Select aria-label="Ledger filter" className="w-32" value={docLedger} onChange={(e) => { setDocLedger(e.target.value); setDocQuery((q) => ({ ...q, page: 1 })); }}>
              <option value="">All ledgers</option>
              <option value="ar">AR</option>
              <option value="ap">AP</option>
            </Select>
            <Select aria-label="Status filter" className="w-36" value={docStatus} onChange={(e) => { setDocStatus(e.target.value); setDocQuery((q) => ({ ...q, page: 1 })); }}>
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="partial">Partial</option>
              <option value="settled">Settled</option>
              <option value="void">Void</option>
            </Select>
          </div>
          <DataTable
            columns={docColumns}
            rows={docsQ.data?.items}
            meta={docsQ.data?.meta}
            query={docQuery}
            onQueryChange={(p) => setDocQuery((prev) => ({ ...prev, ...p }))}
            loading={docsQ.isPending}
            error={docsQ.error}
            onRetry={() => void docsQ.refetch()}
            rowKey={(d) => d.id}
            caption="AR/AP Subledger Documents"
            emptyTitle="No subledger documents"
            emptyDescription="Issue an AR invoice or AP bill to track open receivables and payables."
          />
        </CardContent>
      </Card>

      {/* Payments */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Receipts &amp; Payments</CardTitle>
            <CardDescription>Record cash/bank receipts and supplier payments, then allocate them to open documents.</CardDescription>
          </div>
          {canManagePayments ? (
            <Button
              size="sm"
              onClick={() => {
                setPayError(null);
                const today = todayIso();
                setPayDate(today);
                setPayAmount('');
                setPayRef('');
                setPayInstrument(emptyPaymentInstrument(today));
                setPayOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Record payment
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
            <Input
              className="w-56"
              placeholder="Search payment #, party, cheque #..."
              value={paySearch}
              onChange={(e) => { setPaySearch(e.target.value); setPayQuery((q) => ({ ...q, page: 1 })); }}
              aria-label="Search payments"
            />
            <Select aria-label="Direction filter" className="w-36" value={payDir} onChange={(e) => { setPayDir(e.target.value); setPayQuery((q) => ({ ...q, page: 1 })); }}>
              <option value="">All directions</option>
              <option value="receipt">Receipt (AR)</option>
              <option value="payment">Payment (AP)</option>
            </Select>
            <Select aria-label="Payment status filter" className="w-36" value={payStatus} onChange={(e) => { setPayStatus(e.target.value); setPayQuery((q) => ({ ...q, page: 1 })); }}>
              <option value="">All statuses</option>
              <option value="posted">Posted</option>
              <option value="void">Void</option>
            </Select>
            <Select aria-label="Cheque status filter" className="w-40" value={payChequeStatus} onChange={(e) => { setPayChequeStatus(e.target.value); setPayQuery((q) => ({ ...q, page: 1 })); }}>
              <option value="">All cheque statuses</option>
              {CHEQUE_STATUSES.map((s) => (
                <option key={s} value={s}>Cheque: {humanize(s)}</option>
              ))}
            </Select>
          </div>
          <DataTable
            columns={paymentColumns}
            rows={paymentsQ.data?.items}
            meta={paymentsQ.data?.meta}
            query={payQuery}
            onQueryChange={(p) => setPayQuery((prev) => ({ ...prev, ...p }))}
            loading={paymentsQ.isPending}
            error={paymentsQ.error}
            onRetry={() => void paymentsQ.refetch()}
            rowKey={(p) => p.id}
            caption="Payments"
            emptyTitle="No payments recorded"
            emptyDescription="Record a customer receipt or supplier payment voucher."
          />
        </CardContent>
      </Card>

      {/* Issue Subledger Doc Dialog */}
      <Dialog open={issueOpen} onOpenChange={setIssueOpen}>
        <DialogContent className="max-w-3xl" title="Issue subledger document" description="Posts directly to the control GL account and counter revenue/expense accounts.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setIssueError(null);
              issueDocMut.mutate();
            }}
          >
            <FormError message={issueError} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Ledger" htmlFor="sd-ledger" required>
                <Select
                  id="sd-ledger"
                  value={ledger}
                  onChange={(e) => {
                    const next = e.target.value as 'ar' | 'ap';
                    setLedger(next);
                    setKind(next === 'ar' ? 'invoice' : 'bill');
                  }}
                >
                  <option value="ar">AR (Receivable)</option>
                  <option value="ap">AP (Payable)</option>
                </Select>
              </Field>
              <Field label="Document kind" htmlFor="sd-kind" required>
                <Select id="sd-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                  {ledger === 'ar' ? (
                    <>
                      <option value="invoice">Invoice</option>
                      <option value="credit_note">Credit note</option>
                    </>
                  ) : (
                    <>
                      <option value="bill">Bill</option>
                      <option value="debit_note">Debit note</option>
                    </>
                  )}
                </Select>
              </Field>
              <Field label="Doc # (optional)" htmlFor="sd-docno" hint="Auto-numbered if empty">
                <Input id="sd-docno" value={docNo} onChange={(e) => setDocNo(e.target.value)} placeholder="Auto" />
              </Field>
            </div>

            {knownParties.length > 0 ? (
              <Field label="Quick pick existing party" htmlFor="sd-pick-party">
                <Select
                  id="sd-pick-party"
                  value=""
                  onChange={(e) => {
                    const found = knownParties.find((p) => p.id === e.target.value);
                    if (found) {
                      setPartyId(found.id);
                      setPartyName(found.name);
                    }
                  }}
                >
                  <option value="">Choose a previously used counterparty...</option>
                  {knownParties.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </Select>
              </Field>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Party UUID" htmlFor="sd-partyid" required>
                <div className="flex gap-1.5">
                  <Input id="sd-partyid" value={partyId} onChange={(e) => setPartyId(e.target.value)} placeholder="UUID" required />
                  <Button variant="secondary" size="icon" aria-label="Generate party UUID" onClick={() => setPartyId(makeUuid())}>
                    <Wand2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </Field>
              <Field label="Party name" htmlFor="sd-partyname" required>
                <Input id="sd-partyname" value={partyName} onChange={(e) => setPartyName(e.target.value)} placeholder="Customer or supplier name" required />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Doc date" htmlFor="sd-date" required>
                <Input id="sd-date" type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} required />
              </Field>
              <Field label="Due date" htmlFor="sd-due" required>
                <Input id="sd-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
              </Field>
              <Field label="Control GL account" htmlFor="sd-ctrl" required>
                <Select id="sd-ctrl" value={controlAccountId} onChange={(e) => setControlAccountId(e.target.value)} required>
                  <option value="">Select AR/AP control...</option>
                  {(postableAccountsQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Reference" htmlFor="sd-ref">
                <Input id="sd-ref" value={docRef} onChange={(e) => setDocRef(e.target.value)} placeholder="PO / External ref" />
              </Field>
              <Field label="Description" htmlFor="sd-desc">
                <Input id="sd-desc" value={docDesc} onChange={(e) => setDocDesc(e.target.value)} placeholder="Optional memo" />
              </Field>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Lines</span>
                <Button size="sm" variant="secondary" onClick={() => setDocLines((p) => [...p, { key: makeUuid(), accountId: '', amount: '', taxCode: '', memo: '' }])}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add line
                </Button>
              </div>
              {docLines.map((l, idx) => (
                <div key={l.key} className="grid grid-cols-12 gap-2">
                  <Select
                    aria-label={`Line ${idx + 1} account`}
                    className="col-span-4"
                    value={l.accountId}
                    onChange={(e) => setDocLines((p) => p.map((x) => (x.key === l.key ? { ...x, accountId: e.target.value } : x)))}
                    required
                  >
                    <option value="">Counter GL account...</option>
                    {(postableAccountsQ.data ?? []).map((a) => (
                      <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                    ))}
                  </Select>
                  <Input
                    aria-label={`Line ${idx + 1} amount`}
                    className="col-span-3 text-right tabular-nums"
                    inputMode="decimal"
                    placeholder="Amount"
                    value={l.amount}
                    onChange={(e) => setDocLines((p) => p.map((x) => (x.key === l.key ? { ...x, amount: e.target.value } : x)))}
                    required
                  />
                  <Select
                    aria-label={`Line ${idx + 1} tax code`}
                    className="col-span-2"
                    value={l.taxCode}
                    onChange={(e) => setDocLines((p) => p.map((x) => (x.key === l.key ? { ...x, taxCode: e.target.value } : x)))}
                  >
                    <option value="">No tax</option>
                    {(taxCodesQ.data ?? []).map((t) => (
                      <option key={t.id} value={t.code}>{t.code}</option>
                    ))}
                  </Select>
                  <Input
                    aria-label={`Line ${idx + 1} memo`}
                    className="col-span-2"
                    placeholder="Memo"
                    value={l.memo}
                    onChange={(e) => setDocLines((p) => p.map((x) => (x.key === l.key ? { ...x, memo: e.target.value } : x)))}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="col-span-1 h-9 w-9"
                    disabled={docLines.length <= 1}
                    onClick={() => setDocLines((p) => p.filter((x) => x.key !== l.key))}
                    aria-label="Remove line"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>

            <DialogFooter>
              <Button variant="secondary" onClick={() => setIssueOpen(false)}>Cancel</Button>
              <Button type="submit" loading={issueDocMut.isPending}>Issue document</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Payment Dialog */}
      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="max-w-xl" title="Record payment" description="Posts cash/bank movement against an AR or AP control account.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setPayError(null);
              createPayMut.mutate();
            }}
          >
            <FormError message={payError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Direction" htmlFor="pay-dir" required>
                <Select id="pay-dir" value={payDirection} onChange={(e) => setPayDirection(e.target.value as 'receipt' | 'payment')}>
                  <option value="receipt">Receipt (money in — AR)</option>
                  <option value="payment">Payment (money out — AP)</option>
                </Select>
              </Field>
              <Field label="Payment date" htmlFor="pay-date" required>
                <Input id="pay-date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} required />
              </Field>
            </div>
            {knownParties.length > 0 ? (
              <Field label="Quick pick party" htmlFor="pay-pick">
                <Select
                  id="pay-pick"
                  value=""
                  onChange={(e) => {
                    const found = knownParties.find((p) => p.id === e.target.value);
                    if (found) {
                      setPayPartyId(found.id);
                      setPayPartyName(found.name);
                    }
                  }}
                >
                  <option value="">Choose from existing subledger parties...</option>
                  {knownParties.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Party UUID" htmlFor="pay-partyid" required>
                <div className="flex gap-1.5">
                  <Input id="pay-partyid" value={payPartyId} onChange={(e) => setPayPartyId(e.target.value)} placeholder="UUID" required />
                  <Button variant="secondary" size="icon" aria-label="Generate UUID" onClick={() => setPayPartyId(makeUuid())}>
                    <Wand2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </Field>
              <Field label="Party name" htmlFor="pay-partyname" required>
                <Input id="pay-partyname" value={payPartyName} onChange={(e) => setPayPartyName(e.target.value)} required />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Amount" htmlFor="pay-amount" required>
                <Input id="pay-amount" inputMode="decimal" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="0.00" required />
              </Field>
              <Field label="Method" htmlFor="pay-method" required>
                <Select id="pay-method" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="card">Card</option>
                </Select>
              </Field>
              <Field label="Reference" htmlFor="pay-ref">
                <Input id="pay-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Optional" />
              </Field>
            </div>
            <PaymentInstrumentFields
              idPrefix="fin-pay"
              method={payMethod}
              value={payInstrument}
              onChange={setPayInstrument}
              direction={payDirection === 'receipt' ? 'receivable' : 'payable'}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cash / Bank GL account" htmlFor="pay-cash" required>
                <Select id="pay-cash" value={payCashAcct} onChange={(e) => setPayCashAcct(e.target.value)} required>
                  <option value="">Select cash account...</option>
                  {(cashAccountsQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Control GL account" htmlFor="pay-ctrl" required>
                <Select id="pay-ctrl" value={payControlAcct} onChange={(e) => setPayControlAcct(e.target.value)} required>
                  <option value="">Select AR/AP control...</option>
                  {(postableAccountsQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createPayMut.isPending}>Record payment</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Payment Dialog */}
      <Dialog open={!!editPayment} onOpenChange={(open) => { if (!open) setEditPayment(null); }}>
        <DialogContent
          className="max-w-xl"
          title={editPayment ? `Update ${editPayment.paymentNo}` : 'Update payment'}
          description={editPayment ? `${editPayment.partyName} · ${humanize(editPayment.direction)}` : undefined}
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setEditPayError(null);
              updatePayMut.mutate();
            }}
          >
            <FormError message={editPayError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Payment date" htmlFor="epay-date" required>
                <Input id="epay-date" type="date" value={editPayDate} onChange={(e) => setEditPayDate(e.target.value)} required />
              </Field>
              <Field
                label="Amount"
                htmlFor="epay-amount"
                required
                hint={editPayment && Number(editPayment.allocated) > 0 ? 'Allocated payments cannot change amount' : undefined}
              >
                <Input
                  id="epay-amount"
                  inputMode="decimal"
                  value={editPayAmount}
                  disabled={Boolean(editPayment && Number(editPayment.allocated) > 0)}
                  onChange={(e) => setEditPayAmount(e.target.value)}
                  required
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Method" htmlFor="epay-method" required>
                <Select id="epay-method" value={editPayMethod} onChange={(e) => setEditPayMethod(e.target.value)}>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="card">Card</option>
                  <option value="other">Other</option>
                </Select>
              </Field>
              <Field label="Reference" htmlFor="epay-ref">
                <Input id="epay-ref" value={editPayRef} onChange={(e) => setEditPayRef(e.target.value)} placeholder="Optional" />
              </Field>
            </div>
            <PaymentInstrumentFields
              idPrefix="efin-pay"
              method={editPayMethod}
              value={editPayInstrument}
              onChange={setEditPayInstrument}
              direction={editPayment?.direction === 'receipt' ? 'receivable' : 'payable'}
            />
            <DialogFooter>
              <Button variant="secondary" onClick={() => setEditPayment(null)}>Cancel</Button>
              <Button type="submit" loading={updatePayMut.isPending}>Save changes</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Allocate Payment Dialog */}
      <Dialog open={!!allocPayment} onOpenChange={(open) => { if (!open) setAllocPayment(null); }}>
        <DialogContent
          title={`Allocate ${allocPayment?.paymentNo ?? ''}`}
          description={allocPayment ? `${allocPayment.partyName} · Unallocated balance: ${formatMoney(allocPayment.unallocated)}` : undefined}
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setAllocError(null);
              allocateMut.mutate();
            }}
          >
            <FormError message={allocError} />
            <Field label="Target open document" htmlFor="alloc-doc" required>
              <Select
                id="alloc-doc"
                value={allocToDocId}
                onChange={(e) => {
                  const id = e.target.value;
                  setAllocToDocId(id);
                  const found = eligibleDocsForPayment.find((d) => d.id === id);
                  if (found && allocPayment) {
                    const max = Math.min(Number(found.openAmount), Number(allocPayment.unallocated));
                    setAllocAmount(max.toFixed(2));
                  }
                }}
                required
              >
                <option value="">Select open document for this party...</option>
                {eligibleDocsForPayment.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.docNo} (Due {d.dueDate} · Open {formatMoney(d.openAmount)})
                  </option>
                ))}
              </Select>
            </Field>
            {eligibleDocsForPayment.length === 0 ? (
              <p className="text-xs text-muted-foreground">No open matching documents found for this party and direction.</p>
            ) : null}
            <Field label="Allocation amount" htmlFor="alloc-amt" required>
              <Input id="alloc-amt" inputMode="decimal" value={allocAmount} onChange={(e) => setAllocAmount(e.target.value)} required />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setAllocPayment(null)}>Cancel</Button>
              <Button type="submit" disabled={eligibleDocsForPayment.length === 0} loading={allocateMut.isPending}>Allocate</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Void Doc / Payment Dialog */}
      <Dialog open={!!voidTarget} onOpenChange={(open) => { if (!open) setVoidTarget(null); }}>
        <DialogContent
          title={voidTarget?.type === 'doc' ? `Void ${voidTarget.item.docNo}` : `Void ${voidTarget?.item.paymentNo ?? ''}`}
          description="Reverses the underlying journal entry and marks the record as void."
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setVoidError(null);
              voidMut.mutate();
            }}
          >
            <FormError message={voidError} />
            <Field label="Reversal date" htmlFor="void-date">
              <Input id="void-date" type="date" value={voidDate} onChange={(e) => setVoidDate(e.target.value)} />
            </Field>
            <Field label="Reason" htmlFor="void-reason">
              <Input id="void-reason" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Optional void reason" />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setVoidTarget(null)}>Cancel</Button>
              <Button type="submit" variant="destructive" loading={voidMut.isPending}>Confirm void</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
