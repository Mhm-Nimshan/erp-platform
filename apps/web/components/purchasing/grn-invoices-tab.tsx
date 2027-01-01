'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, CreditCard, Eye, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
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
import { formatProductType, productTypeTone } from '@/components/inventory/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, formatMoney, humanize, todayIso } from '@/lib/utils';
import {
  GRN_STATUSES,
  INVOICE_STATUSES,
  MATCH_STATUSES,
  PAYMENT_METHODS,
  RETURN_STATUSES,
  usePurchaseOrdersLookup,
  useSuppliersLookup,
  useVariantsLookup,
  useWarehousesLookup,
  type GoodsReceivedNote,
  type PaymentMethod,
  type PurchaseReturn,
  type SupplierInvoice,
  type SupplierPayment,
} from './types';

interface GrnLineDraft {
  purchaseOrderLineId: string;
  variantId: string;
  remaining: string;
  qtyReceived: string;
  unitCost: string;
  batchNo: string;
  expiryDate: string;
  include: boolean;
}

interface InvoiceLineDraft {
  purchaseOrderLineId: string;
  variantId: string;
  description: string;
  qty: string;
  unitCost: string;
  taxRate: string;
}

interface ReturnLineDraft {
  variantId: string;
  qty: string;
  unitCost: string;
}

