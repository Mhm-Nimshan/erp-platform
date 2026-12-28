'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Ban, CreditCard, Pencil, Plus, Users } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import {
  ChequeBankCell,
  ChequeListEditor,
  emptyPaymentInstrument,
  makeChequeDraft,
  makePartyChequeDraft,
  PaymentInstrumentFields,
  sumChequeDrafts,
  toChequesPayload,
  type AvailablePartyCheque,
  type ChequeDraft,
  type PaymentInstrumentValue,
} from '@/components/finance/payment-instrument-fields';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import {
  CHEQUE_SOURCES,
  CHEQUE_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type ChequeStatus,
  type PaymentMethod,
  type SupplierBalanceCurrencyTotal,
  type SupplierBalanceRow,
  type SupplierBalancesSummary,
  type SupplierInvoice,
  type SupplierPayment,
} from './types';

interface PartyChequesResponse {
  items: AvailablePartyCheque[];
  totalsByCurrency: { currency: string; count: number; totalAmount: string }[];
}

function computeFilteredTotals(rows: readonly SupplierBalanceRow[]): SupplierBalanceCurrencyTotal[] {
  const byCurrency = new Map<
    string,
    {
      supplierCount: number;
      openInvoiceCount: number;
      openingBalance: number;
      openInvoicesBalance: number;
      totalBalance: number;
    }
  >();

  for (const r of rows) {
    const opening = Number(r.openingBalance) || 0;
    const invoices = Number(r.openInvoicesBalance) || 0;
    const total = Number(r.totalBalance) || 0;
    const cur = byCurrency.get(r.currency);
    if (cur) {
      cur.supplierCount += 1;
      cur.openInvoiceCount += r.openInvoiceCount;
      cur.openingBalance += opening;
      cur.openInvoicesBalance += invoices;
      cur.totalBalance += total;
    } else {
      byCurrency.set(r.currency, {
        supplierCount: 1,
        openInvoiceCount: r.openInvoiceCount,
        openingBalance: opening,
        openInvoicesBalance: invoices,
        totalBalance: total,
      });
    }
  }

  return [...byCurrency.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, agg]) => ({
      currency,
      supplierCount: agg.supplierCount,
      openInvoiceCount: agg.openInvoiceCount,
      openingBalance: agg.openingBalance.toFixed(4),
      openInvoicesBalance: agg.openInvoicesBalance.toFixed(4),
      totalBalance: agg.totalBalance.toFixed(4),
    }));
}

