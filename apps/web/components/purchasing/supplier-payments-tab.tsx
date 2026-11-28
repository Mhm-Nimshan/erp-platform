'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CreditCard, Pencil, Plus } from 'lucide-react';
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
import { Card, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import {
  CHEQUE_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type PaymentMethod,
  type SupplierInvoice,
  type SupplierPayment,
} from './types';

export function SupplierPaymentsTab() {
  const { can } = useSession();
  const canManage = can('procurement.invoices.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-paymentDate' });
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [methodFilter, setMethodFilter] = React.useState('');
  const [chequeStatusFilter, setChequeStatusFilter] = React.useState('');

  // --- Record payment dialog state ---
  const [open, setOpen] = React.useState(false);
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
    queryKey: ['procurement', 'payments', query, search, statusFilter, methodFilter, chequeStatusFilter],
    queryFn: () =>
      apiRequest<SupplierPayment[], PageMeta>('/procurement/payments', {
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

  const selectedInvoice = React.useMemo(
    () => (openInvoices.data ?? []).find((inv) => inv.id === invoiceId) ?? null,
    [openInvoices.data, invoiceId],
  );

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['procurement'] });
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

  const handleInvoiceChange = (id: string) => {
    setInvoiceId(id);
    const inv = (openInvoices.data ?? []).find((x) => x.id === id);
    if (inv) {
      setAmount(inv.balanceDue);
      setCheques([makeChequeDraft({ amount: inv.balanceDue, chequeDate: paymentDate })]);
    }
  };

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

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Supplier Payments (Accounts Payable)</CardTitle>
            <CardDescription>Record and update supplier payments with cheque numbers, dates, bank details, and live invoice balances.</CardDescription>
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
                setCheques([makeChequeDraft({ amount: selectedInvoice?.balanceDue ?? '', chequeDate: today })]);
                setNotes('');
                setOpen(true);
              }}
            >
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
        <DialogContent className="max-w-xl" title="Record Supplier Payment" description="Settle an approved or partially paid supplier invoice.">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createPayment.mutate();
            }}
          >
            <FormError message={formError} />
            <Field label="Supplier invoice" htmlFor="spay-invoice" required>
              <Select id="spay-invoice" required value={invoiceId} onChange={(e) => handleInvoiceChange(e.target.value)}>
                <option value="">Select approved invoice...</option>
                {(openInvoices.data ?? []).map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNo} — {inv.supplier.name} (Balance: {inv.currency} {formatDecimal(inv.balanceDue)})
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
                  <span>Remaining balance:</span>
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
              <Button type="submit" loading={createPayment.isPending}>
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
