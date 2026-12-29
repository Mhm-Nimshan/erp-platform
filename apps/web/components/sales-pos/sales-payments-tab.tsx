'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CreditCard, FileText, Pencil, Plus } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import {
  ChequeBankCell,
  ChequeListEditor,
  emptyPaymentInstrument,
  makeChequeDraft,
  PaymentInstrumentFields,
  sumChequeDrafts,
  toChequesPayload,
  type ChequeDraft,
  type PaymentInstrumentValue,
} from '@/components/finance/payment-instrument-fields';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatMoney, humanize, todayIso } from '@/lib/utils';
import { CustomerStatementDialog } from './customer-statement-dialog';
import {
  SALES_CHEQUE_STATUSES,
  SALES_PAYMENT_METHODS,
  SALES_PAYMENT_STATUSES,
  type CustomerBalanceCurrencyTotal,
  type CustomerBalanceRow,
  type CustomerBalancesSummary,
  type SalesInvoice,
  type SalesPayment,
  type SalesPaymentMethod,
} from './types';

function computeBalanceDue(inv: SalesInvoice): string {
  if (inv.balanceDue !== undefined) return inv.balanceDue;
  const rem = Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount));
  return rem.toFixed(2);
}

function computeFilteredCustomerTotals(rows: readonly CustomerBalanceRow[]): CustomerBalanceCurrencyTotal[] {
  const byCurrency = new Map<
    string,
    {
      customerCount: number;
      customersWithBalance: number;
      invoiceCount: number;
      openInvoiceCount: number;
      totalInvoiced: number;
      creditNoteCount: number;
      totalCreditNotes: number;
      totalPaid: number;
      returnedChequeCount: number;
      returnedChequeAmount: number;
      openInvoicesBalance: number;
      overpaidAmount: number;
      netBalance: number;
    }
  >();

  for (const r of rows) {
    const inv = Number(r.totalInvoiced) || 0;
    const cnCount = r.creditNoteCount ?? 0;
    const cnAmt = Number(r.totalCreditNotes) || 0;
    const paid = Number(r.totalPaid) || 0;
    const retChqCount = r.returnedChequeCount ?? 0;
    const retChqAmt = Number(r.returnedChequeAmount) || 0;
    const open = Number(r.openInvoicesBalance) || 0;
    const over = Number(r.overpaidAmount) || 0;
    const net = Number(r.netBalance) || 0;
    const hasBal = open > 0.0001 || over > 0.0001;
    const cur = byCurrency.get(r.currency);
    if (cur) {
      cur.customerCount += 1;
      if (hasBal) cur.customersWithBalance += 1;
      cur.invoiceCount += r.invoiceCount;
      cur.openInvoiceCount += r.openInvoiceCount;
      cur.totalInvoiced += inv;
      cur.creditNoteCount += cnCount;
      cur.totalCreditNotes += cnAmt;
      cur.totalPaid += paid;
      cur.returnedChequeCount += retChqCount;
      cur.returnedChequeAmount += retChqAmt;
      cur.openInvoicesBalance += open;
      cur.overpaidAmount += over;
      cur.netBalance += net;
    } else {
      byCurrency.set(r.currency, {
        customerCount: 1,
        customersWithBalance: hasBal ? 1 : 0,
        invoiceCount: r.invoiceCount,
        openInvoiceCount: r.openInvoiceCount,
        totalInvoiced: inv,
        creditNoteCount: cnCount,
        totalCreditNotes: cnAmt,
        totalPaid: paid,
        returnedChequeCount: retChqCount,
        returnedChequeAmount: retChqAmt,
        openInvoicesBalance: open,
        overpaidAmount: over,
        netBalance: net,
      });
    }
  }

  return [...byCurrency.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, agg]) => ({
      currency,
      customerCount: agg.customerCount,
      customersWithBalance: agg.customersWithBalance,
      invoiceCount: agg.invoiceCount,
      openInvoiceCount: agg.openInvoiceCount,
      totalInvoiced: agg.totalInvoiced.toFixed(2),
      creditNoteCount: agg.creditNoteCount,
      totalCreditNotes: agg.totalCreditNotes.toFixed(2),
      totalPaid: agg.totalPaid.toFixed(2),
      returnedChequeCount: agg.returnedChequeCount,
      returnedChequeAmount: agg.returnedChequeAmount.toFixed(2),
      openInvoicesBalance: agg.openInvoicesBalance.toFixed(2),
      overpaidAmount: agg.overpaidAmount.toFixed(2),
      netBalance: agg.netBalance.toFixed(2),
    }));
}