export function SupplierPaymentsTab() {
  const { can } = useSession();
  const canManage = can('procurement.invoices.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-paymentDate' });
  const [search, setSearch] = React.useState('');
  const [vendorFilter, setVendorFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [methodFilter, setMethodFilter] = React.useState('');
  const [chequeStatusFilter, setChequeStatusFilter] = React.useState('');
  const [chequeSourceFilter, setChequeSourceFilter] = React.useState('');
  const [partyChequeSearch, setPartyChequeSearch] = React.useState('');

  // --- Vendor balances table filters ---
  const [balanceSearch, setBalanceSearch] = React.useState('');
  const [onlyWithBalance, setOnlyWithBalance] = React.useState(false);

  // --- Record payment dialog state ---
  const [open, setOpen] = React.useState(false);
  const [vendorId, setVendorId] = React.useState('');
  const [invoiceId, setInvoiceId] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [paymentDate, setPaymentDate] = React.useState(todayIso());
  const [method, setMethod] = React.useState<PaymentMethod>('bank_transfer');
  const [reference, setReference] = React.useState('');
  const [instrument, setInstrument] = React.useState<PaymentInstrumentValue>(() => emptyPaymentInstrument());
  const [cheques, setCheques] = React.useState<ChequeDraft[]>(() => [makeChequeDraft()]);
  const [notes, setNotes] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);

  // --- Edit payment dialog state ---
  const [editTarget, setEditTarget] = React.useState<SupplierPayment | null>(null);
  const [editAmount, setEditAmount] = React.useState('');
  const [editDate, setEditDate] = React.useState(todayIso());
  const [editMethod, setEditMethod] = React.useState<PaymentMethod>('bank_transfer');
  const [editRef, setEditRef] = React.useState('');
  const [editInstrument, setEditInstrument] = React.useState<PaymentInstrumentValue>(() => emptyPaymentInstrument());
  const [editNotes, setEditNotes] = React.useState('');
  const [editError, setEditError] = React.useState<string | null>(null);

  const paymentsList = useQuery({
    queryKey: ['procurement', 'payments', query, search, vendorFilter, statusFilter, methodFilter, chequeStatusFilter, chequeSourceFilter],
    queryFn: () =>
      apiRequest<SupplierPayment[], PageMeta>('/procurement/payments', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          q: search.trim() || undefined,
          supplierId: vendorFilter || undefined,
          status: statusFilter || undefined,
          method: methodFilter || undefined,
          chequeStatus: chequeStatusFilter || undefined,
          chequeSource: chequeSourceFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const partyChequesQuery = useQuery({
    queryKey: ['procurement', 'party-cheques'],
    queryFn: () => api.get<PartyChequesResponse>('/procurement/payments/party-cheques'),
  });

  const availablePartyCheques = React.useMemo(
    () => partyChequesQuery.data?.data.items ?? [],
    [partyChequesQuery.data],
  );

  const partyChequeTotals = React.useMemo(
    () => partyChequesQuery.data?.data.totalsByCurrency ?? [],
    [partyChequesQuery.data],
  );

  const filteredPartyCheques = React.useMemo(() => {
    const q = partyChequeSearch.trim().toLowerCase();
    if (!q) return availablePartyCheques;
    return availablePartyCheques.filter(
      (pc) =>
        pc.chequeNo.toLowerCase().includes(q) ||
        pc.drawerName.toLowerCase().includes(q) ||
        (pc.bankName ?? '').toLowerCase().includes(q) ||
        (pc.bankBranch ?? '').toLowerCase().includes(q) ||
        (pc.invoiceNo ?? '').toLowerCase().includes(q) ||
        (pc.referenceNo ?? '').toLowerCase().includes(q),
    );
  }, [availablePartyCheques, partyChequeSearch]);

  const balancesQuery = useQuery({
    queryKey: ['procurement', 'suppliers', 'balances'],
    queryFn: () => api.get<SupplierBalancesSummary>('/procurement/suppliers/balances'),
  });

  const openInvoices = useQuery({
    queryKey: ['procurement', 'invoices', 'payable-lookup'],
    enabled: canManage,
    queryFn: async () => {
      const [approved, partial] = await Promise.all([
        listOf<SupplierInvoice>('/procurement/invoices', { pageSize: 100, status: 'approved', sort: '-createdAt' }),
        listOf<SupplierInvoice>('/procurement/invoices', { pageSize: 100, status: 'partially_paid', sort: '-createdAt' }),
      ]);
      return [...partial.items, ...approved.items];
    },
  });

  const vendorBalances = React.useMemo(
    () => balancesQuery.data?.data.suppliers ?? [],
    [balancesQuery.data],
  );

  const overallTotals = React.useMemo(
    () => balancesQuery.data?.data.totalsByCurrency ?? [],
    [balancesQuery.data],
  );

  const filteredVendorBalances = React.useMemo(() => {
    const q = balanceSearch.trim().toLowerCase();
    return vendorBalances.filter((row) => {
      if (onlyWithBalance) {
        const hasBalance =
          Number(row.openingBalance) !== 0 ||
          Number(row.openInvoicesBalance) !== 0 ||
          Number(row.totalBalance) !== 0 ||
          row.openInvoiceCount > 0;
        if (!hasBalance) return false;
      }
      if (!q) return true;
      return row.name.toLowerCase().includes(q) || row.supplierNo.toLowerCase().includes(q);
    });
  }, [vendorBalances, balanceSearch, onlyWithBalance]);

  const displayedTotals = React.useMemo(() => {
    const isFiltered = Boolean(balanceSearch.trim()) || onlyWithBalance;
    if (!isFiltered && overallTotals.length > 0) return overallTotals;
    return computeFilteredTotals(filteredVendorBalances);
  }, [balanceSearch, onlyWithBalance, overallTotals, filteredVendorBalances]);

  const selectedVendor = React.useMemo(
    () => vendorBalances.find((s) => s.supplierId === vendorId) ?? null,
    [vendorBalances, vendorId],
  );

  const vendorOpenInvoices = React.useMemo(() => {
    if (!vendorId) return [];
    return (openInvoices.data ?? []).filter((inv) => inv.supplierId === vendorId);
  }, [openInvoices.data, vendorId]);

  const selectedInvoice = React.useMemo(
    () => vendorOpenInvoices.find((inv) => inv.id === invoiceId) ?? null,
    [vendorOpenInvoices, invoiceId],
  );

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['procurement'] });
    void qc.invalidateQueries({ queryKey: ['sales'] });
    void qc.invalidateQueries({ queryKey: ['banking'] });
    void qc.invalidateQueries({ queryKey: ['finance'] });
  };

  const openRecordDialog = (preselectedVendorId = '', preselectedPartyCheque?: AvailablePartyCheque) => {
    const today = todayIso();
    setFormError(null);
    setVendorId(preselectedVendorId);
    setPaymentDate(today);
    setMethod(preselectedPartyCheque ? 'cheque' : 'bank_transfer');
    setReference('');
    setInstrument(emptyPaymentInstrument(today));
    setNotes('');

    if (preselectedPartyCheque) {
      setInvoiceId('');
      setAmount(preselectedPartyCheque.amount);
      setCheques([makePartyChequeDraft(preselectedPartyCheque)]);
    } else if (preselectedVendorId) {
      const matchingInvoices = (openInvoices.data ?? []).filter((inv) => inv.supplierId === preselectedVendorId);
      if (matchingInvoices.length === 1) {
        const only = matchingInvoices[0]!;
        setInvoiceId(only.id);
        setAmount(only.balanceDue);
        setCheques([makeChequeDraft({ amount: only.balanceDue, chequeDate: today })]);
      } else {
        setInvoiceId('');
        setAmount('');
        setCheques([makeChequeDraft({ chequeDate: today })]);
      }
    } else {
      setInvoiceId('');
      setAmount('');
      setCheques([makeChequeDraft({ chequeDate: today })]);
    }
    setOpen(true);
  };

  const handleVendorChange = (nextVendorId: string) => {
    setVendorId(nextVendorId);
    setInvoiceId('');
    // Preserve any already-selected party cheques when picking a vendor
    const hasParty = cheques.some((c) => c.chequeSource === 'party' && c.partyChequeKey);
    if (!hasParty) {
      setAmount('');
      setCheques([makeChequeDraft({ chequeDate: paymentDate })]);
    }
  };

  const handleInvoiceChange = (id: string) => {
    setInvoiceId(id);
    const inv = vendorOpenInvoices.find((x) => x.id === id);
    const hasParty = cheques.some((c) => c.chequeSource === 'party' && c.partyChequeKey);
    if (inv) {
      setAmount(inv.balanceDue);
      if (!hasParty) {
        setCheques([makeChequeDraft({ amount: inv.balanceDue, chequeDate: paymentDate })]);
      }
    } else {
      setAmount('');
      if (!hasParty) {
        setCheques([makeChequeDraft({ chequeDate: paymentDate })]);
      }
    }
  };

  const createPayment = useMutation({
    mutationFn: () =>
      api.post<SupplierPayment & { count?: number }>('/procurement/payments', {
        supplierInvoiceId: invoiceId,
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
      toast.success(count > 1 ? `${count} cheque payments recorded` : `${res.data.paymentNo} recorded`);
      setOpen(false);
      setFormError(null);
      setVendorId('');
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
      if (!editTarget) throw new Error('No payment selected');
      if (editTarget.chequeSource === 'party') {
        return api.patch<SupplierPayment>(`/procurement/payments/${editTarget.id}`, {
          version: editTarget.version,
          paymentDate: editDate || undefined,
          reference: editRef.trim() || null,
          chequeStatus: editInstrument.chequeStatus || 'endorsed',
          notes: editNotes.trim() || null,
        });
      }
      return api.patch<SupplierPayment>(`/procurement/payments/${editTarget.id}`, {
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
      toast.success(`${res.data.paymentNo} updated`);
      setEditTarget(null);
      setEditError(null);
      invalidateAll();
    },
    onError: (err) => setEditError(errorMessage(err)),
  });

  const voidPayment = useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post<SupplierPayment>(`/procurement/payments/${id}/void`, { version }),
    onSuccess: (res) => {
      toast.success(`${res.data.paymentNo} voided`);
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const openEditDialog = (p: SupplierPayment) => {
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

  const columns: Column<SupplierPayment>[] = [
    { key: 'no', header: 'Payment #', sortKey: 'paymentNo', cell: (p) => <span className="font-mono text-xs font-medium">{p.paymentNo}</span> },
    {
      key: 'invoice',
      header: 'Invoice #',
      cell: (p) => (
        <div>
          <span className="font-mono text-xs">{p.invoice.invoiceNo}</span>
          <span className="ml-1.5 text-xs text-muted-foreground">({p.invoice.supplierRef})</span>
        </div>
      ),
    },
    { key: 'supplier', header: 'Supplier', cell: (p) => p.supplier.name },
    { key: 'date', header: 'Date', sortKey: 'paymentDate', cell: (p) => formatDate(p.paymentDate) },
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
          chequeSource={p.chequeSource}
          partyDrawerName={p.partyDrawerName}
          bankName={p.bankName}
          bankBranch={p.bankBranch}
          reference={p.reference}
        />
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      sortKey: 'amount',
      className: 'text-right tabular-nums',
      cell: (p) => (
        <span className="font-mono font-medium">
          {p.currency} {formatDecimal(p.amount)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (p) => <StatusBadge status={p.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (p) =>
        p.status === 'posted' && canManage ? (
          <div className="flex justify-end gap-1">
            <Button variant="secondary" size="sm" onClick={() => openEditDialog(p)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              loading={voidPayment.isPending}
              onClick={() => voidPayment.mutate({ id: p.id, version: p.version })}
            >
              <Ban className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Void
            </Button>
          </div>
        ) : null,
    },
  ];

  const totalOpenInvoiceCount = overallTotals.reduce((acc, t) => acc + t.openInvoiceCount, 0);
  const totalVendorCount = overallTotals.reduce((acc, t) => acc + t.supplierCount, 0);

  return (
    <div className="space-y-6">
      {/* Payable Totals Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Opening Balances</CardDescription>
            <CardTitle className="font-mono text-xl tabular-nums">
              {overallTotals.length === 0 ? (
                '0.00'
              ) : (
                <div className="space-y-0.5">
                  {overallTotals.map((t) => (
                    <div key={t.currency}>
                      {t.currency} {formatDecimal(t.openingBalance)}
                    </div>
                  ))}
                </div>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            Across {totalVendorCount} vendor{totalVendorCount === 1 ? '' : 's'}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Open Invoice Balances</CardDescription>
            <CardTitle className="font-mono text-xl tabular-nums">
              {overallTotals.length === 0 ? (
                '0.00'
              ) : (
                <div className="space-y-0.5">
                  {overallTotals.map((t) => (
                    <div key={t.currency}>
                      {t.currency} {formatDecimal(t.openInvoicesBalance)}
                    </div>
                  ))}
                </div>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            {totalOpenInvoiceCount} approved or partially paid invoice{totalOpenInvoiceCount === 1 ? '' : 's'}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Payable Balance</CardDescription>
            <CardTitle className="font-mono text-xl tabular-nums">
              {overallTotals.length === 0 ? (
                '0.00'
              ) : (
                <div className="space-y-0.5">
                  {overallTotals.map((t) => (
                    <div key={t.currency}>
                      {t.currency} {formatDecimal(t.totalBalance)}
                    </div>
                  ))}
                </div>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            Opening balances plus open supplier invoices
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Undeposited Party Cheques</CardDescription>
            <CardTitle className="font-mono text-xl tabular-nums">
              {partyChequeTotals.length === 0 ? (
                '0.00'
              ) : (
                <div className="space-y-0.5">
                  {partyChequeTotals.map((t) => (
                    <div key={t.currency}>
                      {t.currency} {formatDecimal(t.totalAmount)}
                    </div>
                  ))}
                </div>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-xs text-muted-foreground">
            {availablePartyCheques.length} customer cheque{availablePartyCheques.length === 1 ? '' : 's'} in hand ready to pay vendors
          </CardContent>
        </Card>
      </div>

      {/* Undeposited Customer Party Cheques Available to Endorse */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" aria-hidden="true" />
              Undeposited Party Cheques (In Hand)
            </CardTitle>
            <CardDescription>
              Received customer cheques that have not been deposited yet. Endorse any cheque directly to pay a vendor.
            </CardDescription>
          </div>
          {availablePartyCheques.length > 0 ? (
            <Input
              aria-label="Search undeposited party cheques"
              className="w-60"
              placeholder="Search cheque #, customer, bank..."
              value={partyChequeSearch}
              onChange={(e) => setPartyChequeSearch(e.target.value)}
            />
          ) : null}
        </CardHeader>
        <div className="overflow-x-auto px-5 pb-5">
          {partyChequesQuery.isLoading ? (
            <p className="py-5 text-center text-sm text-muted-foreground">Loading undeposited customer cheques...</p>
          ) : partyChequesQuery.error ? (
            <div className="flex items-center justify-between rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              <span>{errorMessage(partyChequesQuery.error)}</span>
              <Button variant="secondary" size="sm" onClick={() => void partyChequesQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : availablePartyCheques.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted-foreground">
              No undeposited customer cheques in hand. When a customer pays by cheque and it has not been deposited, it will appear here.
            </p>
          ) : filteredPartyCheques.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted-foreground">No party cheques match your search.</p>
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Cheque #</th>
                  <th className="py-2 px-3 font-medium">Cheque Date</th>
                  <th className="py-2 px-3 font-medium">Customer (Drawer)</th>
                  <th className="py-2 px-3 font-medium">Bank / Branch</th>
                  <th className="py-2 px-3 text-right font-medium">Amount</th>
                  {canManage ? <th className="py-2 pl-3 text-right font-medium">Action</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredPartyCheques.map((pc) => (
                  <tr key={pc.key} className="hover:bg-muted/30">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-1.5 font-mono text-xs font-semibold">
                        <span>#{pc.chequeNo}</span>
                        {pc.isPostDated ? <Badge tone="warning">PDC</Badge> : null}
                      </div>
                      {pc.referenceNo || pc.invoiceNo ? (
                        <div className="text-[11px] text-muted-foreground">
                          {pc.referenceNo ?? ''}
                          {pc.invoiceNo ? ` · Inv ${pc.invoiceNo}` : ''}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <div className="font-medium">{formatDate(pc.chequeDate)}</div>
                      <div className="text-[11px] text-muted-foreground">Recd {formatDate(pc.receivedDate)}</div>
                    </td>
                    <td className="py-2.5 px-3 text-xs">
                      <div className="font-medium text-foreground">{pc.drawerName}</div>
                      {pc.drawerCode ? <div className="font-mono text-[11px] text-muted-foreground">{pc.drawerCode}</div> : null}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-muted-foreground">
                      {pc.bankName ?? '—'}
                      {pc.bankBranch ? ` · ${pc.bankBranch}` : ''}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                      {pc.currency} {formatDecimal(pc.amount)}
                    </td>
                    {canManage ? (
                      <td className="py-2.5 pl-3 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openRecordDialog('', pc)}
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" /> Pay Vendor
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      {/* Vendor Balances Breakdown */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Vendor Balances</CardTitle>
            <CardDescription>
              Opening balance plus open invoice balances for each vendor, with grand totals.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              aria-label="Search vendor balances"
              className="w-56"
              placeholder="Search vendor name or #..."
              value={balanceSearch}
              onChange={(e) => setBalanceSearch(e.target.value)}
            />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={onlyWithBalance}
                onChange={(e) => setOnlyWithBalance(e.target.checked)}
              />
              Non-zero only
            </label>
          </div>
        </CardHeader>
        <div className="overflow-x-auto px-5 pb-5">
          {balancesQuery.isLoading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Loading vendor balances...</p>
          ) : balancesQuery.error ? (
            <div className="flex items-center justify-between rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              <span>{errorMessage(balancesQuery.error)}</span>
              <Button variant="secondary" size="sm" onClick={() => void balancesQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : filteredVendorBalances.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No vendors match the current filter.</p>
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Vendor</th>
                  <th className="py-2 px-3 text-right font-medium">Opening Balance</th>
                  <th className="py-2 px-3 text-right font-medium">Open Invoices</th>
                  <th className="py-2 px-3 text-right font-medium">Total Balance</th>
                  {canManage ? <th className="py-2 pl-3 text-right font-medium">Action</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredVendorBalances.map((row) => (
                  <tr key={row.supplierId} className="hover:bg-muted/30">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">{row.supplierNo}</span>
                        <span className="font-medium">{row.name}</span>
                        {row.status !== 'active' ? <StatusBadge status={row.status} /> : null}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <div>
                        {row.currency} {formatDecimal(row.openingBalance)}
                      </div>
                      {row.openingBalanceDate ? (
                        <div className="text-[11px] text-muted-foreground">{formatDate(row.openingBalanceDate)}</div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <div>
                        {row.currency} {formatDecimal(row.openInvoicesBalance)}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {row.openInvoiceCount} invoice{row.openInvoiceCount === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                      {row.currency} {formatDecimal(row.totalBalance)}
                    </td>
                    {canManage ? (
                      <td className="py-2.5 pl-3 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={row.openInvoiceCount === 0}
                          onClick={() => openRecordDialog(row.supplierId)}
                        >
                          <CreditCard className="h-3.5 w-3.5" aria-hidden="true" /> Pay
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {displayedTotals.map((t) => (
                  <tr key={t.currency} className="border-t-2 border-border bg-muted/40 font-semibold">
                    <td className="py-2.5 pr-3">
                      {displayedTotals.length > 1 ? `Total (${t.currency})` : 'Total Balance'}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        ({t.supplierCount} vendor{t.supplierCount === 1 ? '' : 's'})
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {t.currency} {formatDecimal(t.openingBalance)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <div>
                        {t.currency} {formatDecimal(t.openInvoicesBalance)}
                      </div>
                      <div className="text-[11px] font-normal text-muted-foreground">
                        {t.openInvoiceCount} invoice{t.openInvoiceCount === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {t.currency} {formatDecimal(t.totalBalance)}
                    </td>
                    {canManage ? <td className="py-2.5 pl-3" /> : null}
                  </tr>
                ))}
              </tfoot>
            </table>
          )}
        </div>
      </Card>

      {/* Supplier Payments Table */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Supplier Payments (Accounts Payable)</CardTitle>
            <CardDescription>Record and update supplier payments with cheque numbers, dates, bank details, and live invoice balances.</CardDescription>
          </div>
          {canManage ? (
            <Button onClick={() => openRecordDialog('')}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Record payment
            </Button>
          ) : null}
        </CardHeader>
        <div className="space-y-3 px-5 pb-5">
          <div className="flex flex-wrap gap-2">
            <Input
              aria-label="Search payments"
              className="w-56"
              placeholder="Search payment #, cheque #, bank..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            />
            <Select
              aria-label="Filter payments by vendor"
              className="w-48"
              value={vendorFilter}
              onChange={(e) => {
                setVendorFilter(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All vendors</option>
              {vendorBalances.map((s) => (
                <option key={s.supplierId} value={s.supplierId}>
                  {s.supplierNo} — {s.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter payments by status"
              className="w-36"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {PAYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter payments by method"
              className="w-40"
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All methods</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {humanize(m)}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by cheque status"
              className="w-40"
              value={chequeStatusFilter}
              onChange={(e) => {
                setChequeStatusFilter(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All cheque statuses</option>
              {CHEQUE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  Cheque: {humanize(s)}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by cheque source"
              className="w-40"
              value={chequeSourceFilter}
              onChange={(e) => {
                setChequeSourceFilter(e.target.value);
                setQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All cheque types</option>
              {CHEQUE_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {s === 'own' ? 'Own Cheque' : 'Party Cheque'}
                </option>
              ))}
            </Select>
          </div>
          <DataTable<SupplierPayment>
            caption="Supplier payments"
            columns={columns}
            rows={paymentsList.data?.data ?? []}
            rowKey={(p) => p.id}
            meta={paymentsList.data?.meta}
            query={query}
            onQueryChange={(patch) => setQuery((q) => ({ ...q, ...patch }))}
            loading={paymentsList.isLoading}
            error={paymentsList.error}
            onRetry={() => void paymentsList.refetch()}
            emptyTitle="No supplier payments"
            emptyDescription="Record a payment against an approved supplier invoice to track purchase settlements."
          />
        </div>
      </Card>

      {/* Record Supplier Payment Dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl" title="Record Supplier Payment" description="Select a vendor to view their balance and settle an approved or partially paid invoice.">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createPayment.mutate();
            }}
          >
            <FormError message={formError} />
            <Field label="Vendor / Supplier" htmlFor="spay-vendor" required>
              <Select id="spay-vendor" required value={vendorId} onChange={(e) => handleVendorChange(e.target.value)}>
                <option value="">Select vendor...</option>
                {vendorBalances.map((s) => (
                  <option key={s.supplierId} value={s.supplierId}>
                    {s.supplierNo} — {s.name} (Total: {s.currency} {formatDecimal(s.totalBalance)} · {s.openInvoiceCount} open)
                  </option>
                ))}
              </Select>
            </Field>
            {selectedVendor ? (
              <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    Opening balance{selectedVendor.openingBalanceDate ? ` (${formatDate(selectedVendor.openingBalanceDate)})` : ''}:
                  </span>
                  <span className="font-mono tabular-nums">
                    {selectedVendor.currency} {formatDecimal(selectedVendor.openingBalance)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    Open invoices ({selectedVendor.openInvoiceCount}):
                  </span>
                  <span className="font-mono tabular-nums">
                    {selectedVendor.currency} {formatDecimal(selectedVendor.openInvoicesBalance)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-border pt-1 font-medium">
                  <span>Vendor total balance:</span>
                  <span className="font-mono tabular-nums">
                    {selectedVendor.currency} {formatDecimal(selectedVendor.totalBalance)}
                  </span>
                </div>
              </div>
            ) : null}
            <Field label="Supplier invoice" htmlFor="spay-invoice" required>
              <Select
                id="spay-invoice"
                required
                disabled={!vendorId || vendorOpenInvoices.length === 0}
                value={invoiceId}
                onChange={(e) => handleInvoiceChange(e.target.value)}
              >
                <option value="">
                  {!vendorId
                    ? 'Select a vendor first...'
                    : vendorOpenInvoices.length === 0
                      ? 'No open invoices for this vendor'
                      : `Select invoice for ${selectedVendor?.name ?? 'vendor'}...`}
                </option>
                {vendorOpenInvoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNo} ({inv.supplierRef}) — Balance: {inv.currency} {formatDecimal(inv.balanceDue)}
                  </option>
                ))}
              </Select>
            </Field>
            {selectedInvoice ? (
              <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Invoice total:</span>
                  <span className="font-mono">
                    {selectedInvoice.currency} {formatDecimal(selectedInvoice.totalAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Already paid:</span>
                  <span className="font-mono">
                    {selectedInvoice.currency} {formatDecimal(selectedInvoice.paidAmount)}
                  </span>
                </div>
                <div className="flex justify-between font-medium">
                  <span>Remaining invoice balance:</span>
                  <span className="font-mono">
                    {selectedInvoice.currency} {formatDecimal(selectedInvoice.balanceDue)}
                  </span>
                </div>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              {method === 'cheque' ? (
                <Field label="Total cheque amount" htmlFor="spay-amount">
                  <Input
                    id="spay-amount"
                    readOnly
                    className="bg-muted/40 font-mono"
                    value={sumChequeDrafts(cheques).toFixed(2)}
                  />
                </Field>
              ) : (
                <Field label="Amount" htmlFor="spay-amount" required>
                  <Input id="spay-amount" required placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </Field>
              )}
              <Field label="Payment date" htmlFor="spay-date" required>
                <Input id="spay-date" type="date" required value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
              </Field>
              <Field label="Payment method" htmlFor="spay-method" required>
                <Select
                  id="spay-method"
                  required
                  value={method}
                  onChange={(e) => {
                    const next = e.target.value as PaymentMethod;
                    setMethod(next);
                    if (next === 'cheque' && cheques.length === 1 && !cheques[0]!.amount) {
                      setCheques([makeChequeDraft({ amount: amount || selectedInvoice?.balanceDue || '', chequeDate: paymentDate })]);
                    }
                  }}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {humanize(m)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reference" htmlFor="spay-ref">
                <Input id="spay-ref" placeholder="Voucher / transfer ref" value={reference} onChange={(e) => setReference(e.target.value)} />
              </Field>
            </div>
            {method === 'cheque' ? (
              <ChequeListEditor
                idPrefix="spay"
                cheques={cheques}
                onChange={setCheques}
                direction="payable"
                currency={selectedInvoice?.currency}
                maxBalance={selectedInvoice ? Number(selectedInvoice.balanceDue) : null}
                defaultDate={paymentDate}
                enablePartyCheques
                partyCheques={availablePartyCheques}
              />
            ) : (
              <PaymentInstrumentFields
                idPrefix="spay"
                method={method}
                value={instrument}
                onChange={setInstrument}
                direction="payable"
              />
            )}
            <Field label="Notes" htmlFor="spay-notes">
              <Textarea id="spay-notes" rows={2} placeholder="Optional payment notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!vendorId || !invoiceId} loading={createPayment.isPending}>
                <CreditCard className="h-4 w-4" aria-hidden="true" /> Record payment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Supplier Payment Dialog */}
      <Dialog open={Boolean(editTarget)} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent
          className="max-w-xl"
          title={editTarget ? `Update Payment — ${editTarget.paymentNo}` : 'Update Payment'}
          description={
            editTarget
              ? `${editTarget.supplier.name} · Invoice ${editTarget.invoice.invoiceNo} (${editTarget.currency} ${formatDecimal(editTarget.invoice.totalAmount)})`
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
            {editTarget?.chequeSource === 'party' ? (
              <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/[0.04] p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <ArrowRightLeft className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span>Endorsed Party Cheque #{editTarget.chequeNo}</span>
                    <Badge tone="info">Party</Badge>
                  </div>
                  <span className="font-mono font-semibold">
                    {editTarget.currency} {formatDecimal(editTarget.amount)}
                  </span>
                </div>
                <div className="text-muted-foreground">
                  Customer: <strong className="font-medium text-foreground">{editTarget.partyDrawerName ?? 'Customer'}</strong>
                  {editTarget.bankName ? ` · ${editTarget.bankName}` : ''}
                  {editTarget.bankBranch ? ` (${editTarget.bankBranch})` : ''}
                  {editTarget.chequeDate ? ` · Due ${formatDate(editTarget.chequeDate)}` : ''}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Physical party cheque details are locked. Void this payment to release the customer cheque back to in-hand status.
                </p>
                <div className="grid gap-3 sm:grid-cols-3 pt-1">
                  <Field label="Payment date" htmlFor="espay-date" required>
                    <Input id="espay-date" type="date" required value={editDate} onChange={(e) => setEditDate(e.target.value)} />
                  </Field>
                  <Field label="Cheque status" htmlFor="espay-party-status" required>
                    <Select
                      id="espay-party-status"
                      required
                      value={editInstrument.chequeStatus || 'endorsed'}
                      onChange={(e) =>
                        setEditInstrument({ ...editInstrument, chequeStatus: e.target.value as ChequeStatus })
                      }
                    >
                      <option value="endorsed">Endorsed</option>
                      <option value="cleared">Cleared</option>
                      <option value="bounced">Bounced</option>
                    </Select>
                  </Field>
                  <Field label="Reference" htmlFor="espay-ref">
                    <Input id="espay-ref" placeholder="Voucher / ref" value={editRef} onChange={(e) => setEditRef(e.target.value)} />
                  </Field>
                </div>
              </div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Amount" htmlFor="espay-amount" required>
                    <Input id="espay-amount" required placeholder="0.00" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} />
                  </Field>
                  <Field label="Payment date" htmlFor="espay-date" required>
                    <Input id="espay-date" type="date" required value={editDate} onChange={(e) => setEditDate(e.target.value)} />
                  </Field>
                  <Field label="Payment method" htmlFor="espay-method" required>
                    <Select id="espay-method" required value={editMethod} onChange={(e) => setEditMethod(e.target.value as PaymentMethod)}>
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {humanize(m)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Reference" htmlFor="espay-ref">
                    <Input id="espay-ref" placeholder="Voucher / transfer ref" value={editRef} onChange={(e) => setEditRef(e.target.value)} />
                  </Field>
                </div>
                <PaymentInstrumentFields
                  idPrefix="espay"
                  method={editMethod}
                  value={editInstrument}
                  onChange={setEditInstrument}
                  direction="payable"
                />
              </>
            )}
            <Field label="Notes" htmlFor="espay-notes">
              <Textarea id="espay-notes" rows={2} placeholder="Optional payment notes" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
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
    </div>
  );
}
