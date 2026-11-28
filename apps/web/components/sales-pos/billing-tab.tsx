'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, FileCheck2, FileMinus2, Plus, XCircle } from 'lucide-react';
import * as React from 'react';
import type { CrmCustomerBrief } from '@/components/crm/types';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import {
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
import { Badge, Card, CardContent, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import {
  SALES_PAYMENT_METHODS,
  type InventoryWarehouse,
  type SalesCreditNote,
  type SalesDelivery,
  type SalesInvoice,
  type SalesOrder,
  type SalesPayment,
  type SalesPaymentMethod,
} from './types';

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function CreateInvoiceDialog({
  open,
  onOpenChange,
  orders,
  customers,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  orders: SalesOrder[];
  customers: CrmCustomerBrief[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = React.useState<'order' | 'standalone'>('order');
  const [salesOrderId, setSalesOrderId] = React.useState('');
  const [customerId, setCustomerId] = React.useState('');
  const [invoiceDate, setInvoiceDate] = React.useState(todayIso());
  const [dueDate, setDueDate] = React.useState(addDaysIso(30));
  const [currency, setCurrency] = React.useState('LKR');
  const [lines, setLines] = React.useState<{ key: string; description: string; qty: string; unitPrice: string; taxRate: string }[]>([
    { key: 'inv-1', description: '', qty: '1', unitPrice: '0.00', taxRate: '0' },
  ]);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const invoiceableOrders = orders.filter((o) => o.status !== 'draft' && o.status !== 'cancelled');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'order' && !salesOrderId) {
      setError('Select a confirmed or delivered sales order.');
      return;
    }
    if (mode === 'standalone') {
      const validLines = lines.filter((l) => l.description.trim() && Number(l.qty) > 0);
      if (!customerId || validLines.length === 0) {
        setError('Customer and at least one invoice line are required.');
        return;
      }
    }
    setSubmitting(true);
    try {
      if (mode === 'order') {
        await api.post('/sales/invoices', {
          salesOrderId,
          invoiceDate,
          dueDate,
        });
      } else {
        await api.post('/sales/invoices', {
          customerId,
          invoiceDate,
          dueDate,
          currency: currency.trim().toUpperCase() || 'LKR',
          lines: lines
            .filter((l) => l.description.trim() && Number(l.qty) > 0)
            .map((l) => ({
              description: l.description.trim(),
              qty: l.qty.trim(),
              unitPrice: l.unitPrice.trim() || '0.00',
              ...(Number(l.taxRate) > 0 ? { taxRate: l.taxRate.trim() } : {}),
            })),
        });
      }
      toast.success('Sales invoice created (draft)');
      await qc.invalidateQueries({ queryKey: ['sales'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New sales invoice" description="Generate from a sales order or create a standalone B2B invoice." className="max-w-xl">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="flex gap-2">
            <Button type="button" size="sm" variant={mode === 'order' ? 'default' : 'secondary'} onClick={() => setMode('order')}>
              From Sales Order
            </Button>
            <Button type="button" size="sm" variant={mode === 'standalone' ? 'default' : 'secondary'} onClick={() => setMode('standalone')}>
              Standalone Invoice
            </Button>
          </div>

          {mode === 'order' ? (
            <Field label="Sales order" htmlFor="inv-so" required>
              <Select id="inv-so" value={salesOrderId} onChange={(e) => setSalesOrderId(e.target.value)} required>
                <option value="">Select confirmed/delivered order...</option>
                {invoiceableOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNo} — {formatDecimal(o.totalAmount)} {o.currency} ({o.status})
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Customer" htmlFor="inv-cust" required>
                <Select id="inv-cust" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
                  <option value="">Select active customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.customerCode} — {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Currency" htmlFor="inv-cur" required>
                <Input id="inv-cur" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} required />
              </Field>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Invoice date" htmlFor="inv-date" required>
              <Input id="inv-date" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} required />
            </Field>
            <Field label="Due date" htmlFor="inv-due" required>
              <Input id="inv-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
            </Field>
          </div>

          {mode === 'standalone' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Lines</p>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setLines((cur) => [...cur, { key: `inv-${Date.now()}-${cur.length}`, description: '', qty: '1', unitPrice: '0.00', taxRate: '0' }])
                  }
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add line
                </Button>
              </div>
              {lines.map((l) => (
                <div key={l.key} className="grid grid-cols-[1fr_4.5rem_5.5rem_4.5rem_auto] gap-1.5">
                  <Input
                    placeholder="Description *"
                    className="h-8 text-xs"
                    value={l.description}
                    onChange={(e) => setLines((cur) => cur.map((x) => (x.key === l.key ? { ...x, description: e.target.value } : x)))}
                  />
                  <Input
                    placeholder="Qty"
                    className="h-8 font-mono text-xs"
                    value={l.qty}
                    onChange={(e) => setLines((cur) => cur.map((x) => (x.key === l.key ? { ...x, qty: e.target.value } : x)))}
                  />
                  <Input
                    placeholder="Price"
                    className="h-8 font-mono text-xs"
                    value={l.unitPrice}
                    onChange={(e) => setLines((cur) => cur.map((x) => (x.key === l.key ? { ...x, unitPrice: e.target.value } : x)))}
                  />
                  <Input
                    placeholder="Tax%"
                    className="h-8 font-mono text-xs"
                    value={l.taxRate}
                    onChange={(e) => setLines((cur) => cur.map((x) => (x.key === l.key ? { ...x, taxRate: e.target.value } : x)))}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 w-8 p-0"
                    disabled={lines.length <= 1}
                    onClick={() => setLines((cur) => cur.filter((x) => x.key !== l.key))}
                  >
                    ×
                  </Button>
                </div>
              ))}
            </div>
          ) : null}

          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create draft invoice
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateCreditNoteDialog({
  invoice,
  warehouses,
  open,
  onOpenChange,
}: {
  invoice: SalesInvoice;
  warehouses: InventoryWarehouse[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [creditDate, setCreditDate] = React.useState(todayIso());
  const [reason, setReason] = React.useState('');
  const [restock, setRestock] = React.useState(false);
  const [warehouseId, setWarehouseId] = React.useState(warehouses[0]?.id ?? '');
  const [qtys, setQtys] = React.useState<Record<string, string>>(
    Object.fromEntries(invoice.lines.map((l) => [l.id, formatDecimal(l.qty)])),
  );
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const lines = invoice.lines
      .filter((l) => Number(qtys[l.id] ?? 0) > 0)
      .map((l) => ({
        ...(l.variantId ? { variantId: l.variantId } : {}),
        description: l.description,
        qty: (qtys[l.id] ?? '0').trim(),
        unitPrice: formatDecimal(l.unitPrice),
        ...(Number(l.taxRate) > 0 ? { taxRate: formatDecimal(l.taxRate) } : {}),
      }));
    if (reason.trim().length < 2 || lines.length === 0) {
      setError('Enter a reason (min 2 chars) and at least one credit line qty > 0.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/sales/credit-notes', {
        invoiceId: invoice.id,
        creditDate,
        reason: reason.trim(),
        restock,
        ...(restock && warehouseId ? { warehouseId } : {}),
        lines,
      });
      toast.success(`Credit note issued for ${invoice.invoiceNo}`);
      await qc.invalidateQueries({ queryKey: ['sales'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Issue credit note — ${invoice.invoiceNo}`} description="Reverse billed amount and optionally restock returned goods.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Credit date" htmlFor="cn-date" required>
              <Input id="cn-date" type="date" value={creditDate} onChange={(e) => setCreditDate(e.target.value)} required />
            </Field>
            <Field label="Reason" htmlFor="cn-reason" required>
              <Input id="cn-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Return / price adjustment" required />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={restock} onChange={(e) => setRestock(e.target.checked)} />
            Restock returned items into warehouse
          </label>
          {restock ? (
            <Field label="Restock warehouse" htmlFor="cn-wh" required>
              <Select id="cn-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required>
                <option value="">Select warehouse...</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Lines to credit</p>
            {invoice.lines.map((l) => (
              <div key={l.id} className="grid grid-cols-[1fr_6rem] items-center gap-2 rounded border border-border p-2 text-xs">
                <div>
                  <p className="font-medium">{l.description}</p>
                  <p className="text-muted-foreground">
                    Billed {formatDecimal(l.qty)} @ {formatDecimal(l.unitPrice)}
                  </p>
                </div>
                <Input
                  aria-label="Credit qty"
                  className="h-8 font-mono text-xs"
                  value={qtys[l.id] ?? '0'}
                  onChange={(e) => setQtys((cur) => ({ ...cur, [l.id]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Issue credit note
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BillingTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canView = can('sales.view');
  const canInvoicesManage = can('sales.invoices.manage');
  const canCustomers = can('crm.customers.view');
  const canInventory = can('inventory.view');

  const [delQuery, setDelQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [invQuery, setInvQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [invQ, setInvQ] = React.useState('');
  const [invStatus, setInvStatus] = React.useState('');
  const [cnQuery, setCnQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });

  const [createInvOpen, setCreateInvOpen] = React.useState(false);
  const [creditNoteInvoice, setCreditNoteInvoice] = React.useState<SalesInvoice | null>(null);
  const [payInv, setPayInv] = React.useState<SalesInvoice | null>(null);
  const [payAmount, setPayAmount] = React.useState('');
  const [payDate, setPayDate] = React.useState(todayIso());
  const [payMethod, setPayMethod] = React.useState<SalesPaymentMethod>('bank_transfer');
  const [payRef, setPayRef] = React.useState('');
  const [payInstrument, setPayInstrument] = React.useState<PaymentInstrumentValue>(() => emptyPaymentInstrument());
  const [payCheques, setPayCheques] = React.useState<ChequeDraft[]>(() => [makeChequeDraft()]);
  const [payNotes, setPayNotes] = React.useState('');
  const [payError, setPayError] = React.useState<string | null>(null);

  const recordReceipt = useMutation({
    mutationFn: () => {
      if (!payInv) throw new Error('No invoice selected');
      return api.post<SalesPayment & { count?: number }>('/sales/payments', {
        salesInvoiceId: payInv.id,
        ...(payMethod === 'cheque'
          ? { cheques: toChequesPayload(payCheques) }
          : {
              amount: payAmount.trim(),
              bankAccountId: payInstrument.bankAccountId || undefined,
              bankName: payInstrument.bankName.trim() || undefined,
              bankBranch: payInstrument.bankBranch.trim() || undefined,
            }),
        paymentDate: payDate || undefined,
        method: payMethod,
        reference: payRef.trim() || undefined,
        notes: payNotes.trim() || undefined,
      });
    },
    onSuccess: async (res) => {
      const count = res.data.count ?? 1;
      toast.success(count > 1 ? `${count} cheque receipts recorded` : `Receipt ${res.data.paymentNo} recorded`);
      setPayInv(null);
      setPayError(null);
      setPayRef('');
      setPayInstrument(emptyPaymentInstrument());
      setPayCheques([makeChequeDraft()]);
      setPayNotes('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['sales'] }),
        qc.invalidateQueries({ queryKey: ['finance'] }),
      ]);
    },
    onError: (err) => setPayError(errorMessage(err)),
  });

  const customers = useQuery({
    queryKey: ['sales', 'customers', 'active'],
    enabled: canCustomers && canInvoicesManage,
    queryFn: async () => (await listOf<CrmCustomerBrief>('/crm/customers', { status: 'active', pageSize: 100 })).items,
  });

  const orders = useQuery({
    queryKey: ['sales', 'orders', 'for-invoicing'],
    enabled: canView && canInvoicesManage,
    queryFn: async () => (await listOf<SalesOrder>('/sales/orders', { pageSize: 100 })).items,
  });

  const warehouses = useQuery({
    queryKey: ['inventory', 'warehouses', 'active'],
    enabled: canInventory && canInvoicesManage,
    queryFn: async () => (await listOf<InventoryWarehouse>('/inventory/warehouses', { pageSize: 100 })).items,
  });

  const deliveries = useQuery({
    queryKey: ['sales', 'deliveries', delQuery],
    enabled: canView,
    queryFn: () =>
      apiRequest<SalesDelivery[], PageMeta>('/sales/deliveries', {
        query: { page: delQuery.page, pageSize: delQuery.pageSize, sort: delQuery.sort },
      }),
    placeholderData: (p) => p,
  });

  const invoices = useQuery({
    queryKey: ['sales', 'invoices', invQuery, invQ, invStatus],
    enabled: canView,
    queryFn: () =>
      apiRequest<SalesInvoice[], PageMeta>('/sales/invoices', {
        query: {
          page: invQuery.page,
          pageSize: invQuery.pageSize,
          sort: invQuery.sort,
          q: invQ || undefined,
          status: invStatus || undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  const creditNotes = useQuery({
    queryKey: ['sales', 'credit-notes', cnQuery],
    enabled: canView,
    queryFn: () =>
      apiRequest<SalesCreditNote[], PageMeta>('/sales/credit-notes', {
        query: { page: cnQuery.page, pageSize: cnQuery.pageSize, sort: cnQuery.sort },
      }),
    placeholderData: (p) => p,
  });

  const handleInvoiceAction = async (inv: SalesInvoice, action: 'issue' | 'void') => {
    try {
      await api.post(`/sales/invoices/${inv.id}/${action}`, { version: inv.version });
      toast.success(`Invoice ${inv.invoiceNo} ${action === 'issue' ? 'issued' : 'voided'}`);
      await qc.invalidateQueries({ queryKey: ['sales'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const delColumns: Column<SalesDelivery>[] = [
    { key: 'deliveryNo', header: 'Delivery #', sortKey: 'deliveryNo', cell: (d) => <span className="font-mono text-xs font-medium">{d.deliveryNo}</span> },
    { key: 'date', header: 'Delivery date', sortKey: 'deliveryDate', cell: (d) => <span className="text-xs">{formatDate(d.deliveryDate)}</span> },
    { key: 'order', header: 'Sales order', cell: (d) => <span className="font-mono text-xs">{d.salesOrderId.slice(0, 8)}...</span> },
    { key: 'lines', header: 'Lines', cell: (d) => <span className="text-xs">{d.lines.length} line(s)</span> },
    { key: 'status', header: 'Status', cell: (d) => <StatusBadge status={d.status} /> },
  ];

  const invColumns: Column<SalesInvoice>[] = [
    { key: 'invoiceNo', header: 'Invoice #', sortKey: 'invoiceNo', cell: (i) => <span className="font-mono text-xs font-medium">{i.invoiceNo}</span> },
    {
      key: 'dates',
      header: 'Invoice / Due',
      sortKey: 'invoiceDate',
      cell: (i) => (
        <span className="text-xs">
          {formatDate(i.invoiceDate)} → {formatDate(i.dueDate)}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Total / Paid / Balance',
      sortKey: 'totalAmount',
      className: 'text-right',
      cell: (i) => {
        const bal = i.balanceDue ?? Math.max(0, Number(i.totalAmount) - Number(i.paidAmount)).toFixed(2);
        return (
          <div className="font-mono text-xs">
            <p className="font-semibold">
              {formatDecimal(i.totalAmount)} {i.currency}
            </p>
            <p className="text-muted-foreground">
              Paid {formatDecimal(i.paidAmount)} · Bal {formatDecimal(bal)}
            </p>
          </div>
        );
      },
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (i) => <StatusBadge status={i.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (i) => (
        <div className="flex justify-end gap-1">
          {canInvoicesManage && i.status === 'draft' ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => void handleInvoiceAction(i, 'issue')}>
                <FileCheck2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                Issue
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void handleInvoiceAction(i, 'void')} title="Void draft">
                <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
              </Button>
            </>
          ) : null}
          {canInvoicesManage && (i.status === 'issued' || i.status === 'partially_paid') ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                const bal = i.balanceDue ?? Math.max(0, Number(i.totalAmount) - Number(i.paidAmount)).toFixed(2);
                const today = todayIso();
                setPayInv(i);
                setPayAmount(bal);
                setPayDate(today);
                setPayMethod('bank_transfer');
                setPayRef('');
                setPayInstrument(emptyPaymentInstrument(today));
                setPayCheques([makeChequeDraft({ amount: bal, chequeDate: today })]);
                setPayNotes('');
                setPayError(null);
              }}
            >
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
              Receive
            </Button>
          ) : null}
          {canInvoicesManage && ['issued', 'partially_paid', 'paid'].includes(i.status) ? (
            <Button size="sm" variant="ghost" onClick={() => setCreditNoteInvoice(i)}>
              <FileMinus2 className="h-3.5 w-3.5" aria-hidden="true" />
              Credit note
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const cnColumns: Column<SalesCreditNote>[] = [
    { key: 'creditNo', header: 'Credit #', sortKey: 'creditNo', cell: (c) => <span className="font-mono text-xs font-medium">{c.creditNo}</span> },
    { key: 'date', header: 'Date', sortKey: 'creditDate', cell: (c) => <span className="text-xs">{formatDate(c.creditDate)}</span> },
    { key: 'reason', header: 'Reason', cell: (c) => <span className="text-xs">{c.reason}</span> },
    {
      key: 'restock',
      header: 'Restock',
      cell: (c) => <Badge tone={c.restock ? 'info' : 'neutral'}>{c.restock ? 'Restocked' : 'Financial only'}</Badge>,
    },
    {
      key: 'total',
      header: 'Amount',
      sortKey: 'totalAmount',
      className: 'text-right',
      cell: (c) => <span className="font-mono text-xs font-semibold">{formatDecimal(c.totalAmount)}</span>,
    },
  ];

  if (!canView) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">You do not have permission to view deliveries, invoices, or credit notes.</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Deliveries */}
      <Card>
        <CardHeader>
          <CardTitle>Sales Deliveries</CardTitle>
        </CardHeader>
        <DataTable
          caption="Sales Deliveries"
          columns={delColumns}
          rows={deliveries.data?.data}
          meta={deliveries.data?.meta}
          query={delQuery}
          onQueryChange={(patch) => setDelQuery((p) => ({ ...p, ...patch }))}
          loading={deliveries.isFetching}
          error={deliveries.error}
          onRetry={() => void deliveries.refetch()}
          rowKey={(d) => d.id}
          emptyTitle="No deliveries posted"
          emptyDescription="Deliveries are posted from confirmed Sales Orders."
        />
      </Card>

      {/* Invoices */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Sales Invoices</CardTitle>
          {canInvoicesManage ? (
            <Button size="sm" onClick={() => setCreateInvOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New invoice
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchBox
            value={invQ}
            onChange={(v) => {
              setInvQ(v);
              setInvQuery((p) => ({ ...p, page: 1 }));
            }}
            placeholder="Search invoice number..."
            label="Search invoices"
          />
          <Select
            aria-label="Filter invoices by status"
            className="sm:w-44"
            value={invStatus}
            onChange={(e) => {
              setInvStatus(e.target.value);
              setInvQuery((p) => ({ ...p, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="issued">Issued</option>
            <option value="partially_paid">Partially paid</option>
            <option value="paid">Paid</option>
            <option value="voided">Voided</option>
          </Select>
        </div>
        <DataTable
          caption="Sales Invoices"
          columns={invColumns}
          rows={invoices.data?.data}
          meta={invoices.data?.meta}
          query={invQuery}
          onQueryChange={(patch) => setInvQuery((p) => ({ ...p, ...patch }))}
          loading={invoices.isFetching}
          error={invoices.error}
          onRetry={() => void invoices.refetch()}
          rowKey={(i) => i.id}
          emptyTitle="No sales invoices"
        />
      </Card>

      {/* Credit Notes */}
      <Card>
        <CardHeader>
          <CardTitle>Credit Notes</CardTitle>
        </CardHeader>
        <DataTable
          caption="Sales Credit Notes"
          columns={cnColumns}
          rows={creditNotes.data?.data}
          meta={creditNotes.data?.meta}
          query={cnQuery}
          onQueryChange={(patch) => setCnQuery((p) => ({ ...p, ...patch }))}
          loading={creditNotes.isFetching}
          error={creditNotes.error}
          onRetry={() => void creditNotes.refetch()}
          rowKey={(c) => c.id}
          emptyTitle="No credit notes issued"
        />
      </Card>

      {createInvOpen ? (
        <CreateInvoiceDialog
          open
          onOpenChange={setCreateInvOpen}
          orders={orders.data ?? []}
          customers={customers.data ?? []}
        />
      ) : null}

      {creditNoteInvoice ? (
        <CreateCreditNoteDialog
          key={creditNoteInvoice.id}
          invoice={creditNoteInvoice}
          warehouses={warehouses.data ?? []}
          open
          onOpenChange={(o) => !o && setCreditNoteInvoice(null)}
        />
      ) : null}

      {/* Receive Payment Dialog */}
      <Dialog open={Boolean(payInv)} onOpenChange={(o) => !o && setPayInv(null)}>
        <DialogContent
          className="max-w-xl"
          title={payInv ? `Receive Payment — ${payInv.invoiceNo}` : 'Receive Payment'}
          description={
            payInv
              ? `Remaining receivable: ${payInv.currency} ${formatDecimal(payInv.balanceDue ?? Math.max(0, Number(payInv.totalAmount) - Number(payInv.paidAmount)).toFixed(2))}`
              : undefined
          }
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              recordReceipt.mutate();
            }}
          >
            <FormError message={payError} />
            <div className="grid gap-3 sm:grid-cols-2">
              {payMethod === 'cheque' ? (
                <Field label="Total cheque amount" htmlFor="sinv-pay-amount">
                  <Input id="sinv-pay-amount" readOnly className="bg-muted/40 font-mono" value={sumChequeDrafts(payCheques).toFixed(2)} />
                </Field>
              ) : (
                <Field label="Amount received" htmlFor="sinv-pay-amount" required>
                  <Input id="sinv-pay-amount" required placeholder="0.00" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                </Field>
              )}
              <Field label="Receipt date" htmlFor="sinv-pay-date" required>
                <Input id="sinv-pay-date" type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              </Field>
              <Field label="Payment method" htmlFor="sinv-pay-method" required>
                <Select
                  id="sinv-pay-method"
                  required
                  value={payMethod}
                  onChange={(e) => {
                    const next = e.target.value as SalesPaymentMethod;
                    setPayMethod(next);
                    if (next === 'cheque' && payCheques.length === 1 && !payCheques[0]!.amount) {
                      const bal = payInv
                        ? (payInv.balanceDue ?? Math.max(0, Number(payInv.totalAmount) - Number(payInv.paidAmount)).toFixed(2))
                        : payAmount;
                      setPayCheques([makeChequeDraft({ amount: bal, chequeDate: payDate })]);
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
              <Field label="Reference" htmlFor="sinv-pay-ref">
                <Input id="sinv-pay-ref" placeholder="Deposit slip / transfer ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
              </Field>
            </div>
            {payMethod === 'cheque' ? (
              <ChequeListEditor
                idPrefix="sinv-pay"
                cheques={payCheques}
                onChange={setPayCheques}
                direction="receivable"
                currency={payInv?.currency}
                maxBalance={
                  payInv ? Number(payInv.balanceDue ?? Math.max(0, Number(payInv.totalAmount) - Number(payInv.paidAmount))) : null
                }
                defaultDate={payDate}
              />
            ) : (
              <PaymentInstrumentFields
                idPrefix="sinv-pay"
                method={payMethod}
                value={payInstrument}
                onChange={setPayInstrument}
                direction="receivable"
              />
            )}
            <Field label="Notes" htmlFor="sinv-pay-notes">
              <Textarea id="sinv-pay-notes" rows={2} placeholder="Optional receipt remarks" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setPayInv(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={recordReceipt.isPending}>
                <CreditCard className="h-4 w-4" aria-hidden="true" /> Record receipt
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
