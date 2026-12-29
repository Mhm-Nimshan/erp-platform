'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightCircle, CheckCircle2, Plus, Send, Truck, XCircle } from 'lucide-react';
import * as React from 'react';
import type { CrmCustomerBrief } from '@/components/crm/types';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, formatMoney, todayIso } from '@/lib/utils';
import type { FlatVariantOption, InventoryProduct, InventoryWarehouse, SalesOrder, SalesQuotation } from './types';

interface DraftLine {
  key: string;
  variantId: string;
  qty: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function CreateQuotationDialog({
  open,
  onOpenChange,
  customers,
  variants,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customers: CrmCustomerBrief[];
  variants: FlatVariantOption[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [customerId, setCustomerId] = React.useState('');
  const [quoteDate, setQuoteDate] = React.useState(todayIso());
  const [validUntil, setValidUntil] = React.useState(addDaysIso(30));
  const [currency, setCurrency] = React.useState('LKR');
  const [notes, setNotes] = React.useState('');
  const [lines, setLines] = React.useState<DraftLine[]>([
    {
      key: 'l-1',
      variantId: variants[0]?.variantId ?? '',
      qty: '1',
      unitPrice: variants[0]?.price ?? '0.00',
      discountPercent: '0',
      taxRate: '0',
    },
  ]);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const validLines = lines.filter((l) => l.variantId && Number(l.qty) > 0);
    if (!customerId || validLines.length === 0) {
      setError('Select a customer and add at least one product line.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/sales/quotations', {
        customerId,
        quoteDate,
        validUntil,
        currency: currency.trim().toUpperCase() || 'LKR',
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        lines: validLines.map((l) => ({
          variantId: l.variantId,
          qty: l.qty.trim(),
          ...(l.unitPrice.trim() ? { unitPrice: l.unitPrice.trim() } : {}),
          ...(Number(l.discountPercent) > 0 ? { discountPercent: l.discountPercent.trim() } : {}),
          ...(Number(l.taxRate) > 0 ? { taxRate: l.taxRate.trim() } : {}),
        })),
      });
      toast.success('Sales quotation created');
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
      <DialogContent title="New sales quotation" className="max-w-2xl">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer" htmlFor="qt-cust" required>
              <Select id="qt-cust" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
                <option value="">Select active customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customerCode} — {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Currency" htmlFor="qt-cur" required>
              <Input id="qt-cur" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} required />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Quote date" htmlFor="qt-date" required>
              <Input id="qt-date" type="date" value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} required />
            </Field>
            <Field label="Valid until" htmlFor="qt-valid" required>
              <Input id="qt-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} required />
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Lines</p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  setLines((cur) => [
                    ...cur,
                    {
                      key: `l-${Date.now()}-${cur.length}`,
                      variantId: variants[0]?.variantId ?? '',
                      qty: '1',
                      unitPrice: variants[0]?.price ?? '0.00',
                      discountPercent: '0',
                      taxRate: '0',
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add line
              </Button>
            </div>
            {lines.map((l) => (
              <div key={l.key} className="grid grid-cols-[1fr_4.5rem_5.5rem_4.5rem_auto] gap-1.5">
                <Select
                  className="h-8 text-xs"
                  value={l.variantId}
                  onChange={(e) => {
                    const found = variants.find((v) => v.variantId === e.target.value);
                    setLines((cur) =>
                      cur.map((x) =>
                        x.key === l.key
                          ? { ...x, variantId: e.target.value, unitPrice: found?.price ?? x.unitPrice }
                          : x,
                      ),
                    );
                  }}
                >
                  <option value="">Select item...</option>
                  {variants.map((v) => (
                    <option key={v.variantId} value={v.variantId}>
                      {v.label}
                    </option>
                  ))}
                </Select>
                <Input
                  aria-label="Quantity"
                  placeholder="Qty"
                  className="h-8 font-mono text-xs"
                  value={l.qty}
                  onChange={(e) => setLines((cur) => cur.map((x) => (x.key === l.key ? { ...x, qty: e.target.value } : x)))}
                />
                <Input
                  aria-label="Unit price"
                  placeholder="Price"
                  className="h-8 font-mono text-xs"
                  value={l.unitPrice}
                  onChange={(e) => setLines((cur) => cur.map((x) => (x.key === l.key ? { ...x, unitPrice: e.target.value } : x)))}
                />
                <Input
                  aria-label="Tax percent"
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

          <Field label="Notes" htmlFor="qt-notes">
            <Textarea id="qt-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create quotation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConvertQuotationDialog({
  quotation,
  warehouses,
  open,
  onOpenChange,
}: {
  quotation: SalesQuotation;
  warehouses: InventoryWarehouse[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [warehouseId, setWarehouseId] = React.useState(warehouses[0]?.id ?? '');
  const [orderDate, setOrderDate] = React.useState(todayIso());
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!warehouseId) {
      setError('Select a fulfillment warehouse.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/sales/quotations/${quotation.id}/convert`, {
        warehouseId,
        orderDate,
        version: quotation.version,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      toast.success(`Quotation ${quotation.quoteNo} converted to sales order`);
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
      <DialogContent title={`Convert quotation — ${quotation.quoteNo}`} description="Create a draft sales order from this approved quotation.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="Fulfillment warehouse" htmlFor="cq-wh" required>
            <Select id="cq-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required>
              <option value="">Select warehouse...</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Order date" htmlFor="cq-date">
            <Input id="cq-date" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
          </Field>
          <Field label="Notes" htmlFor="cq-notes">
            <Textarea id="cq-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Convert to sales order
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateOrderDialog({
  open,
  onOpenChange,
  customers,
  warehouses,
  variants,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customers: CrmCustomerBrief[];
  warehouses: InventoryWarehouse[];
  variants: FlatVariantOption[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [customerId, setCustomerId] = React.useState('');
  const [warehouseId, setWarehouseId] = React.useState(warehouses[0]?.id ?? '');
  const [orderDate, setOrderDate] = React.useState(todayIso());
  const [currency, setCurrency] = React.useState('LKR');
  const [notes, setNotes] = React.useState('');
  const [lines, setLines] = React.useState<DraftLine[]>([
    {
      key: 'so-1',
      variantId: variants[0]?.variantId ?? '',
      qty: '1',
      unitPrice: variants[0]?.price ?? '0.00',
      discountPercent: '0',
      taxRate: '0',
    },
  ]);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const validLines = lines.filter((l) => l.variantId && Number(l.qty) > 0);
    if (!customerId || !warehouseId || validLines.length === 0) {
      setError('Customer, warehouse, and at least one product line are required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/sales/orders', {
        customerId,
        warehouseId,
        orderDate,
        currency: currency.trim().toUpperCase() || 'LKR',
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        lines: validLines.map((l) => ({
          variantId: l.variantId,
          qty: l.qty.trim(),
          ...(l.unitPrice.trim() ? { unitPrice: l.unitPrice.trim() } : {}),
          ...(Number(l.discountPercent) > 0 ? { discountPercent: l.discountPercent.trim() } : {}),
          ...(Number(l.taxRate) > 0 ? { taxRate: l.taxRate.trim() } : {}),
        })),
      });
      toast.success('Sales order created');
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
      <DialogContent title="New sales order" className="max-w-2xl">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer" htmlFor="so-cust" required>
              <Select id="so-cust" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
                <option value="">Select active customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customerCode} — {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Warehouse" htmlFor="so-wh" required>
              <Select id="so-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required>
                <option value="">Select warehouse...</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Order date" htmlFor="so-date" required>
              <Input id="so-date" type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} required />
            </Field>
            <Field label="Currency" htmlFor="so-cur" required>
              <Input id="so-cur" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} required />
            </Field>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Order lines</p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  setLines((cur) => [
                    ...cur,
                    {
                      key: `so-${Date.now()}-${cur.length}`,
                      variantId: variants[0]?.variantId ?? '',
                      qty: '1',
                      unitPrice: variants[0]?.price ?? '0.00',
                      discountPercent: '0',
                      taxRate: '0',
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add line
              </Button>
            </div>
            {lines.map((l) => (
              <div key={l.key} className="grid grid-cols-[1fr_4.5rem_5.5rem_4.5rem_auto] gap-1.5">
                <Select
                  className="h-8 text-xs"
                  value={l.variantId}
                  onChange={(e) => {
                    const found = variants.find((v) => v.variantId === e.target.value);
                    setLines((cur) =>
                      cur.map((x) =>
                        x.key === l.key
                          ? { ...x, variantId: e.target.value, unitPrice: found?.price ?? x.unitPrice }
                          : x,
                      ),
                    );
                  }}
                >
                  <option value="">Select item...</option>
                  {variants.map((v) => (
                    <option key={v.variantId} value={v.variantId}>
                      {v.label}
                    </option>
                  ))}
                </Select>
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
          <Field label="Notes" htmlFor="so-notes">
            <Textarea id="so-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create order
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeliverOrderDialog({ order, open, onOpenChange }: { order: SalesOrder; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [deliveryDate, setDeliveryDate] = React.useState(todayIso());
  const [notes, setNotes] = React.useState('');
  const [qtys, setQtys] = React.useState<Record<string, string>>(
    Object.fromEntries(
      order.lines.map((l) => {
        const rem = Math.max(0, Number(l.qtyOrdered) - Number(l.qtyDelivered));
        return [l.id, rem > 0 ? String(rem) : '0'];
      }),
    ),
  );
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const lines = order.lines
      .map((l) => ({ salesOrderLineId: l.id, qtyDelivered: (qtys[l.id] ?? '').trim() }))
      .filter((l) => Number(l.qtyDelivered) > 0);
    if (lines.length === 0) {
      setError('Enter a delivery quantity > 0 for at least one line.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/sales/deliveries', {
        salesOrderId: order.id,
        deliveryDate,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        lines,
      });
      toast.success(`Delivery posted for ${order.orderNo}`);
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
      <DialogContent title={`Post delivery — ${order.orderNo}`} description="Deduct stock and record fulfilled quantities.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="Delivery date" htmlFor="del-date" required>
            <Input id="del-date" type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} required />
          </Field>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Deliverable lines</p>
            {order.lines.map((l) => {
              const rem = Math.max(0, Number(l.qtyOrdered) - Number(l.qtyDelivered));
              return (
                <div key={l.id} className="grid grid-cols-[1fr_6rem] items-center gap-2 rounded border border-border p-2 text-xs">
                  <div>
                    <p className="font-medium">{l.description ?? l.variantId.slice(0, 8)}</p>
                    <p className="text-muted-foreground">
                      Ordered {formatDecimal(l.qtyOrdered)} · Delivered {formatDecimal(l.qtyDelivered)} · Remaining {rem}
                    </p>
                  </div>
                  <Input
                    aria-label="Quantity to deliver"
                    className="h-8 font-mono text-xs"
                    disabled={rem <= 0}
                    value={qtys[l.id] ?? '0'}
                    onChange={(e) => setQtys((cur) => ({ ...cur, [l.id]: e.target.value }))}
                  />
                </div>
              );
            })}
          </div>
          <Field label="Notes" htmlFor="del-notes">
            <Input id="del-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Post delivery
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SalesOrdersTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canView = can('sales.view');
  const canQuotesManage = can('sales.quotes.manage');
  const canQuotesApprove = can('sales.quotes.approve');
  const canOrdersManage = can('sales.orders.manage');
  const canCustomers = can('crm.customers.view');
  const canInventory = can('inventory.view');

  const [qtQuery, setQtQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [qtQ, setQtQ] = React.useState('');
  const [qtStatus, setQtStatus] = React.useState('');
  const [createQtOpen, setCreateQtOpen] = React.useState(false);
  const [convertQt, setConvertQt] = React.useState<SalesQuotation | null>(null);

  const [soQuery, setSoQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [soQ, setSoQ] = React.useState('');
  const [soStatus, setSoStatus] = React.useState('');
  const [createSoOpen, setCreateSoOpen] = React.useState(false);
  const [deliverSo, setDeliverSo] = React.useState<SalesOrder | null>(null);

  const customers = useQuery({
    queryKey: ['sales', 'customers', 'active'],
    enabled: canCustomers && (canQuotesManage || canOrdersManage),
    queryFn: async () => (await listOf<CrmCustomerBrief>('/crm/customers', { status: 'active', pageSize: 100 })).items,
  });

  const warehouses = useQuery({
    queryKey: ['inventory', 'warehouses', 'active'],
    enabled: canInventory && canOrdersManage,
    queryFn: async () => (await listOf<InventoryWarehouse>('/inventory/warehouses', { pageSize: 100 })).items,
  });

  const products = useQuery({
    queryKey: ['sales', 'products', 'lookup'],
    enabled: canInventory && (canQuotesManage || canOrdersManage),
    queryFn: async () => (await listOf<InventoryProduct>('/inventory/products', { pageSize: 100 })).items,
  });

  const variants = React.useMemo<FlatVariantOption[]>(() => {
    return (products.data ?? []).flatMap((p) =>
      p.variants
        .filter((v) => v.isActive)
        .map((v) => ({
          variantId: v.id,
          sku: v.sku,
          label: `${v.sku} — ${p.name}${p.variants.length > 1 ? ` (${v.name})` : ''}`,
          price: Number(v.effectiveSellingPrice ?? v.sellingPrice ?? p.sellingPrice).toFixed(2),
          isStockTracked: p.isStockTracked,
        })),
    );
  }, [products.data]);

  const customerMap = React.useMemo(
    () => new Map((customers.data ?? []).map((c) => [c.id, `${c.customerCode} · ${c.name}`])),
    [customers.data],
  );

  const quotations = useQuery({
    queryKey: ['sales', 'quotations', qtQuery, qtQ, qtStatus],
    enabled: canView,
    queryFn: () =>
      apiRequest<SalesQuotation[], PageMeta>('/sales/quotations', {
        query: {
          page: qtQuery.page,
          pageSize: qtQuery.pageSize,
          sort: qtQuery.sort,
          q: qtQ || undefined,
          status: qtStatus || undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  const orders = useQuery({
    queryKey: ['sales', 'orders', soQuery, soQ, soStatus],
    enabled: canView,
    queryFn: () =>
      apiRequest<SalesOrder[], PageMeta>('/sales/orders', {
        query: {
          page: soQuery.page,
          pageSize: soQuery.pageSize,
          sort: soQuery.sort,
          q: soQ || undefined,
          status: soStatus || undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  const handleQuoteAction = async (q: SalesQuotation, action: 'submit' | 'approve' | 'reject' | 'cancel') => {
    try {
      await api.post(`/sales/quotations/${q.id}/${action}`, { version: q.version });
      toast.success(`Quotation ${q.quoteNo} ${action === 'submit' ? 'submitted' : `${action}d`}`);
      await qc.invalidateQueries({ queryKey: ['sales'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const handleOrderAction = async (o: SalesOrder, action: 'confirm' | 'cancel') => {
    try {
      await api.post(`/sales/orders/${o.id}/${action}`, { version: o.version });
      toast.success(`Sales order ${o.orderNo} ${action === 'confirm' ? 'confirmed (stock reserved)' : 'cancelled'}`);
      await qc.invalidateQueries({ queryKey: ['sales'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const qtColumns: Column<SalesQuotation>[] = [
    { key: 'quoteNo', header: 'Quote #', sortKey: 'quoteNo', cell: (q) => <span className="font-mono text-xs font-medium">{q.quoteNo}</span> },
    {
      key: 'customer',
      header: 'Customer',
      cell: (q) => <span className="text-xs">{customerMap.get(q.customerId) ?? q.customerId.slice(0, 8)}</span>,
    },
    {
      key: 'dates',
      header: 'Date / Valid until',
      sortKey: 'quoteDate',
      cell: (q) => (
        <span className="text-xs">
          {formatDate(q.quoteDate)} → {formatDate(q.validUntil)}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      sortKey: 'totalAmount',
      className: 'text-right',
      cell: (q) => (
        <span className="font-mono text-xs font-semibold">
          {formatMoney(q.totalAmount)} {q.currency}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (q) => <StatusBadge status={q.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (q) => (
        <div className="flex justify-end gap-1">
          {canQuotesManage && (q.status === 'draft' || q.status === 'rejected') ? (
            <Button size="sm" variant="ghost" onClick={() => void handleQuoteAction(q, 'submit')}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Submit
            </Button>
          ) : null}
          {canQuotesApprove && (q.status === 'draft' || q.status === 'pending_approval') && !q.workflowInstanceId ? (
            <Button size="sm" variant="secondary" onClick={() => void handleQuoteAction(q, 'approve')}>
              <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              Approve
            </Button>
          ) : null}
          {canOrdersManage && (q.status === 'approved' || q.status === 'sent') ? (
            <Button size="sm" variant="secondary" onClick={() => setConvertQt(q)}>
              <ArrowRightCircle className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Convert
            </Button>
          ) : null}
          {canQuotesManage && q.status !== 'converted' && q.status !== 'cancelled' ? (
            <Button size="sm" variant="ghost" onClick={() => void handleQuoteAction(q, 'cancel')} title="Cancel quotation">
              <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const soColumns: Column<SalesOrder>[] = [
    { key: 'orderNo', header: 'Order #', sortKey: 'orderNo', cell: (o) => <span className="font-mono text-xs font-medium">{o.orderNo}</span> },
    {
      key: 'customer',
      header: 'Customer',
      cell: (o) => <span className="text-xs">{customerMap.get(o.customerId) ?? o.customerId.slice(0, 8)}</span>,
    },
    { key: 'orderDate', header: 'Order date', sortKey: 'orderDate', cell: (o) => <span className="text-xs">{formatDate(o.orderDate)}</span> },
    {
      key: 'total',
      header: 'Total',
      sortKey: 'totalAmount',
      className: 'text-right',
      cell: (o) => (
        <span className="font-mono text-xs font-semibold">
          {formatMoney(o.totalAmount)} {o.currency}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (o) => <StatusBadge status={o.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (o) => (
        <div className="flex justify-end gap-1">
          {canOrdersManage && o.status === 'draft' ? (
            <Button size="sm" variant="secondary" onClick={() => void handleOrderAction(o, 'confirm')}>
              <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              Confirm
            </Button>
          ) : null}
          {canOrdersManage && (o.status === 'confirmed' || o.status === 'partially_delivered') ? (
            <Button size="sm" variant="secondary" onClick={() => setDeliverSo(o)}>
              <Truck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Deliver
            </Button>
          ) : null}
          {canOrdersManage && (o.status === 'draft' || o.status === 'confirmed') ? (
            <Button size="sm" variant="ghost" onClick={() => void handleOrderAction(o, 'cancel')} title="Cancel order">
              <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  if (!canView) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">You do not have permission to view B2B sales documents.</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Quotations */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Sales Quotations</CardTitle>
          {canQuotesManage ? (
            <Button size="sm" onClick={() => setCreateQtOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New quotation
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchBox
            value={qtQ}
            onChange={(v) => {
              setQtQ(v);
              setQtQuery((p) => ({ ...p, page: 1 }));
            }}
            placeholder="Search quote number..."
            label="Search quotations"
          />
          <Select
            aria-label="Filter quotations by status"
            className="sm:w-44"
            value={qtStatus}
            onChange={(e) => {
              setQtStatus(e.target.value);
              setQtQuery((p) => ({ ...p, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="pending_approval">Pending approval</option>
            <option value="approved">Approved</option>
            <option value="converted">Converted</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </Select>
        </div>
        <DataTable
          caption="Sales Quotations"
          columns={qtColumns}
          rows={quotations.data?.data}
          meta={quotations.data?.meta}
          query={qtQuery}
          onQueryChange={(patch) => setQtQuery((p) => ({ ...p, ...patch }))}
          loading={quotations.isFetching}
          error={quotations.error}
          onRetry={() => void quotations.refetch()}
          rowKey={(q) => q.id}
          emptyTitle="No sales quotations"
        />
      </Card>

      {/* Sales Orders */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Sales Orders</CardTitle>
          {canOrdersManage ? (
            <Button size="sm" onClick={() => setCreateSoOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New sales order
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchBox
            value={soQ}
            onChange={(v) => {
              setSoQ(v);
              setSoQuery((p) => ({ ...p, page: 1 }));
            }}
            placeholder="Search order number..."
            label="Search sales orders"
          />
          <Select
            aria-label="Filter orders by status"
            className="sm:w-44"
            value={soStatus}
            onChange={(e) => {
              setSoStatus(e.target.value);
              setSoQuery((p) => ({ ...p, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="confirmed">Confirmed</option>
            <option value="partially_delivered">Partially delivered</option>
            <option value="delivered">Delivered</option>
            <option value="invoiced">Invoiced</option>
            <option value="cancelled">Cancelled</option>
          </Select>
        </div>
        <DataTable
          caption="Sales Orders"
          columns={soColumns}
          rows={orders.data?.data}
          meta={orders.data?.meta}
          query={soQuery}
          onQueryChange={(patch) => setSoQuery((p) => ({ ...p, ...patch }))}
          loading={orders.isFetching}
          error={orders.error}
          onRetry={() => void orders.refetch()}
          rowKey={(o) => o.id}
          emptyTitle="No sales orders"
        />
      </Card>

      {createQtOpen ? (
        <CreateQuotationDialog open onOpenChange={setCreateQtOpen} customers={customers.data ?? []} variants={variants} />
      ) : null}
      {convertQt ? (
        <ConvertQuotationDialog
          key={convertQt.id}
          quotation={convertQt}
          warehouses={warehouses.data ?? []}
          open
          onOpenChange={(o) => !o && setConvertQt(null)}
        />
      ) : null}
      {createSoOpen ? (
        <CreateOrderDialog
          open
          onOpenChange={setCreateSoOpen}
          customers={customers.data ?? []}
          warehouses={warehouses.data ?? []}
          variants={variants}
        />
      ) : null}
      {deliverSo ? (
        <DeliverOrderDialog key={deliverSo.id} order={deliverSo} open onOpenChange={(o) => !o && setDeliverSo(null)} />
      ) : null}
    </div>
  );
}
