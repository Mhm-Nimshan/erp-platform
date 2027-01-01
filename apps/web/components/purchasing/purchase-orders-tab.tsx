'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, Lock, Plus, Send, Trash2, X } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { formatProductType, productTypeTone, type ProductType } from '@/components/inventory/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, formatMoney, humanize, todayIso } from '@/lib/utils';
import {
  PO_STATUSES,
  formatPurchasingVariantLabel,
  useSuppliersLookup,
  useVariantsLookup,
  useWarehousesLookup,
  type PurchaseOrder,
  type PurchaseRequisition,
  type Rfq,
} from './types';

interface PoLineDraft {
  variantId: string;
  description: string;
  qtyOrdered: string;
  unitCost: string;
  taxRate: string;
}

export function PurchaseOrdersTab() {
  const { can } = useSession();
  const canManage = can('procurement.po.manage');
  const canApprove = can('procurement.po.approve');
  const qc = useQueryClient();
  const toast = useToast();

  const suppliers = useSuppliersLookup();
  const warehouses = useWarehousesLookup();
  const variants = useVariantsLookup();
  const variantMap = React.useMemo(() => new Map((variants.data ?? []).map((v) => [v.id, v])), [variants.data]);
  const warehouseMap = React.useMemo(() => new Map((warehouses.data ?? []).map((w) => [w.id, w])), [warehouses.data]);

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [q, setQ] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [supplierFilter, setSupplierFilter] = React.useState('');

  const [createOpen, setCreateOpen] = React.useState(false);
  const [sourceMode, setSourceMode] = React.useState<'manual' | 'rfq' | 'requisition'>('manual');
  const [supplierId, setSupplierId] = React.useState('');
  const [warehouseId, setWarehouseId] = React.useState('');
  const [rfqId, setRfqId] = React.useState('');
  const [requisitionId, setRequisitionId] = React.useState('');
  const [orderDate, setOrderDate] = React.useState(todayIso());
  const [expectedDate, setExpectedDate] = React.useState('');
  const [currency, setCurrency] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [lineTypeFilter, setLineTypeFilter] = React.useState<'' | ProductType>('');
  const [lines, setLines] = React.useState<PoLineDraft[]>([{ variantId: '', description: '', qtyOrdered: '1', unitCost: '0', taxRate: '0' }]);
  const [formError, setFormError] = React.useState<string | null>(null);
  const filteredVariants = React.useMemo(
    () => (variants.data ?? []).filter((v) => !lineTypeFilter || v.productType === lineTypeFilter),
    [variants.data, lineTypeFilter],
  );

  const [detailPo, setDetailPo] = React.useState<PurchaseOrder | null>(null);

  const list = useQuery({
    queryKey: ['procurement', 'purchase-orders', query, q, statusFilter, supplierFilter],
    queryFn: () =>
      apiRequest<PurchaseOrder[], PageMeta>('/procurement/purchase-orders', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          q: q || undefined,
          status: statusFilter || undefined,
          supplierId: supplierFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const awardedRfqs = useQuery({
    queryKey: ['procurement', 'rfqs', 'awarded-lookup'],
    enabled: createOpen && sourceMode === 'rfq',
    queryFn: () => apiRequest<Rfq[], PageMeta>('/procurement/rfqs', { query: { pageSize: 100, status: 'awarded' } }),
  });

  const approvedReqs = useQuery({
    queryKey: ['procurement', 'requisitions', 'approved-po-lookup'],
    enabled: createOpen && sourceMode === 'requisition',
    queryFn: () => apiRequest<PurchaseRequisition[], PageMeta>('/procurement/requisitions', { query: { pageSize: 100, status: 'approved' } }),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['procurement', 'purchase-orders'] });
    void qc.invalidateQueries({ queryKey: ['procurement', 'lookup', 'purchase-orders'] });
    void qc.invalidateQueries({ queryKey: ['procurement', 'requisitions'] });
  };

  const createPo = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {
        warehouseId,
        orderDate: orderDate || undefined,
        expectedDate: expectedDate || undefined,
        currency: currency.trim() ? currency.trim().toUpperCase() : undefined,
        notes: notes.trim() || undefined,
      };
      if (sourceMode === 'rfq') {
        payload.rfqId = rfqId;
      } else if (sourceMode === 'requisition') {
        payload.supplierId = supplierId;
        payload.requisitionId = requisitionId;
      } else {
        payload.supplierId = supplierId;
        payload.lines = lines.map((l) => ({
          variantId: l.variantId,
          description: l.description.trim() || undefined,
          qtyOrdered: l.qtyOrdered.trim(),
          unitCost: l.unitCost.trim(),
          taxRate: l.taxRate.trim() || '0',
        }));
      }
      return api.post<PurchaseOrder>('/procurement/purchase-orders', payload);
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setCreateOpen(false);
      setFormError(null);
      setNotes('');
      setLines([{ variantId: '', description: '', qtyOrdered: '1', unitCost: '0', taxRate: '0' }]);
      invalidate();
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const poAction = useMutation({
    mutationFn: ({ id, action, version }: { id: string; action: 'submit' | 'approve' | 'reject' | 'cancel' | 'close'; version: number }) =>
      api.post<PurchaseOrder>(`/procurement/purchase-orders/${id}/${action}`, { version }),
    onSuccess: (res) => {
      toast.success(res.message);
      if (detailPo && detailPo.id === res.data.id) setDetailPo(res.data);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const columns: Column<PurchaseOrder>[] = [
    {
      key: 'no',
      header: 'PO #',
      sortKey: 'poNo',
      cell: (po) => (
        <span className="font-mono text-xs">
          {po.poNo} <span className="text-muted-foreground">r{po.revision}</span>
        </span>
      ),
    },
    { key: 'supplier', header: 'Supplier', cell: (po) => <span className="font-medium">{po.supplier.name}</span> },
    { key: 'wh', header: 'Warehouse', cell: (po) => warehouseMap.get(po.warehouseId)?.name ?? '-' },
    { key: 'date', header: 'Order date', sortKey: 'orderDate', cell: (po) => formatDate(po.orderDate) },
    { key: 'expected', header: 'Expected', sortKey: 'expectedDate', cell: (po) => formatDate(po.expectedDate) },
    {
      key: 'total',
      header: 'Total',
      sortKey: 'totalAmount',
      cell: (po) => (
        <span className="font-mono">
          {po.currency} {formatMoney(po.totalAmount)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (po) => <StatusBadge status={po.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (po) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" aria-label={`Inspect ${po.poNo}`} onClick={() => setDetailPo(po)}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          {po.status === 'draft' && canManage ? (
            <Button variant="secondary" size="sm" loading={poAction.isPending} onClick={() => poAction.mutate({ id: po.id, action: 'submit', version: po.version })}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> Submit
            </Button>
          ) : null}
          {(po.status === 'draft' || po.status === 'pending_approval') && !po.workflowInstanceId && canApprove ? (
            <Button variant="secondary" size="sm" loading={poAction.isPending} onClick={() => poAction.mutate({ id: po.id, action: 'approve', version: po.version })}>
              <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Approve
            </Button>
          ) : null}
          {['approved', 'partially_received', 'received'].includes(po.status) && canManage ? (
            <Button variant="ghost" size="sm" loading={poAction.isPending} onClick={() => poAction.mutate({ id: po.id, action: 'close', version: po.version })}>
              <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Close
            </Button>
          ) : null}
          {['draft', 'pending_approval', 'approved'].includes(po.status) && canManage ? (
            <Button variant="ghost" size="sm" loading={poAction.isPending} onClick={() => poAction.mutate({ id: po.id, action: 'cancel', version: po.version })}>
              <X className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Cancel
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <SearchBox
              value={q}
              onChange={(v) => {
                setQ(v);
                setQuery((cur) => ({ ...cur, page: 1 }));
              }}
              label="Search purchase orders"
              placeholder="Search PO #, supplier, notes"
            />
            <Select
              aria-label="Filter POs by status"
              className="sm:w-44"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setQuery((cur) => ({ ...cur, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {PO_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter POs by supplier"
              className="sm:w-48"
              value={supplierFilter}
              onChange={(e) => {
                setSupplierFilter(e.target.value);
                setQuery((cur) => ({ ...cur, page: 1 }));
              }}
            >
              <option value="">All suppliers</option>
              {(suppliers.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </div>
          {canManage ? (
            <Button
              onClick={() => {
                setFormError(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> New purchase order
            </Button>
          ) : null}
        </div>
        <DataTable
          caption="Purchase orders"
          columns={columns}
          rows={list.data?.data}
          meta={list.data?.meta}
          query={query}
          onQueryChange={(p) => setQuery((cur) => ({ ...cur, ...p }))}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => void list.refetch()}
          rowKey={(po) => po.id}
          emptyTitle="No purchase orders"
          emptyDescription="Create a purchase order manually or convert an approved requisition / awarded RFQ."
        />
      </Card>

      {/* Create PO Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent title="New purchase order" description="Choose whether to create lines manually or derive them from an awarded RFQ or approved requisition." className="max-w-2xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createPo.mutate();
            }}
          >
            <FormError message={formError} />
            <Field label="Source" htmlFor="po-source">
              <Select id="po-source" value={sourceMode} onChange={(e) => setSourceMode(e.target.value as 'manual' | 'rfq' | 'requisition')}>
                <option value="manual">Manual lines</option>
                <option value="rfq">From awarded RFQ</option>
                <option value="requisition">From approved requisition</option>
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              {sourceMode !== 'rfq' ? (
                <Field label="Supplier" htmlFor="po-sup" required>
                  <Select
                    id="po-sup"
                    required
                    value={supplierId}
                    onChange={(e) => {
                      setSupplierId(e.target.value);
                      const s = (suppliers.data ?? []).find((x) => x.id === e.target.value);
                      if (s) setCurrency(s.currency);
                    }}
                  >
                    <option value="">Select supplier...</option>
                    {(suppliers.data ?? []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.supplierNo} — {s.name} ({s.currency})
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <Field label="Awarded RFQ" htmlFor="po-rfq" required>
                  <Select id="po-rfq" required value={rfqId} onChange={(e) => setRfqId(e.target.value)}>
                    <option value="">Select awarded RFQ...</option>
                    {(awardedRfqs.data?.data ?? []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.rfqNo} — {r.title}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Receiving warehouse" htmlFor="po-wh" required>
                <Select id="po-wh" required value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                  <option value="">Select warehouse...</option>
                  {(warehouses.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {sourceMode === 'requisition' ? (
                <Field label="Approved requisition" htmlFor="po-req" required className="sm:col-span-2">
                  <Select id="po-req" required value={requisitionId} onChange={(e) => setRequisitionId(e.target.value)}>
                    <option value="">Select approved requisition...</option>
                    {(approvedReqs.data?.data ?? []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.reqNo} ({r.lines.length} lines · est. {formatMoney(r.estimatedTotal)})
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <Field label="Order date" htmlFor="po-date">
                <Input id="po-date" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
              </Field>
              <Field label="Expected delivery" htmlFor="po-exp">
                <Input id="po-exp" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
              </Field>
              <Field label="Currency (optional)" htmlFor="po-cur">
                <Input id="po-cur" maxLength={3} placeholder="Defaults to supplier currency" value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
              </Field>
            </div>
            <Field label="Notes" htmlFor="po-notes">
              <Textarea id="po-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            {sourceMode === 'manual' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">Order lines</span>
                  <div className="flex items-center gap-2">
                    <Select
                      aria-label="Filter items by product type"
                      className="h-8 w-52 text-xs"
                      value={lineTypeFilter}
                      onChange={(e) => setLineTypeFilter(e.target.value as '' | ProductType)}
                    >
                      <option value="">All products (Raw & Complete)</option>
                      <option value="raw_material">Raw Materials (for Manufacturing)</option>
                      <option value="semi_finished">Semi-finished Items</option>
                      <option value="finished_good">Complete Products</option>
                    </Select>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setLines((cur) => [...cur, { variantId: '', description: '', qtyOrdered: '1', unitCost: '0', taxRate: '0' }])}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add line
                    </Button>
                  </div>
                </div>
                {lines.map((l, idx) => (
                  <div key={idx} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <Select
                        aria-label={`PO line ${idx + 1} variant`}
                        required
                        value={l.variantId}
                        onChange={(e) => {
                          const v = variantMap.get(e.target.value);
                          setLines((cur) =>
                            cur.map((x, i) => (i === idx ? { ...x, variantId: e.target.value, unitCost: v?.costPrice ?? x.unitCost } : x)),
                          );
                        }}
                      >
                        <option value="">Select item...</option>
                        {filteredVariants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {formatPurchasingVariantLabel(v)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        aria-label={`PO line ${idx + 1} quantity`}
                        required
                        placeholder="Qty"
                        value={l.qtyOrdered}
                        onChange={(e) => setLines((cur) => cur.map((x, i) => (i === idx ? { ...x, qtyOrdered: e.target.value } : x)))}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        aria-label={`PO line ${idx + 1} unit cost`}
                        required
                        placeholder="Unit cost"
                        value={l.unitCost}
                        onChange={(e) => setLines((cur) => cur.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)))}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        aria-label={`PO line ${idx + 1} tax rate %`}
                        placeholder="Tax %"
                        value={l.taxRate}
                        onChange={(e) => setLines((cur) => cur.map((x, i) => (i === idx ? { ...x, taxRate: e.target.value } : x)))}
                      />
                    </div>
                    <div className="flex items-center justify-end sm:col-span-1">
                      {lines.length > 1 ? (
                        <Button variant="ghost" size="sm" onClick={() => setLines((cur) => cur.filter((_, i) => i !== idx))}>
                          <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createPo.isPending}>
                Create PO
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* PO Detail Dialog */}
      <Dialog open={!!detailPo} onOpenChange={(o) => !o && setDetailPo(null)}>
        <DialogContent
          title={detailPo ? `${detailPo.poNo} (Rev ${detailPo.revision})` : 'Purchase order'}
          description={detailPo ? `${detailPo.supplier.name} · ${formatDate(detailPo.orderDate)}` : undefined}
          className="max-w-2xl"
        >
          {detailPo ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <StatusBadge status={detailPo.status} />
                <div className="font-mono text-sm">
                  Subtotal: {detailPo.currency} {formatMoney(detailPo.subtotal)} · Tax: {formatMoney(detailPo.taxAmount)} ·{' '}
                  <strong>
                    Total: {detailPo.currency} {formatMoney(detailPo.totalAmount)}
                  </strong>
                </div>
              </div>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                      <th className="px-2.5 py-2">Variant</th>
                      <th className="px-2.5 py-2">Ordered</th>
                      <th className="px-2.5 py-2">Received</th>
                      <th className="px-2.5 py-2">Invoiced</th>
                      <th className="px-2.5 py-2">Unit cost</th>
                      <th className="px-2.5 py-2 text-right">Line total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailPo.lines.map((l) => {
                      const v = variantMap.get(l.variantId);
                      return (
                        <tr key={l.id} className="border-b border-border last:border-0">
                          <td className="px-2.5 py-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium">{v ? `${v.sku} — ${v.productName}` : l.variantId}</span>
                              {v ? (
                                <Badge tone={productTypeTone(v.productType)}>
                                  {formatProductType(v.productType)}
                                </Badge>
                              ) : null}
                            </div>
                            {l.description ? <p className="text-muted-foreground">{l.description}</p> : null}
                          </td>
                          <td className="px-2.5 py-2 font-mono">{formatDecimal(l.qtyOrdered)}</td>
                          <td className="px-2.5 py-2 font-mono">{formatDecimal(l.qtyReceived)}</td>
                          <td className="px-2.5 py-2 font-mono">{formatDecimal(l.qtyInvoiced)}</td>
                          <td className="px-2.5 py-2 font-mono">{formatMoney(l.unitCost)}</td>
                          <td className="px-2.5 py-2 text-right font-mono">{formatMoney(l.lineTotal)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {detailPo.notes ? <p className="text-xs text-muted-foreground">Notes: {detailPo.notes}</p> : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