export function GrnInvoicesTab() {
  const { can } = useSession();
  const canManageGrn = can('procurement.grn.manage');
  const canManageInv = can('procurement.invoices.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const purchaseOrders = usePurchaseOrdersLookup();
  const suppliers = useSuppliersLookup();
  const warehouses = useWarehousesLookup();
  const variants = useVariantsLookup();
  const variantMap = React.useMemo(() => new Map((variants.data ?? []).map((v) => [v.id, v])), [variants.data]);
  const warehouseMap = React.useMemo(() => new Map((warehouses.data ?? []).map((w) => [w.id, w])), [warehouses.data]);

  const receivablePos = React.useMemo(
    () => (purchaseOrders.data ?? []).filter((po) => po.status === 'approved' || po.status === 'partially_received'),
    [purchaseOrders.data],
  );

  // --- GRNs state ---
  const [grnQuery, setGrnQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [grnStatus, setGrnStatus] = React.useState('');
  const [grnOpen, setGrnOpen] = React.useState(false);
  const [grnPoId, setGrnPoId] = React.useState('');
  const [grnDate, setGrnDate] = React.useState(todayIso());
  const [grnNotes, setGrnNotes] = React.useState('');
  const [grnLines, setGrnLines] = React.useState<GrnLineDraft[]>([]);
  const [grnError, setGrnError] = React.useState<string | null>(null);

  // --- Invoices state ---
  const [invQuery, setInvQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [invStatus, setInvStatus] = React.useState('');
  const [invMatchFilter, setInvMatchFilter] = React.useState('');
  const [invOpen, setInvOpen] = React.useState(false);
  const [invSupplierId, setInvSupplierId] = React.useState('');
  const [invSupplierRef, setInvSupplierRef] = React.useState('');
  const [invPoId, setInvPoId] = React.useState('');
  const [invGrnId, setInvGrnId] = React.useState('');
  const [invDate, setInvDate] = React.useState(todayIso());
  const [invDueDate, setInvDueDate] = React.useState('');
  const [invCurrency, setInvCurrency] = React.useState('');
  const [invLines, setInvLines] = React.useState<InvoiceLineDraft[]>([
    { purchaseOrderLineId: '', variantId: '', description: '', qty: '1', unitCost: '0', taxRate: '0' },
  ]);
  const [invError, setInvError] = React.useState<string | null>(null);
  const [matchDetailInv, setMatchDetailInv] = React.useState<SupplierInvoice | null>(null);
  const [approveInv, setApproveInv] = React.useState<SupplierInvoice | null>(null);
  const [overrideMismatch, setOverrideMismatch] = React.useState(false);
  const [overrideReason, setOverrideReason] = React.useState('');
  const [payInv, setPayInv] = React.useState<SupplierInvoice | null>(null);
  const [payAmount, setPayAmount] = React.useState('');
  const [payDate, setPayDate] = React.useState(todayIso());
  const [payMethod, setPayMethod] = React.useState<PaymentMethod>('bank_transfer');
  const [payRef, setPayRef] = React.useState('');
  const [payInstrument, setPayInstrument] = React.useState<PaymentInstrumentValue>(() => emptyPaymentInstrument());
  const [payCheques, setPayCheques] = React.useState<ChequeDraft[]>(() => [makeChequeDraft()]);
  const [payNotes, setPayNotes] = React.useState('');
  const [payError, setPayError] = React.useState<string | null>(null);

  // --- Returns state ---
  const [retQuery, setRetQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [retStatus, setRetStatus] = React.useState('');
  const [retOpen, setRetOpen] = React.useState(false);
  const [retSupplierId, setRetSupplierId] = React.useState('');
  const [retWarehouseId, setRetWarehouseId] = React.useState('');
  const [retDate, setRetDate] = React.useState(todayIso());
  const [retReason, setRetReason] = React.useState('');
  const [retLines, setRetLines] = React.useState<ReturnLineDraft[]>([{ variantId: '', qty: '1', unitCost: '0' }]);
  const [retError, setRetError] = React.useState<string | null>(null);

  const grnList = useQuery({
    queryKey: ['procurement', 'grns', grnQuery, grnStatus],
    queryFn: () =>
      apiRequest<GoodsReceivedNote[], PageMeta>('/procurement/grns', {
        query: { page: grnQuery.page, pageSize: grnQuery.pageSize, sort: grnQuery.sort, status: grnStatus || undefined },
      }),
    placeholderData: (prev) => prev,
  });

  const invList = useQuery({
    queryKey: ['procurement', 'invoices', invQuery, invStatus, invMatchFilter],
    queryFn: () =>
      apiRequest<SupplierInvoice[], PageMeta>('/procurement/invoices', {
        query: {
          page: invQuery.page,
          pageSize: invQuery.pageSize,
          sort: invQuery.sort,
          status: invStatus || undefined,
          matchStatus: invMatchFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const invDetailPayments = useQuery({
    queryKey: ['procurement', 'payments', 'by-invoice', matchDetailInv?.id],
    queryFn: () =>
      apiRequest<SupplierPayment[], PageMeta>('/procurement/payments', {
        query: { supplierInvoiceId: matchDetailInv!.id, pageSize: 50, sort: '-paymentDate' },
      }),
    enabled: Boolean(matchDetailInv),
  });

  const retList = useQuery({
    queryKey: ['procurement', 'returns', retQuery, retStatus],
    queryFn: () =>
      apiRequest<PurchaseReturn[], PageMeta>('/procurement/returns', {
        query: { page: retQuery.page, pageSize: retQuery.pageSize, sort: retQuery.sort, status: retStatus || undefined },
      }),
    placeholderData: (prev) => prev,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['procurement'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
    void qc.invalidateQueries({ queryKey: ['manufacturing'] });
  };

  // --- GRN mutations ---
  const createGrn = useMutation({
    mutationFn: () => {
      const selected = grnLines.filter((l) => l.include);
      if (selected.length === 0) throw new Error('Select at least one PO line to receive');
      return api.post<GoodsReceivedNote>('/procurement/grns', {
        purchaseOrderId: grnPoId,
        receivedDate: grnDate || undefined,
        notes: grnNotes.trim() || undefined,
        lines: selected.map((l) => ({
          purchaseOrderLineId: l.purchaseOrderLineId,
          qtyReceived: l.qtyReceived.trim(),
          unitCost: l.unitCost.trim() || undefined,
          batchNo: l.batchNo.trim() || undefined,
          expiryDate: l.expiryDate || undefined,
        })),
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setGrnOpen(false);
      setGrnError(null);
      setGrnPoId('');
      setGrnLines([]);
      setGrnNotes('');
      invalidateAll();
    },
    onError: (err) => setGrnError(errorMessage(err)),
  });

  const grnAction = useMutation({
    mutationFn: ({ id, action, version }: { id: string; action: 'post' | 'cancel'; version: number }) =>
      api.post<GoodsReceivedNote>(`/procurement/grns/${id}/${action}`, { version }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  // --- Invoice mutations ---
  const createInv = useMutation({
    mutationFn: () =>
      api.post<SupplierInvoice>('/procurement/invoices', {
        supplierId: invSupplierId,
        supplierRef: invSupplierRef.trim(),
        purchaseOrderId: invPoId || undefined,
        grnId: invGrnId || undefined,
        invoiceDate: invDate || undefined,
        dueDate: invDueDate || undefined,
        currency: invCurrency.trim() ? invCurrency.trim().toUpperCase() : undefined,
        lines: invLines.map((l) => ({
          purchaseOrderLineId: invPoId && l.purchaseOrderLineId ? l.purchaseOrderLineId : undefined,
          variantId: l.variantId || undefined,
          description: l.description.trim(),
          qty: l.qty.trim(),
          unitCost: l.unitCost.trim(),
          taxRate: l.taxRate.trim() || '0',
        })),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setInvOpen(false);
      setInvError(null);
      setInvSupplierRef('');
      invalidateAll();
    },
    onError: (err) => setInvError(errorMessage(err)),
  });

  const rematchInv = useMutation({
    mutationFn: (id: string) => api.post<SupplierInvoice>(`/procurement/invoices/${id}/rematch`, {}),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const approveInvMut = useMutation({
    mutationFn: () => {
      if (!approveInv) throw new Error('No invoice selected');
      return api.post<SupplierInvoice>(`/procurement/invoices/${approveInv.id}/approve`, {
        version: approveInv.version,
        overrideMismatch: overrideMismatch || undefined,
        overrideReason: overrideReason.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setApproveInv(null);
      setOverrideMismatch(false);
      setOverrideReason('');
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const voidInv = useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post<SupplierInvoice>(`/procurement/invoices/${id}/void`, { version }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const recordPayment = useMutation({
    mutationFn: () => {
      if (!payInv) throw new Error('No invoice selected');
      return api.post<SupplierPayment & { count?: number }>('/procurement/payments', {
        supplierInvoiceId: payInv.id,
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
    onSuccess: (res) => {
      const count = res.data.count ?? 1;
      toast.success(count > 1 ? `${count} cheque payments recorded` : `${res.data.paymentNo} recorded`);
      setPayInv(null);
      setPayError(null);
      setPayRef('');
      setPayInstrument(emptyPaymentInstrument());
      setPayCheques([makeChequeDraft()]);
      setPayNotes('');
      invalidateAll();
    },
    onError: (err) => setPayError(errorMessage(err)),
  });

  // --- Return mutations ---
  const createReturn = useMutation({
    mutationFn: () =>
      api.post<PurchaseReturn>('/procurement/returns', {
        supplierId: retSupplierId,
        warehouseId: retWarehouseId,
        returnDate: retDate || undefined,
        reason: retReason.trim(),
        lines: retLines.map((l) => ({
          variantId: l.variantId,
          qty: l.qty.trim(),
          unitCost: l.unitCost.trim(),
        })),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setRetOpen(false);
      setRetError(null);
      setRetReason('');
      setRetLines([{ variantId: '', qty: '1', unitCost: '0' }]);
      invalidateAll();
    },
    onError: (err) => setRetError(errorMessage(err)),
  });

  const returnAction = useMutation({
    mutationFn: ({ id, action, version }: { id: string; action: 'post' | 'cancel'; version: number }) =>
      api.post<PurchaseReturn>(`/procurement/returns/${id}/${action}`, { version }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const handleGrnPoSelect = (poId: string) => {
    setGrnPoId(poId);
    const po = receivablePos.find((p) => p.id === poId);
    if (!po) {
      setGrnLines([]);
      return;
    }
    setGrnLines(
      po.lines
        .map((l) => {
          const rem = Math.max(0, Number(l.qtyOrdered) - Number(l.qtyReceived));
          return {
            purchaseOrderLineId: l.id,
            variantId: l.variantId,
            remaining: String(rem),
            qtyReceived: String(rem),
            unitCost: l.unitCost,
            batchNo: '',
            expiryDate: '',
            include: rem > 0,
          };
        })
        .filter((l) => Number(l.remaining) > 0),
    );
  };

  const handleInvPoSelect = (poId: string) => {
    setInvPoId(poId);
    setInvGrnId('');
    const po = (purchaseOrders.data ?? []).find((p) => p.id === poId);
    if (!po) return;
    setInvSupplierId(po.supplierId);
    setInvCurrency(po.currency);
    setInvLines(
      po.lines.map((l) => {
        const v = variantMap.get(l.variantId);
        return {
          purchaseOrderLineId: l.id,
          variantId: l.variantId,
          description: l.description ?? (v ? `${v.sku} — ${v.productName}` : 'PO Item'),
          qty: Number(l.qtyReceived) > 0 ? l.qtyReceived : l.qtyOrdered,
          unitCost: l.unitCost,
          taxRate: l.taxRate,
        };
      }),
    );
  };

  const grnColumns: Column<GoodsReceivedNote>[] = [
    { key: 'no', header: 'GRN #', sortKey: 'grnNo', cell: (g) => <span className="font-mono text-xs">{g.grnNo}</span> },
    { key: 'po', header: 'PO #', cell: (g) => <span className="font-mono text-xs">{g.purchaseOrder.poNo}</span> },
    { key: 'sup', header: 'Supplier', cell: (g) => g.supplier.name },
    { key: 'wh', header: 'Warehouse', cell: (g) => warehouseMap.get(g.warehouseId)?.name ?? '-' },
    { key: 'date', header: 'Received', sortKey: 'receivedDate', cell: (g) => formatDate(g.receivedDate) },
    { key: 'cost', header: 'Total cost', sortKey: 'totalCost', cell: (g) => <span className="font-mono">{formatMoney(g.totalCost)}</span> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (g) => <StatusBadge status={g.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (g) =>
        g.status === 'draft' && canManageGrn ? (
          <div className="flex justify-end gap-1">
            <Button variant="secondary" size="sm" loading={grnAction.isPending} onClick={() => grnAction.mutate({ id: g.id, action: 'post', version: g.version })}>
              <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Post to stock
            </Button>
            <Button variant="ghost" size="sm" loading={grnAction.isPending} onClick={() => grnAction.mutate({ id: g.id, action: 'cancel', version: g.version })}>
              <X className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Cancel
            </Button>
          </div>
        ) : null,
    },
  ];

  const invColumns: Column<SupplierInvoice>[] = [
    {
      key: 'no',
      header: 'Invoice #',
      sortKey: 'invoiceNo',
      cell: (i) => (
        <button
          type="button"
          className="cursor-pointer font-mono text-xs font-medium text-primary hover:underline"
          onClick={() => setMatchDetailInv(i)}
          title="View invoice details"
        >
          {i.invoiceNo}
        </button>
      ),
    },
    { key: 'ref', header: 'Supplier ref', sortKey: 'supplierRef', cell: (i) => <span className="font-mono text-xs">{i.supplierRef}</span> },
    { key: 'sup', header: 'Supplier', cell: (i) => i.supplier.name },
    { key: 'po', header: 'PO #', cell: (i) => i.purchaseOrder?.poNo ?? '-' },
    {
      key: 'total',
      header: 'Total',
      sortKey: 'totalAmount',
      cell: (i) => (
        <span className="font-mono">
          {i.currency} {formatMoney(i.totalAmount)}
        </span>
      ),
    },
    {
      key: 'balance',
      header: 'Paid / Balance',
      cell: (i) => {
        const overpaidAmt = Math.max(0, Number(i.paidAmount) - Number(i.totalAmount));
        const isOverpaid = Boolean(i.isOverpaid) || overpaidAmt > 0.0001;
        return (
          <div className="font-mono text-xs">
            <div>Paid: {formatMoney(i.paidAmount)}</div>
            {isOverpaid ? (
              <div className="font-medium text-warning">Overpaid: {formatMoney(i.overpaidAmount ?? overpaidAmt.toFixed(2))}</div>
            ) : (
              <div className="text-muted-foreground">Bal: {formatMoney(i.balanceDue)}</div>
            )}
          </div>
        );
      },
    },
    {
      key: 'match',
      header: '3-Way Match',
      sortKey: 'matchStatus',
      cell: (i) => (
        <button type="button" className="cursor-pointer" onClick={() => setMatchDetailInv(i)} title="View invoice & 3-way match details">
          <StatusBadge status={i.matchStatus} />
        </button>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      cell: (i) => {
        const isOverpaid = Boolean(i.isOverpaid) || Number(i.paidAmount) - Number(i.totalAmount) > 0.0001;
        return (
          <div className="flex flex-wrap items-center gap-1">
            <StatusBadge status={i.status} />
            {isOverpaid ? <StatusBadge status="overpaid" /> : null}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (i) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" aria-label={`View invoice details for ${i.invoiceNo}`} title="View invoice details" onClick={() => setMatchDetailInv(i)}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          {i.status === 'draft' && canManageInv ? (
            <>
              {i.purchaseOrderId ? (
                <Button variant="ghost" size="sm" title="Re-run 3-way match" loading={rematchInv.isPending} onClick={() => rematchInv.mutate(i.id)}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setApproveInv(i);
                  setOverrideMismatch(i.matchStatus === 'mismatch');
                  setOverrideReason('');
                }}
              >
                <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Approve
              </Button>
              <Button variant="ghost" size="sm" loading={voidInv.isPending} onClick={() => voidInv.mutate({ id: i.id, version: i.version })}>
                Void
              </Button>
            </>
          ) : null}
          {(i.status === 'approved' || i.status === 'partially_paid') && canManageInv ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setPayInv(i);
                setPayAmount(i.balanceDue);
                const today = todayIso();
                setPayDate(today);
                setPayMethod('bank_transfer');
                setPayRef('');
                setPayInstrument(emptyPaymentInstrument(today));
                setPayCheques([makeChequeDraft({ amount: i.balanceDue, chequeDate: today })]);
                setPayNotes('');
                setPayError(null);
              }}
            >
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" /> Pay
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const retColumns: Column<PurchaseReturn>[] = [
    { key: 'no', header: 'Return #', sortKey: 'returnNo', cell: (r) => <span className="font-mono text-xs">{r.returnNo}</span> },
    { key: 'sup', header: 'Supplier', cell: (r) => r.supplier.name },
    { key: 'wh', header: 'Warehouse', cell: (r) => warehouseMap.get(r.warehouseId)?.name ?? '-' },
    { key: 'date', header: 'Date', sortKey: 'returnDate', cell: (r) => formatDate(r.returnDate) },
    { key: 'reason', header: 'Reason', cell: (r) => <span className="line-clamp-1 max-w-xs">{r.reason}</span> },
    { key: 'total', header: 'Total', sortKey: 'totalAmount', cell: (r) => <span className="font-mono">{formatMoney(r.totalAmount)}</span> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (r) =>
        r.status === 'draft' && canManageInv ? (
          <div className="flex justify-end gap-1">
            <Button variant="secondary" size="sm" loading={returnAction.isPending} onClick={() => returnAction.mutate({ id: r.id, action: 'post', version: r.version })}>
              <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Post return
            </Button>
            <Button variant="ghost" size="sm" loading={returnAction.isPending} onClick={() => returnAction.mutate({ id: r.id, action: 'cancel', version: r.version })}>
              Cancel
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      {/* GRNs */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Goods Received Notes (GRNs)</CardTitle>
            <CardDescription>Receive goods against approved purchase orders and post them atomically into stock balances.</CardDescription>
          </div>
          {canManageGrn ? (
            <Button onClick={() => { setGrnError(null); setGrnOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New GRN
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex items-center gap-2 border-b border-border p-3">
          <Select aria-label="Filter GRNs by status" className="w-40" value={grnStatus} onChange={(e) => { setGrnStatus(e.target.value); setGrnQuery((c) => ({ ...c, page: 1 })); }}>
            <option value="">All statuses</option>
            {GRN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Goods received notes"
          columns={grnColumns}
          rows={grnList.data?.data}
          meta={grnList.data?.meta}
          query={grnQuery}
          onQueryChange={(p) => setGrnQuery((c) => ({ ...c, ...p }))}
          loading={grnList.isFetching}
          error={grnList.error}
          onRetry={() => void grnList.refetch()}
          rowKey={(g) => g.id}
          emptyTitle="No GRNs yet"
          emptyDescription="Create a GRN against an approved PO to receive stock."
        />
      </Card>

      {/* Supplier Invoices */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Supplier Invoices & 3-Way Match</CardTitle>
            <CardDescription>Match vendor bills against PO prices and GRN received quantities before approving.</CardDescription>
          </div>
          {canManageInv ? (
            <Button onClick={() => { setInvError(null); setInvOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New invoice
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <Select aria-label="Filter invoices by status" className="w-40" value={invStatus} onChange={(e) => { setInvStatus(e.target.value); setInvQuery((c) => ({ ...c, page: 1 })); }}>
            <option value="">All statuses</option>
            {INVOICE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
          <Select aria-label="Filter invoices by match status" className="w-48" value={invMatchFilter} onChange={(e) => { setInvMatchFilter(e.target.value); setInvQuery((c) => ({ ...c, page: 1 })); }}>
            <option value="">All match statuses</option>
            {MATCH_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Supplier invoices"
          columns={invColumns}
          rows={invList.data?.data}
          meta={invList.data?.meta}
          query={invQuery}
          onQueryChange={(p) => setInvQuery((c) => ({ ...c, ...p }))}
          loading={invList.isFetching}
          error={invList.error}
          onRetry={() => void invList.refetch()}
          rowKey={(i) => i.id}
          emptyTitle="No supplier invoices"
          emptyDescription="Record supplier bills to run 3-way matching and approve for payment."
        />
      </Card>

      {/* Purchase Returns */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Purchase Returns</CardTitle>
            <CardDescription>Return defective or excess goods to suppliers and deduct from inventory on posting.</CardDescription>
          </div>
          {canManageInv ? (
            <Button onClick={() => { setRetError(null); setRetOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New return
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex items-center gap-2 border-b border-border p-3">
          <Select aria-label="Filter returns by status" className="w-40" value={retStatus} onChange={(e) => { setRetStatus(e.target.value); setRetQuery((c) => ({ ...c, page: 1 })); }}>
            <option value="">All statuses</option>
            {RETURN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Purchase returns"
          columns={retColumns}
          rows={retList.data?.data}
          meta={retList.data?.meta}
          query={retQuery}
          onQueryChange={(p) => setRetQuery((c) => ({ ...c, ...p }))}
          loading={retList.isFetching}
          error={retList.error}
          onRetry={() => void retList.refetch()}
          rowKey={(r) => r.id}
          emptyTitle="No purchase returns"
          emptyDescription="Create a purchase return when sending stock back to a vendor."
        />
      </Card>

      {/* Create GRN Dialog */}
      <Dialog open={grnOpen} onOpenChange={setGrnOpen}>
        <DialogContent title="New Goods Received Note" description="Select an approved or partially received purchase order and enter received quantities." className="max-w-2xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createGrn.mutate();
            }}
          >
            <FormError message={grnError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Purchase Order" htmlFor="grn-po" required>
                <Select id="grn-po" required value={grnPoId} onChange={(e) => handleGrnPoSelect(e.target.value)}>
                  <option value="">Select PO...</option>
                  {receivablePos.map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNo} — {po.supplier.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Received date" htmlFor="grn-date">
                <Input id="grn-date" type="date" value={grnDate} onChange={(e) => setGrnDate(e.target.value)} />
              </Field>
            </div>
            <Field label="Notes" htmlFor="grn-notes">
              <Input id="grn-notes" placeholder="Delivery note / carrier reference" value={grnNotes} onChange={(e) => setGrnNotes(e.target.value)} />
            </Field>
            {grnLines.length > 0 ? (
              <div className="space-y-2">
                <span className="text-sm font-medium">Lines to receive</span>
                {grnLines.map((l, idx) => {
                  const v = variantMap.get(l.variantId);
                  return (
                    <div key={l.purchaseOrderLineId} className="grid items-center gap-2 rounded-md border border-border p-2 sm:grid-cols-12">
                      <label className="flex items-center gap-2 text-xs sm:col-span-4">
                        <Checkbox
                          checked={l.include}
                          onChange={(e) => setGrnLines((cur) => cur.map((x, i) => (i === idx ? { ...x, include: e.target.checked } : x)))}
                        />
                        <span className="flex flex-wrap items-center gap-1">
                          <span className="font-mono font-medium">{v?.sku ?? l.variantId}</span>
                          {v ? (
                            <Badge tone={productTypeTone(v.productType)}>
                              {formatProductType(v.productType)}
                            </Badge>
                          ) : null}
                          <span className="text-muted-foreground">(rem: {formatDecimal(l.remaining)})</span>
                        </span>
                      </label>
                      <div className="sm:col-span-2">
                        <Input
                          aria-label={`GRN line ${idx + 1} qty`}
                          disabled={!l.include}
                          placeholder="Qty"
                          value={l.qtyReceived}
                          onChange={(e) => setGrnLines((cur) => cur.map((x, i) => (i === idx ? { ...x, qtyReceived: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Input
                          aria-label={`GRN line ${idx + 1} unit cost`}
                          disabled={!l.include}
                          placeholder="Unit cost"
                          value={l.unitCost}
                          onChange={(e) => setGrnLines((cur) => cur.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Input
                          aria-label={`GRN line ${idx + 1} batch`}
                          disabled={!l.include}
                          placeholder="Batch #"
                          value={l.batchNo}
                          onChange={(e) => setGrnLines((cur) => cur.map((x, i) => (i === idx ? { ...x, batchNo: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Input
                          aria-label={`GRN line ${idx + 1} expiry`}
                          type="date"
                          disabled={!l.include}
                          value={l.expiryDate}
                          onChange={(e) => setGrnLines((cur) => cur.map((x, i) => (i === idx ? { ...x, expiryDate: e.target.value } : x)))}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : grnPoId ? (
              <p className="text-sm text-muted-foreground">All lines on this PO have already been fully received.</p>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setGrnOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createGrn.isPending}>
                Create draft GRN
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Supplier Invoice Dialog */}
      <Dialog open={invOpen} onOpenChange={setInvOpen}>
        <DialogContent title="New supplier invoice" description="Optionally link a Purchase Order to run automatic 3-way matching." className="max-w-2xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createInv.mutate();
            }}
          >
            <FormError message={invError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Link Purchase Order (optional)" htmlFor="inv-po">
                <Select id="inv-po" value={invPoId} onChange={(e) => handleInvPoSelect(e.target.value)}>
                  <option value="">Standalone invoice (no PO)</option>
                  {(purchaseOrders.data ?? []).map((po) => (
                    <option key={po.id} value={po.id}>
                      {po.poNo} — {po.supplier.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Supplier" htmlFor="inv-sup" required>
                <Select id="inv-sup" required value={invSupplierId} onChange={(e) => setInvSupplierId(e.target.value)}>
                  <option value="">Select supplier...</option>
                  {(suppliers.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.supplierNo} — {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Supplier invoice ref" htmlFor="inv-ref" required>
                <Input id="inv-ref" required placeholder="e.g. VINV-2026-001" value={invSupplierRef} onChange={(e) => setInvSupplierRef(e.target.value)} />
              </Field>
              <Field label="Currency (optional)" htmlFor="inv-cur">
                <Input id="inv-cur" maxLength={3} value={invCurrency} onChange={(e) => setInvCurrency(e.target.value.toUpperCase())} />
              </Field>
              <Field label="Invoice date" htmlFor="inv-date">
                <Input id="inv-date" type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} />
              </Field>
              <Field label="Due date" htmlFor="inv-due">
                <Input id="inv-due" type="date" value={invDueDate} onChange={(e) => setInvDueDate(e.target.value)} />
              </Field>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Invoice lines</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setInvLines((cur) => [...cur, { purchaseOrderLineId: '', variantId: '', description: '', qty: '1', unitCost: '0', taxRate: '0' }])
                  }
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add line
                </Button>
              </div>
              {invLines.map((l, idx) => (
                <div key={idx} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <Input
                      aria-label={`Invoice line ${idx + 1} description`}
                      required
                      placeholder="Description"
                      value={l.description}
                      onChange={(e) => setInvLines((cur) => cur.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      aria-label={`Invoice line ${idx + 1} qty`}
                      required
                      placeholder="Qty"
                      value={l.qty}
                      onChange={(e) => setInvLines((cur) => cur.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      aria-label={`Invoice line ${idx + 1} unit cost`}
                      required
                      placeholder="Unit cost"
                      value={l.unitCost}
                      onChange={(e) => setInvLines((cur) => cur.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)))}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      aria-label={`Invoice line ${idx + 1} tax %`}
                      placeholder="Tax %"
                      value={l.taxRate}
                      onChange={(e) => setInvLines((cur) => cur.map((x, i) => (i === idx ? { ...x, taxRate: e.target.value } : x)))}
                    />
                  </div>
                  <div className="flex items-center justify-end sm:col-span-1">
                    {invLines.length > 1 ? (
                      <Button variant="ghost" size="sm" onClick={() => setInvLines((cur) => cur.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setInvOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createInv.isPending}>
                Create invoice
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 3-Way Match Breakdown Dialog */}
      <Dialog open={!!matchDetailInv} onOpenChange={(o) => !o && setMatchDetailInv(null)}>
        <DialogContent
          title={matchDetailInv ? `Invoice Details — ${matchDetailInv.invoiceNo}` : 'Invoice Details'}
          description={matchDetailInv ? `${matchDetailInv.supplier.name} · Ref: ${matchDetailInv.supplierRef}` : undefined}
          className="max-w-3xl"
        >
          {matchDetailInv ? (() => {
            const overpaidAmt = Math.max(0, Number(matchDetailInv.paidAmount) - Number(matchDetailInv.totalAmount));
            const isOverpaid = Boolean(matchDetailInv.isOverpaid) || overpaidAmt > 0.0001;
            const balAmt = Math.max(0, Number(matchDetailInv.totalAmount) - Number(matchDetailInv.paidAmount));
            const payments = invDetailPayments.data?.data ?? [];
            return (
              <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1 text-sm">
                {/* Metadata */}
                <div className="grid gap-2 rounded-md border border-border bg-muted/30 p-3 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-muted-foreground">Supplier:</span>
                    <p className="font-medium">{matchDetailInv.supplier.supplierNo} — {matchDetailInv.supplier.name}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Supplier Ref / PO #:</span>
                    <p className="font-mono font-medium">{matchDetailInv.supplierRef} {matchDetailInv.purchaseOrder ? `· ${matchDetailInv.purchaseOrder.poNo}` : ''}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Status:</span>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      <StatusBadge status={matchDetailInv.status} />
                      {isOverpaid ? <StatusBadge status="overpaid" /> : null}
                    </div>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Invoice Date:</span>
                    <p className="font-medium">{formatDate(matchDetailInv.invoiceDate)}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Due Date:</span>
                    <p className="font-medium">{formatDate(matchDetailInv.dueDate)}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">3-Way Match:</span>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <StatusBadge status={matchDetailInv.matchStatus} />
                      {matchDetailInv.matchDetails?.tolerancePercent ? (
                        <span className="text-muted-foreground">({matchDetailInv.matchDetails.tolerancePercent}%)</span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Totals summary */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div className="rounded-md border border-border p-2.5">
                    <p className="text-[11px] uppercase text-muted-foreground">Subtotal</p>
                    <p className="font-mono text-xs font-semibold">{matchDetailInv.currency} {formatMoney(matchDetailInv.subtotal)}</p>
                  </div>
                  <div className="rounded-md border border-border p-2.5">
                    <p className="text-[11px] uppercase text-muted-foreground">Tax</p>
                    <p className="font-mono text-xs font-semibold">{matchDetailInv.currency} {formatMoney(matchDetailInv.taxAmount)}</p>
                  </div>
                  <div className="rounded-md border border-border p-2.5">
                    <p className="text-[11px] uppercase text-muted-foreground">Total</p>
                    <p className="font-mono text-xs font-semibold">{matchDetailInv.currency} {formatMoney(matchDetailInv.totalAmount)}</p>
                  </div>
                  <div className="rounded-md border border-border p-2.5">
                    <p className="text-[11px] uppercase text-muted-foreground">Paid</p>
                    <p className="font-mono text-xs font-semibold text-success">{matchDetailInv.currency} {formatMoney(matchDetailInv.paidAmount)}</p>
                  </div>
                  {isOverpaid ? (
                    <div className="rounded-md border border-warning/40 bg-warning/10 p-2.5">
                      <p className="text-[11px] uppercase text-warning">Overpaid</p>
                      <p className="font-mono text-xs font-semibold text-warning">
                        {matchDetailInv.currency} {formatMoney(matchDetailInv.overpaidAmount ?? overpaidAmt.toFixed(2))}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-md border border-border p-2.5">
                      <p className="text-[11px] uppercase text-muted-foreground">Balance Due</p>
                      <p className="font-mono text-xs font-semibold">{matchDetailInv.currency} {formatMoney(balAmt.toFixed(2))}</p>
                    </div>
                  )}
                </div>

                {/* Invoice Lines */}
                <div className="space-y-1.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Invoice Lines ({matchDetailInv.lines.length})</h4>
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                          <th className="px-2 py-2">Description</th>
                          <th className="px-2 py-2 text-right">Qty</th>
                          <th className="px-2 py-2 text-right">Unit Cost</th>
                          <th className="px-2 py-2 text-right">Tax %</th>
                          <th className="px-2 py-2 text-right">Line Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {matchDetailInv.lines.map((l) => (
                          <tr key={l.id} className="border-b border-border last:border-0">
                            <td className="px-2 py-2 font-medium">{l.description}</td>
                            <td className="px-2 py-2 text-right font-mono">{formatDecimal(l.qty)}</td>
                            <td className="px-2 py-2 text-right font-mono">{formatMoney(l.unitCost)}</td>
                            <td className="px-2 py-2 text-right font-mono">{formatDecimal(l.taxRate)}%</td>
                            <td className="px-2 py-2 text-right font-mono font-semibold">{formatMoney(l.lineTotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Payments */}
                <div className="space-y-1.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Payments ({invDetailPayments.isLoading ? '...' : payments.length})
                  </h4>
                  {payments.length > 0 ? (
                    <div className="overflow-x-auto rounded-md border border-border">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                            <th className="px-2 py-2">Payment #</th>
                            <th className="px-2 py-2">Date</th>
                            <th className="px-2 py-2">Method</th>
                            <th className="px-2 py-2">Reference</th>
                            <th className="px-2 py-2 text-right">Amount</th>
                            <th className="px-2 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {payments.map((p) => (
                            <tr key={p.id} className="border-b border-border last:border-0">
                              <td className="px-2 py-2 font-mono">{p.paymentNo}</td>
                              <td className="px-2 py-2">{formatDate(p.paymentDate)}</td>
                              <td className="px-2 py-2">{humanize(p.method)}</td>
                              <td className="px-2 py-2 font-mono">{p.reference || p.chequeNo || '-'}</td>
                              <td className="px-2 py-2 text-right font-mono font-medium">
                                {p.currency} {formatMoney(p.amount)}
                              </td>
                              <td className="px-2 py-2"><StatusBadge status={p.status} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {invDetailPayments.isLoading ? 'Loading payments...' : 'No payments recorded for this invoice yet.'}
                    </p>
                  )}
                </div>

                {/* 3-Way Match Breakdown */}
                {matchDetailInv.matchDetails?.lines && matchDetailInv.matchDetails.lines.length > 0 ? (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">3-Way Match Breakdown</h4>
                    <div className="overflow-x-auto rounded-md border border-border">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                            <th className="px-2 py-2">Line</th>
                            <th className="px-2 py-2">PO Qty / Cost</th>
                            <th className="px-2 py-2">GRN Qty</th>
                            <th className="px-2 py-2">Inv Qty / Cost</th>
                            <th className="px-2 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {matchDetailInv.matchDetails.lines.map((ml, idx) => (
                            <tr key={idx} className="border-b border-border last:border-0">
                              <td className="px-2 py-2">
                                <p className="font-medium">{ml.description}</p>
                                {ml.reasons.length > 0 ? <p className="text-destructive">{ml.reasons.join(', ')}</p> : null}
                              </td>
                              <td className="px-2 py-2 font-mono">
                                {ml.poOrderedQty ? `${formatDecimal(ml.poOrderedQty)} @ ${formatMoney(ml.poUnitCost)}` : '-'}
                              </td>
                              <td className="px-2 py-2 font-mono">{ml.grnReceivedQty ? formatDecimal(ml.grnReceivedQty) : '-'}</td>
                              <td className="px-2 py-2 font-mono">
                                {formatDecimal(ml.invoicedQty)} @ {formatMoney(ml.invoicedUnitCost)}
                              </td>
                              <td className="px-2 py-2">
                                <StatusBadge status={ml.status} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })() : null}
        </DialogContent>
      </Dialog>

      {/* Approve Supplier Invoice Dialog */}
      <Dialog open={!!approveInv} onOpenChange={(o) => !o && setApproveInv(null)}>
        <DialogContent
          title={approveInv ? `Approve ${approveInv.invoiceNo}` : 'Approve invoice'}
          description="Approving commits the invoice and updates PO invoiced quantities."
        >
          {approveInv ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                approveInvMut.mutate();
              }}
            >
              <div className="flex items-center gap-2 text-sm">
                <span>Current 3-way match:</span>
                <StatusBadge status={approveInv.matchStatus} />
              </div>
              {approveInv.matchStatus === 'mismatch' ? (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={overrideMismatch} onChange={(e) => setOverrideMismatch(e.target.checked)} />
                    Override 3-way match mismatch
                  </label>
                  <Field label="Override reason" htmlFor="inv-ov-reason" required={overrideMismatch}>
                    <Textarea
                      id="inv-ov-reason"
                      required={overrideMismatch}
                      rows={2}
                      placeholder="Explain why this mismatch is approved"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                    />
                  </Field>
                </>
              ) : null}
              <DialogFooter>
                <Button variant="secondary" onClick={() => setApproveInv(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={approveInvMut.isPending}>
                  Approve invoice
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Create Purchase Return Dialog */}
      <Dialog open={retOpen} onOpenChange={setRetOpen}>
        <DialogContent title="New purchase return" description="Record items being returned to a supplier." className="max-w-2xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createReturn.mutate();
            }}
          >
            <FormError message={retError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Supplier" htmlFor="ret-sup" required>
                <Select id="ret-sup" required value={retSupplierId} onChange={(e) => setRetSupplierId(e.target.value)}>
                  <option value="">Select supplier...</option>
                  {(suppliers.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.supplierNo} — {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Warehouse" htmlFor="ret-wh" required>
                <Select id="ret-wh" required value={retWarehouseId} onChange={(e) => setRetWarehouseId(e.target.value)}>
                  <option value="">Select warehouse...</option>
                  {(warehouses.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Return date" htmlFor="ret-date">
                <Input id="ret-date" type="date" value={retDate} onChange={(e) => setRetDate(e.target.value)} />
              </Field>
              <Field label="Reason" htmlFor="ret-reason" required>
                <Input id="ret-reason" required placeholder="e.g. Damaged on arrival" value={retReason} onChange={(e) => setRetReason(e.target.value)} />
              </Field>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Return lines</span>
                <Button variant="secondary" size="sm" onClick={() => setRetLines((c) => [...c, { variantId: '', qty: '1', unitCost: '0' }])}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add line
                </Button>
              </div>
              {retLines.map((l, idx) => (
                <div key={idx} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <Select
                      aria-label={`Return line ${idx + 1} variant`}
                      required
                      value={l.variantId}
                      onChange={(e) => {
                        const v = variantMap.get(e.target.value);
                        setRetLines((cur) => cur.map((x, i) => (i === idx ? { ...x, variantId: e.target.value, unitCost: v?.costPrice ?? x.unitCost } : x)));
                      }}
                    >
                      <option value="">Select variant...</option>
                      {(variants.data ?? []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.sku} — {v.productName}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      aria-label={`Return line ${idx + 1} qty`}
                      required
                      placeholder="Qty"
                      value={l.qty}
                      onChange={(e) => setRetLines((cur) => cur.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      aria-label={`Return line ${idx + 1} unit cost`}
                      required
                      placeholder="Unit cost"
                      value={l.unitCost}
                      onChange={(e) => setRetLines((cur) => cur.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)))}
                    />
                  </div>
                  <div className="flex items-center justify-end sm:col-span-1">
                    {retLines.length > 1 ? (
                      <Button variant="ghost" size="sm" onClick={() => setRetLines((cur) => cur.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRetOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createReturn.isPending}>
                Create return
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Payment Dialog */}
      <Dialog open={Boolean(payInv)} onOpenChange={(o) => !o && setPayInv(null)}>
        <DialogContent
          className="max-w-xl"
          title={payInv ? `Record Payment — ${payInv.invoiceNo}` : 'Record Payment'}
          description={payInv ? `${payInv.supplier.name} · Remaining balance: ${payInv.currency} ${formatMoney(payInv.balanceDue)}` : undefined}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              recordPayment.mutate();
            }}
          >
            <FormError message={payError} />
            <div className="grid gap-3 sm:grid-cols-2">
              {payMethod === 'cheque' ? (
                <Field label="Total cheque amount" htmlFor="inv-pay-amount">
                  <Input id="inv-pay-amount" readOnly className="bg-muted/40 font-mono" value={formatMoney(sumChequeDrafts(payCheques))} />
                </Field>
              ) : (
                <Field label="Amount" htmlFor="inv-pay-amount" required>
                  <Input id="inv-pay-amount" required placeholder="0.00" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                </Field>
              )}
              <Field label="Payment date" htmlFor="inv-pay-date" required>
                <Input id="inv-pay-date" type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              </Field>
              <Field label="Method" htmlFor="inv-pay-method" required>
                <Select
                  id="inv-pay-method"
                  required
                  value={payMethod}
                  onChange={(e) => {
                    const next = e.target.value as PaymentMethod;
                    setPayMethod(next);
                    if (next === 'cheque' && payCheques.length === 1 && !payCheques[0]!.amount) {
                      setPayCheques([makeChequeDraft({ amount: payAmount || payInv?.balanceDue || '', chequeDate: payDate })]);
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
              <Field label="Reference" htmlFor="inv-pay-ref">
                <Input id="inv-pay-ref" placeholder="Voucher / transfer ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
              </Field>
            </div>
            {payMethod === 'cheque' ? (
              <ChequeListEditor
                idPrefix="inv-pay"
                cheques={payCheques}
                onChange={setPayCheques}
                direction="payable"
                currency={payInv?.currency}
                maxBalance={payInv ? Number(payInv.balanceDue) : null}
                defaultDate={payDate}
              />
            ) : (
              <PaymentInstrumentFields
                idPrefix="inv-pay"
                method={payMethod}
                value={payInstrument}
                onChange={setPayInstrument}
                direction="payable"
              />
            )}
            <Field label="Notes" htmlFor="inv-pay-notes">
              <Textarea id="inv-pay-notes" rows={2} placeholder="Optional payment notes" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setPayInv(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={recordPayment.isPending}>
                <CreditCard className="h-4 w-4" aria-hidden="true" /> Record payment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