export function SalesPaymentsTab() {
  const { can } = useSession();
  const canView = can('sales.view');
  const canManage = can('sales.invoices.manage');
  const qc = useQueryClient();
  const toast = useToast();
  const [statementCustomer, setStatementCustomer] = React.useState<{ id: string; label: string } | null>(null);

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-paymentDate' });
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [methodFilter, setMethodFilter] = React.useState('');
  const [chequeStatusFilter, setChequeStatusFilter] = React.useState('');

  // --- Customer receivable balances filters ---
  const [balanceSearch, setBalanceSearch] = React.useState('');
  const [onlyWithBalance, setOnlyWithBalance] = React.useState(false);

  // --- Record receipt dialog state ---
  const [open, setOpen] = React.useState(false);
  const [invoiceId, setInvoiceId] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [paymentDate, setPaymentDate] = React.useState(todayIso());
  const [method, setMethod] = React.useState<SalesPaymentMethod>('bank_transfer');
  const [reference, setReference] = React.useState('');
  const [instrument, setInstrument] = React.useState<PaymentInstrumentValue>(() => emptyPaymentInstrument());
  const [cheques, setCheques] = React.useState<ChequeDraft[]>(() => [makeChequeDraft()]);
  const [notes, setNotes] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);

  // --- Edit receipt dialog state ---
  const [editTarget, setEditTarget] = React.useState<SalesPayment | null>(null);
  const [editAmount, setEditAmount] = React.useState('');
  const [editDate, setEditDate] = React.useState(todayIso());
  const [editMethod, setEditMethod] = React.useState<SalesPaymentMethod>('bank_transfer');
  const [editRef, setEditRef] = React.useState('');
  const [editInstrument, setEditInstrument] = React.useState<PaymentInstrumentValue>(() => emptyPaymentInstrument());
  const [editNotes, setEditNotes] = React.useState('');
  const [editError, setEditError] = React.useState<string | null>(null);

  const paymentsList = useQuery({
    queryKey: ['sales', 'payments', query, search, statusFilter, methodFilter, chequeStatusFilter],
    enabled: canView,
    queryFn: () =>
      apiRequest<SalesPayment[], PageMeta>('/sales/payments', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          q: search.trim() || undefined,
          status: statusFilter || undefined,
          method: methodFilter || undefined,
          chequeStatus: chequeStatusFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const balancesQuery = useQuery({
    queryKey: ['sales', 'customers', 'balances'],
    enabled: canView,
    queryFn: () => api.get<CustomerBalancesSummary>('/sales/customers/balances'),
  });

  const customerBalances = React.useMemo(
    () => balancesQuery.data?.data.customers ?? [],
    [balancesQuery.data],
  );

  const overallTotals = React.useMemo(
    () => balancesQuery.data?.data.totalsByCurrency ?? [],
    [balancesQuery.data],
  );

  const filteredCustomerBalances = React.useMemo(() => {
    const q = balanceSearch.trim().toLowerCase();
    return customerBalances.filter((row) => {
      if (onlyWithBalance) {
        const hasBal = Number(row.openInvoicesBalance) > 0.0001 || Number(row.overpaidAmount) > 0.0001;
        if (!hasBal) return false;
      }
      if (!q) return true;
      return (
        row.name.toLowerCase().includes(q) ||
        row.customerCode.toLowerCase().includes(q) ||
        (row.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [customerBalances, balanceSearch, onlyWithBalance]);

  const displayedTotals = React.useMemo(
    () => (balanceSearch.trim() || onlyWithBalance ? computeFilteredCustomerTotals(filteredCustomerBalances) : overallTotals),
    [balanceSearch, onlyWithBalance, filteredCustomerBalances, overallTotals],
  );

  const openInvoices = useQuery({
    queryKey: ['sales', 'invoices', 'receivable-lookup'],
    enabled: canView,
    queryFn: async () => {
      const [issued, partial] = await Promise.all([
        listOf<SalesInvoice>('/sales/invoices', { pageSize: 100, status: 'issued', sort: '-createdAt' }),
        listOf<SalesInvoice>('/sales/invoices', { pageSize: 100, status: 'partially_paid', sort: '-createdAt' }),
      ]);
      return [...partial.items, ...issued.items];
    },
  });

  const openReceiveForCustomer = (customerId: string) => {
    const customerOpen = (openInvoices.data ?? []).find((inv) => inv.customerId === customerId) ?? null;
    const today = todayIso();
    setFormError(null);
    setPaymentDate(today);
    setMethod('bank_transfer');
    setReference('');
    setInstrument(emptyPaymentInstrument(today));
    setNotes('');
    if (customerOpen) {
      const bal = computeBalanceDue(customerOpen);
      setInvoiceId(customerOpen.id);
      setAmount(bal);
      setCheques([makeChequeDraft({ amount: bal, chequeDate: today })]);
    } else {
      setInvoiceId('');
      setAmount('');
      setCheques([makeChequeDraft({ chequeDate: today })]);
    }
    setOpen(true);
  };

  const selectedInvoice = React.useMemo(
    () => (openInvoices.data ?? []).find((inv) => inv.id === invoiceId) ?? null,
    [openInvoices.data, invoiceId],
  );

  // Standard Receivable KPI summary
  const summary = React.useMemo(() => {
    const rows = paymentsList.data?.data ?? [];
    const posted = rows.filter((r) => r.status === 'posted');
    const receivedTotal = posted.reduce((acc, r) => acc + Number(r.amount), 0);
    const pendingCheques = posted.filter((r) => r.method === 'cheque' && (r.chequeStatus === 'pending' || r.chequeStatus === 'deposited'));
    const pendingChequeTotal = pendingCheques.reduce((acc, r) => acc + Number(r.amount), 0);
    const currency = overallTotals[0]?.currency ?? posted[0]?.currency ?? openInvoices.data?.[0]?.currency ?? 'LKR';
    const matchingTotal = overallTotals.find((t) => t.currency === currency);
    const openRecTotal = matchingTotal
      ? Number(matchingTotal.openInvoicesBalance)
      : (openInvoices.data ?? []).reduce((acc, inv) => acc + Number(computeBalanceDue(inv)), 0);
    const openInvoiceCount = matchingTotal ? matchingTotal.openInvoiceCount : (openInvoices.data?.length ?? 0);
    return {
      currency,
      postedCount: posted.length,
      receivedTotal,
      pendingChequeCount: pendingCheques.length,
      pendingChequeTotal,
      openInvoiceCount,
      openRecTotal,
    };
  }, [paymentsList.data, openInvoices.data, overallTotals]);

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['sales'] });
    void qc.invalidateQueries({ queryKey: ['finance'] });
  };

  const createPayment = useMutation({
    mutationFn: () =>
      api.post<SalesPayment & { count?: number }>('/sales/payments', {
        salesInvoiceId: invoiceId,
        ...(method === 'cheque'
          ? { cheques: toChequesPayload(cheques) }
          : {
              amount: amount.trim(),
              bankAccountId: instrument.bankAccountId || undefined,
              bankName: instrument.bankName.trim() || undefined,
              bankBranch: instrument.bankBranch.trim() || undefined,
            }),
        paymentDate: paymentDate || undefined,
        method,
        reference: reference.trim() || undefined,
        notes: notes.trim() || undefined,
      }),
    onSuccess: (res) => {
      const count = res.data.count ?? 1;
      toast.success(count > 1 ? `${count} cheque receipts recorded` : `Receipt ${res.data.paymentNo} recorded`);
      setOpen(false);
      setFormError(null);
      setInvoiceId('');
      setAmount('');
      setReference('');
      setInstrument(emptyPaymentInstrument());
      setCheques([makeChequeDraft()]);
      setNotes('');
      invalidateAll();
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const updatePayment = useMutation({
    mutationFn: () => {
      if (!editTarget) throw new Error('No receipt selected');
      return api.patch<SalesPayment>(`/sales/payments/${editTarget.id}`, {
        version: editTarget.version,
        amount: editAmount.trim(),
        paymentDate: editDate || undefined,
        method: editMethod,
        reference: editRef.trim() || null,
        bankAccountId: editInstrument.bankAccountId || null,
        bankName: editInstrument.bankName.trim() || null,
        bankBranch: editInstrument.bankBranch.trim() || null,
        chequeNo: editMethod === 'cheque' ? editInstrument.chequeNo.trim() || null : null,
        chequeDate: editMethod === 'cheque' ? editInstrument.chequeDate || null : null,
        chequeStatus: editMethod === 'cheque' ? editInstrument.chequeStatus || 'pending' : null,
        notes: editNotes.trim() || null,
      });
    },
    onSuccess: (res) => {
      toast.success(`Receipt ${res.data.paymentNo} updated`);
      setEditTarget(null);
      setEditError(null);
      invalidateAll();
    },
    onError: (err) => setEditError(errorMessage(err)),
  });

  const voidPayment = useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post<SalesPayment>(`/sales/payments/${id}/void`, { version }),
    onSuccess: (res) => {
      toast.success(`Receipt ${res.data.paymentNo} voided`);
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const handleInvoiceChange = (id: string) => {
    setInvoiceId(id);
    const inv = (openInvoices.data ?? []).find((x) => x.id === id);
    if (inv) {
      const bal = computeBalanceDue(inv);
      setAmount(bal);
      setCheques([makeChequeDraft({ amount: bal, chequeDate: paymentDate })]);
    }
  };

  const openEditDialog = (p: SalesPayment) => {
    setEditTarget(p);
    setEditAmount(p.amount);
    setEditDate(p.paymentDate ?? todayIso());
    setEditMethod(p.method);
    setEditRef(p.reference ?? '');
    setEditInstrument({
      bankAccountId: p.bankAccountId ?? '',
      bankName: p.bankName ?? '',
      bankBranch: p.bankBranch ?? '',
      chequeNo: p.chequeNo ?? '',
      chequeDate: p.chequeDate ?? p.paymentDate ?? todayIso(),
      chequeStatus: p.chequeStatus ?? 'pending',
    });
    setEditNotes(p.notes ?? '');
    setEditError(null);
  };

  const columns: Column<SalesPayment>[] = [
    { key: 'no', header: 'Receipt #', sortKey: 'paymentNo', cell: (p) => <span className="font-mono text-xs font-medium">{p.paymentNo}</span> },
    {
      key: 'invoice',
      header: 'Invoice #',
      cell: (p) => (
        <div className="text-xs">
          <span className="font-mono font-medium">{p.invoice.invoiceNo}</span>
          <div className="text-muted-foreground">
            Total {formatMoney(p.invoice.totalAmount)} · Paid {formatMoney(p.invoice.paidAmount)}
          </div>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      cell: (p) => (
        <div className="text-xs">
          <div className="font-medium">{p.customer.name}</div>
          {p.customer.customerCode ? <div className="font-mono text-muted-foreground">{p.customer.customerCode}</div> : null}
        </div>
      ),
    },
    { key: 'date', header: 'Receipt date', sortKey: 'paymentDate', cell: (p) => formatDate(p.paymentDate) },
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
          endorsedToSupplierName={p.endorsedToSupplierName}
          bankName={p.bankName}
          bankBranch={p.bankBranch}
          reference={p.reference}
        />
      ),
    },
    {
      key: 'amount',
      header: 'Amount received',
      sortKey: 'amount',
      className: 'text-right tabular-nums',
      cell: (p) => (
        <span className="font-mono font-medium">
          {formatMoney(p.amount, p.currency)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (p) => <StatusBadge status={p.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (p) => {
        if (p.status !== 'posted' || !canManage) return null;
        const isEndorsed = p.method === 'cheque' && p.chequeStatus === 'endorsed';
        const endorsedTitle = `Endorsed to ${p.endorsedToSupplierName ?? 'a vendor'} — void the vendor payment first`;
        return (
          <div className="flex justify-end gap-1">
            <Button
              variant="secondary"
              size="sm"
              disabled={isEndorsed}
              title={isEndorsed ? endorsedTitle : undefined}
              onClick={() => openEditDialog(p)}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={isEndorsed}
              title={isEndorsed ? endorsedTitle : undefined}
              loading={voidPayment.isPending}
              onClick={() => voidPayment.mutate({ id: p.id, version: p.version })}
            >
              <Ban className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Void
            </Button>
          </div>
        );
      },
    },
  ];

  if (!canView) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">You do not have permission to view customer payment receipts.</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Standard Receivable Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Open Receivables</CardDescription>
            <CardTitle className="font-mono text-xl">
              {formatMoney(summary.openRecTotal.toFixed(2), summary.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            {summary.openInvoiceCount} unpaid or partially paid invoice(s)
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Receipts (Current Page)</CardDescription>
            <CardTitle className="font-mono text-xl">
              {formatMoney(summary.receivedTotal.toFixed(2), summary.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">{summary.postedCount} posted receipt(s)</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pending / Deposited Cheques</CardDescription>
            <CardTitle className="font-mono text-xl">
              {formatMoney(summary.pendingChequeTotal.toFixed(2), summary.currency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">{summary.pendingChequeCount} cheque(s) awaiting clearance</CardContent>
        </Card>
      </div>

      {/* Customer Receivable Balances Breakdown */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Customer Receivable Balances</CardTitle>
            <CardDescription>
              Check how much balance each customer owes across issued and partially paid invoices, plus any overpaid credit.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              aria-label="Search customer balances"
              className="w-60"
              placeholder="Search customer name, code, phone..."
              value={balanceSearch}
              onChange={(e) => setBalanceSearch(e.target.value)}
            />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={onlyWithBalance}
                onChange={(e) => setOnlyWithBalance(e.target.checked)}
              />
              With balance only
            </label>
          </div>
        </CardHeader>
        <div className="overflow-x-auto px-5 pb-5">
          {balancesQuery.isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Loading customer balances...</p>
          ) : balancesQuery.error ? (
            <div className="flex items-center justify-between rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              <span>{errorMessage(balancesQuery.error)}</span>
              <Button variant="secondary" size="sm" onClick={() => void balancesQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : filteredCustomerBalances.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No customers match the current filter.</p>
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Customer</th>
                  <th className="py-2 px-3 text-right font-medium">Total Invoiced</th>
                  <th className="py-2 px-3 text-right font-medium">Total Paid</th>
                  <th className="py-2 px-3 text-right font-medium">Receivable Balance</th>
                  <th className="py-2 px-3 text-right font-medium">Credit Limit</th>
                  <th className="py-2 pl-3 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredCustomerBalances.map((row) => {
                  const openBal = Number(row.openInvoicesBalance) || 0;
                  const overAmt = Number(row.overpaidAmount) || 0;
                  const cnAmt = Number(row.totalCreditNotes) || 0;
                  const retChqAmt = Number(row.returnedChequeAmount) || 0;
                  const creditLim = Number(row.creditLimit) || 0;
                  const overLimit = creditLim > 0 && openBal > creditLim;
                  return (
                    <tr key={row.customerId} className="hover:bg-muted/30">
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-muted-foreground">{row.customerCode}</span>
                          <span className="font-medium">{row.name}</span>
                          {row.status !== 'active' ? <StatusBadge status={row.status} /> : null}
                        </div>
                        {row.phone ? <div className="text-[11px] text-muted-foreground">{row.phone}</div> : null}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div>
                          {formatMoney(row.totalInvoiced, row.currency)}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {row.invoiceCount} invoice{row.invoiceCount === 1 ? '' : 's'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-success">
                        {formatMoney(row.totalPaid, row.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className={openBal > 0 ? 'font-semibold text-foreground' : 'text-muted-foreground'}>
                          {formatMoney(row.openInvoicesBalance, row.currency)}
                        </div>
                        {row.openInvoiceCount > 0 ? (
                          <div className="text-[11px] text-muted-foreground">
                            {row.openInvoiceCount} open invoice{row.openInvoiceCount === 1 ? '' : 's'}
                          </div>
                        ) : null}
                        {cnAmt > 0.0001 ? (
                          <div className="text-[11px] font-medium text-warning">
                            - {formatMoney(row.totalCreditNotes, row.currency)} returns
                          </div>
                        ) : null}
                        {retChqAmt > 0.0001 ? (
                          <div className="text-[11px] font-medium text-destructive">
                            + {formatMoney(row.returnedChequeAmount, row.currency)} returned chq
                          </div>
                        ) : null}
                        {overAmt > 0.0001 ? (
                          <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] font-medium text-warning">
                            <StatusBadge status="overpaid" />
                            <span>
                              {formatMoney(row.overpaidAmount, row.currency)}
                            </span>
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums">
                        {creditLim > 0 ? (
                          <span className={overLimit ? 'font-semibold text-destructive' : 'text-muted-foreground'}>
                            {formatMoney(row.creditLimit, row.currency)}
                            {overLimit ? ' (Over limit)' : ''}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setStatementCustomer({
                                id: row.customerId,
                                label: `${row.customerCode} - ${row.name}`,
                              })
                            }
                          >
                            <FileText className="h-3.5 w-3.5" aria-hidden="true" /> Statement
                          </Button>
                          {canManage ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={row.openInvoiceCount === 0}
                              onClick={() => openReceiveForCustomer(row.customerId)}
                            >
                              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" /> Receive
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                {displayedTotals.map((t) => (
                  <tr key={t.currency} className="border-t-2 border-border bg-muted/40 font-semibold">
                    <td className="py-2.5 pr-3">
                      {displayedTotals.length > 1 ? `Total (${t.currency})` : 'Total Receivables'}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        ({t.customerCount} customer{t.customerCount === 1 ? '' : 's'} · {t.customersWithBalance} with balance)
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatMoney(t.totalInvoiced, t.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-success">
                      {formatMoney(t.totalPaid, t.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <div>
                        {formatMoney(t.openInvoicesBalance, t.currency)}
                      </div>
                      <div className="text-[11px] font-normal text-muted-foreground">
                        {t.openInvoiceCount} open invoice{t.openInvoiceCount === 1 ? '' : 's'}
                      </div>
                      {(Number(t.totalCreditNotes) || 0) > 0.0001 ? (
                        <div className="text-[11px] font-medium text-warning">
                          - {formatMoney(t.totalCreditNotes, t.currency)} returns
                        </div>
                      ) : null}
                      {(Number(t.returnedChequeAmount) || 0) > 0.0001 ? (
                        <div className="text-[11px] font-medium text-destructive">
                          + {formatMoney(t.returnedChequeAmount, t.currency)} returned chq
                        </div>
                      ) : null}
                      {Number(t.overpaidAmount) > 0.0001 ? (
                        <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] font-medium text-warning">
                          <StatusBadge status="overpaid" />
                          <span>
                            {formatMoney(t.overpaidAmount, t.currency)}
                          </span>
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3" />
                    <td className="py-2.5 pl-3" />
                  </tr>
                ))}
              </tfoot>
            </table>
          )}
        </div>
      </Card>

      {/* Receipts Table */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Customer Payments Receivable (Receipts)</CardTitle>
            <CardDescription>
              Standard accounts receivable receipts against issued sales invoices — track cheques, bank details, and update payment records cleanly.
            </CardDescription>
          </div>
          {canManage ? (
            <Button
              onClick={() => {
                setFormError(null);
                const today = todayIso();
                setPaymentDate(today);
                setMethod('bank_transfer');
                setReference('');
                setInstrument(emptyPaymentInstrument(today));
                setCheques([makeChequeDraft({ amount: selectedInvoice ? computeBalanceDue(selectedInvoice) : '', chequeDate: today })]);
                setNotes('');
                setOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Receive payment
            </Button>
          ) : null}
        </CardHeader>
        <div className="space-y-3 px-5 pb-5">
          <div className="flex flex-wrap gap-2">
            <Input
              aria-label="Search receipts"
              className="w-56"
              placeholder="Search receipt #, cheque #, bank..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            />
            <Select
              aria-label="Filter receipts by status"
              className="w-36"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {SALES_PAYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter receipts by method"
              className="w-40"
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All methods</option>
              {SALES_PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {humanize(m)}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter receipts by cheque status"
              className="w-40"
              value={chequeStatusFilter}
              onChange={(e) => {
                setChequeStatusFilter(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All cheque statuses</option>
              {SALES_CHEQUE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  Cheque: {humanize(s)}
                </option>
              ))}
            </Select>
          </div>
          <DataTable<SalesPayment>
            caption="Customer payment receipts"
            columns={columns}
            rows={paymentsList.data?.data ?? []}
            rowKey={(p) => p.id}
            meta={paymentsList.data?.meta}
            query={query}
            onQueryChange={(patch) => setQuery((q) => ({ ...q, ...patch }))}
            loading={paymentsList.isLoading}
            error={paymentsList.error}
            onRetry={() => void paymentsList.refetch()}
            emptyTitle="No customer receipts recorded"
            emptyDescription="Record a payment receipt against an issued sales invoice to track accounts receivable."
          />
        </div>
      </Card>

      {/* Record Receipt Dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl" title="Record Payment Receipt (AR)" description="Receive full or partial payment against an issued sales invoice.">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createPayment.mutate();
            }}
          >
            <FormError message={formError} />
            <Field label="Sales invoice" htmlFor="rcp-invoice" required>
              <Select id="rcp-invoice" required value={invoiceId} onChange={(e) => handleInvoiceChange(e.target.value)}>
                <option value="">Select issued invoice...</option>
                {(openInvoices.data ?? []).map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNo} (Due {formatDate(inv.dueDate)} · Balance: {formatMoney(computeBalanceDue(inv), inv.currency)})
                  </option>
                ))}
              </Select>
            </Field>
            {selectedInvoice ? (
              <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Invoice total:</span>
                  <span className="font-mono">
                    {formatMoney(selectedInvoice.totalAmount, selectedInvoice.currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Already received:</span>
                  <span className="font-mono">
                    {formatMoney(selectedInvoice.paidAmount, selectedInvoice.currency)}
                  </span>
                </div>
                <div className="flex justify-between font-medium">
                  <span>Remaining receivable:</span>
                  <span className="font-mono">
                    {formatMoney(computeBalanceDue(selectedInvoice), selectedInvoice.currency)}
                  </span>
                </div>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              {method === 'cheque' ? (
                <Field label="Total cheque amount" htmlFor="rcp-amount">
                  <Input id="rcp-amount" readOnly className="bg-muted/40 font-mono" value={formatMoney(sumChequeDrafts(cheques))} />
                </Field>
              ) : (
                <Field label="Amount received" htmlFor="rcp-amount" required>
                  <Input id="rcp-amount" required placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </Field>
              )}
              <Field label="Receipt date" htmlFor="rcp-date" required>
                <Input id="rcp-date" type="date" required value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
              </Field>
              <Field label="Payment method" htmlFor="rcp-method" required>
                <Select
                  id="rcp-method"
                  required
                  value={method}
                  onChange={(e) => {
                    const next = e.target.value as SalesPaymentMethod;
                    setMethod(next);
                    if (next === 'cheque' && cheques.length === 1 && !cheques[0]!.amount) {
                      const bal = selectedInvoice ? computeBalanceDue(selectedInvoice) : amount;
                      setCheques([makeChequeDraft({ amount: bal, chequeDate: paymentDate })]);
                    }
                  }}
                >
                  {SALES_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {humanize(m)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reference" htmlFor="rcp-ref">
                <Input id="rcp-ref" placeholder="Deposit slip / transfer ref" value={reference} onChange={(e) => setReference(e.target.value)} />
              </Field>
            </div>
            {method === 'cheque' ? (
              <ChequeListEditor
                idPrefix="rcp"
                cheques={cheques}
                onChange={setCheques}
                direction="receivable"
                currency={selectedInvoice?.currency}
                maxBalance={selectedInvoice ? Number(computeBalanceDue(selectedInvoice)) : null}
                defaultDate={paymentDate}
              />
            ) : (
              <PaymentInstrumentFields
                idPrefix="rcp"
                method={method}
                value={instrument}
                onChange={setInstrument}
                direction="receivable"
              />
            )}
            <Field label="Notes" htmlFor="rcp-notes">
              <Textarea id="rcp-notes" rows={2} placeholder="Optional receipt remarks" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createPayment.isPending}>
                <CreditCard className="h-4 w-4" aria-hidden="true" /> Record receipt
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Receipt Dialog */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent
          className="max-w-xl"
          title={editTarget ? `Update Receipt — ${editTarget.paymentNo}` : 'Update Receipt'}
          description={
            editTarget
              ? `${editTarget.customer.name} · Invoice ${editTarget.invoice.invoiceNo} (${formatMoney(editTarget.invoice.totalAmount, editTarget.currency)})`
              : undefined
          }
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              updatePayment.mutate();
            }}
          >
            <FormError message={editError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Amount received" htmlFor="ercp-amount" required>
                <Input id="ercp-amount" required placeholder="0.00" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} />
              </Field>
              <Field label="Receipt date" htmlFor="ercp-date" required>
                <Input id="ercp-date" type="date" required value={editDate} onChange={(e) => setEditDate(e.target.value)} />
              </Field>
              <Field label="Payment method" htmlFor="ercp-method" required>
                <Select id="ercp-method" required value={editMethod} onChange={(e) => setEditMethod(e.target.value as SalesPaymentMethod)}>
                  {SALES_PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {humanize(m)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reference" htmlFor="ercp-ref">
                <Input id="ercp-ref" placeholder="Deposit slip / transfer ref" value={editRef} onChange={(e) => setEditRef(e.target.value)} />
              </Field>
            </div>
            <PaymentInstrumentFields
              idPrefix="ercp"
              method={editMethod}
              value={editInstrument}
              onChange={setEditInstrument}
              direction="receivable"
            />
            <Field label="Notes" htmlFor="ercp-notes">
              <Textarea id="ercp-notes" rows={2} placeholder="Optional receipt remarks" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setEditTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={updatePayment.isPending}>
                Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <CustomerStatementDialog
        key={statementCustomer?.id ?? 'closed'}
        customerId={statementCustomer?.id ?? null}
        customerLabel={statementCustomer?.label}
        onClose={() => setStatementCustomer(null)}
      />
    </div>
  );
}
