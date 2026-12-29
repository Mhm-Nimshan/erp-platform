'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Barcode,
  CloudOff,
  CloudUpload,
  PauseCircle,
  Play,
  Plus,
  Printer,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import * as React from 'react';
import type { CrmCustomerBrief } from '@/components/crm/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { CompanyDetail } from '@/lib/types';
import { formatDateTime, formatDecimal, formatMoney } from '@/lib/utils';
import type {
  BarcodeLookupResult,
  InventoryProduct,
  OfflineQueuedSale,
  OfflineSyncResponse,
  PosPaymentMethod,
  PosReceiptPayload,
  PosRegister,
  PosSale,
  PosShift,
} from './types';

const OFFLINE_QUEUE_KEY = 'erp_pos_offline_queue_v1';

interface CartItem {
  variantId: string;
  sku: string;
  name: string;
  qty: number;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
}

interface PaymentEntry {
  key: string;
  method: PosPaymentMethod;
  amount: string;
  reference: string;
}

function readOfflineQueue(): OfflineQueuedSale[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OfflineQueuedSale[]) : [];
  } catch {
    return [];
  }
}

function writeOfflineQueue(items: OfflineQueuedSale[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
  } catch {
    /* ignore storage quota errors */
  }
}

function computeCartTotals(
  cart: CartItem[],
  cartDiscountMode: 'amount' | 'percent',
  cartDiscountValue: string,
) {
  let subtotal = 0;
  let lineDiscountTotal = 0;
  const lineBases: { netAfterLineDisc: number; taxRate: number }[] = [];

  for (const item of cart) {
    const qty = Math.max(0, item.qty);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    const discPct = Math.min(100, Math.max(0, Number(item.discountPercent) || 0));
    const taxRate = Math.min(100, Math.max(0, Number(item.taxRate) || 0));
    const gross = qty * price;
    const lineDisc = (gross * discPct) / 100;
    subtotal += gross;
    lineDiscountTotal += lineDisc;
    lineBases.push({ netAfterLineDisc: gross - lineDisc, taxRate });
  }

  const afterLine = Math.max(0, subtotal - lineDiscountTotal);
  const rawCartDisc = Math.max(0, Number(cartDiscountValue) || 0);
  const cartDiscount =
    cartDiscountMode === 'percent'
      ? (afterLine * Math.min(100, rawCartDisc)) / 100
      : Math.min(afterLine, rawCartDisc);

  let taxAmount = 0;
  for (const lb of lineBases) {
    const share = afterLine > 0 ? lb.netAfterLineDisc / afterLine : 0;
    const taxable = Math.max(0, lb.netAfterLineDisc - cartDiscount * share);
    taxAmount += (taxable * lb.taxRate) / 100;
  }

  const totalDiscount = lineDiscountTotal + cartDiscount;
  const grandTotal = Math.max(0, subtotal - totalDiscount + taxAmount);

  return {
    subtotal,
    discountAmount: totalDiscount,
    taxAmount,
    grandTotal,
  };
}

function OpenShiftDialog({
  open,
  onOpenChange,
  registers,
  onOpened,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  registers: PosRegister[];
  onOpened: (shift: PosShift) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [registerId, setRegisterId] = React.useState(registers[0]?.id ?? '');
  const [openingFloat, setOpeningFloat] = React.useState('1000.00');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!registerId) {
      setError('Please select a register.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post<PosShift>('/pos/shifts', {
        registerId,
        openingFloat: openingFloat.trim() || '0',
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      toast.success(`Shift ${res.data.shiftNo} opened`);
      await qc.invalidateQueries({ queryKey: ['pos'] });
      onOpened(res.data);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Open POS shift" description="Select a register and count the opening cash float.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="Register" htmlFor="os-reg" required>
            <Select id="os-reg" value={registerId} onChange={(e) => setRegisterId(e.target.value)} required>
              {registers.length === 0 ? <option value="">No active registers found</option> : null}
              {registers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} — {r.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Opening float" htmlFor="os-float" required>
            <Input id="os-float" value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} required />
          </Field>
          <Field label="Notes" htmlFor="os-notes">
            <Input id="os-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional shift note" />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting} disabled={registers.length === 0}>
              Open shift
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReceiptDialog({
  sale,
  open,
  onOpenChange,
}: {
  sale: PosSale;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const toast = useToast();
  const [reprintData, setReprintData] = React.useState<PosReceiptPayload | null>(null);
  const [reprinting, setReprinting] = React.useState(false);

  const handleReprint = async () => {
    setReprinting(true);
    try {
      const res = await api.post<PosReceiptPayload>(`/pos/sales/${sale.id}/reprint`, { reason: 'Cashier receipt reprint' });
      setReprintData(res.data);
      toast.success('Receipt generated for reprint');
    } catch (err) {
      toast.error(err);
    } finally {
      setReprinting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Receipt — ${sale.receiptNo}`} description={`Sold at ${formatDateTime(sale.soldAt)}`} className="max-w-md">
        <div className="space-y-3 text-sm">
          {reprintData ? (
            <pre className="max-h-80 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
              {reprintData.renderedText}
            </pre>
          ) : (
            <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3 font-mono text-xs">
              <div className="flex justify-between border-b border-border pb-2">
                <span>Receipt #</span>
                <span className="font-semibold">{sale.receiptNo}</span>
              </div>
              <div className="space-y-1">
                {sale.lines.map((l) => (
                  <div key={l.id} className="flex justify-between">
                    <span>
                      {formatDecimal(l.qty)} × {formatMoney(l.unitPrice)}
                    </span>
                    <span>{formatMoney(l.lineTotal)}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1 border-t border-border pt-2">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>
                    {formatMoney(sale.subtotal)} {sale.currency}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span>
                    -{formatMoney(sale.discountAmount)} {sale.currency}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Tax</span>
                  <span>
                    {formatMoney(sale.taxAmount)} {sale.currency}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-bold">
                  <span>TOTAL</span>
                  <span>
                    {formatMoney(sale.totalAmount)} {sale.currency}
                  </span>
                </div>
                <div className="flex justify-between text-success">
                  <span>Change Due</span>
                  <span>
                    {formatMoney(sale.changeDue)} {sale.currency}
                  </span>
                </div>
                {Number(sale.loyaltyEarned) > 0 ? (
                  <div className="flex justify-between text-primary">
                    <span>Loyalty Points Earned</span>
                    <span>+{formatDecimal(sale.loyaltyEarned)}</span>
                  </div>
                ) : null}
              </div>
              {sale.payments.length > 0 ? (
                <div className="space-y-0.5 border-t border-border pt-2">
                  <p className="font-semibold">Payments</p>
                  {sale.payments.map((p) => (
                    <div key={p.id} className="flex justify-between">
                      <span>{p.method.replace(/_/g, ' ')}</span>
                      <span>{formatMoney(p.amount)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={() => void handleReprint()} loading={reprinting}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              Reprint receipt
            </Button>
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function HeldSalesDialog({
  open,
  onOpenChange,
  shiftId,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  shiftId: string;
  onCompleted: (sale: PosSale) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const held = useQuery({
    queryKey: ['pos', 'sales', 'held'],
    queryFn: async () => (await listOf<PosSale>('/pos/sales', { status: 'held', pageSize: 50 })).items,
  });

  const handleComplete = async (s: PosSale) => {
    setBusyId(s.id);
    try {
      const res = await api.post<PosSale>(`/pos/sales/${s.id}/complete`, {
        ...(shiftId ? { shiftId } : {}),
        payments: [{ method: 'cash', amount: s.totalAmount }],
      });
      toast.success(`Held sale ${res.data.receiptNo} completed`);
      await qc.invalidateQueries({ queryKey: ['pos'] });
      onCompleted(res.data);
      onOpenChange(false);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleVoid = async (s: PosSale) => {
    setBusyId(s.id);
    try {
      await api.post(`/pos/sales/${s.id}/void`, {});
      toast.success(`Held sale ${s.receiptNo} voided`);
      await qc.invalidateQueries({ queryKey: ['pos'] });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Held POS carts" description="Resume and settle a held cart (cash exact amount) or void it." className="max-w-xl">
        <div className="space-y-2">
          {(held.data ?? []).length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No held carts right now.</p>
          ) : (
            (held.data ?? []).map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm">
                <div>
                  <p className="font-mono text-xs font-semibold">{s.receiptNo}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.lines.length} line(s) · {formatDateTime(s.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold">
                    {formatMoney(s.totalAmount)} {s.currency}
                  </span>
                  <Button size="sm" onClick={() => void handleComplete(s)} loading={busyId === s.id}>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    Pay cash
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void handleVoid(s)} disabled={busyId === s.id}>
                    <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PosTerminalTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canCreateSale = can('pos.sales.create');
  const canShifts = can('pos.shifts.manage');
  const canInventory = can('inventory.view');
  const canCustomers = can('crm.customers.view');

  const company = useQuery({
    queryKey: ['company', 'detail'],
    queryFn: async () => (await api.get<CompanyDetail>('/company')).data,
  });

  const registers = useQuery({
    queryKey: ['pos', 'registers', 'active'],
    enabled: canShifts,
    queryFn: async () => (await listOf<PosRegister>('/pos/registers', { pageSize: 100 })).items,
  });

  const openShifts = useQuery({
    queryKey: ['pos', 'shifts', 'open'],
    enabled: canShifts,
    queryFn: async () => (await listOf<PosShift>('/pos/shifts', { status: 'open', pageSize: 50 })).items,
  });

  const [selectedShiftId, setSelectedShiftId] = React.useState('');
  const activeShift = React.useMemo(() => {
    const list = openShifts.data ?? [];
    return list.find((s) => s.id === selectedShiftId) ?? list[0] ?? null;
  }, [openShifts.data, selectedShiftId]);

  const [openShiftModal, setOpenShiftModal] = React.useState(false);
  const [heldModalOpen, setHeldModalOpen] = React.useState(false);
  const [receiptSale, setReceiptSale] = React.useState<PosSale | null>(null);

  // Product search & barcode scan
  const [barcodeInput, setBarcodeInput] = React.useState('');
  const [scanning, setScanning] = React.useState(false);
  const [productSearch, setProductSearch] = React.useState('');

  const products = useQuery({
    queryKey: ['pos', 'catalog', productSearch],
    enabled: canInventory,
    queryFn: async () =>
      (await listOf<InventoryProduct>('/inventory/products', { q: productSearch || undefined, pageSize: 30 })).items,
  });

  const customers = useQuery({
    queryKey: ['pos', 'customers', 'active'],
    enabled: canCustomers,
    queryFn: async () => (await listOf<CrmCustomerBrief>('/crm/customers', { status: 'active', pageSize: 100 })).items,
  });

  // Cart state
  const [customerId, setCustomerId] = React.useState('');
  const [cart, setCart] = React.useState<CartItem[]>([]);
  const [cartDiscountMode, setCartDiscountMode] = React.useState<'amount' | 'percent'>('amount');
  const [cartDiscountValue, setCartDiscountValue] = React.useState('');
  const [payments, setPayments] = React.useState<PaymentEntry[]>([
    { key: 'pay-1', method: 'cash', amount: '', reference: '' },
  ]);
  const [submitting, setSubmitting] = React.useState(false);

  // Offline queue state
  const [offlineQueue, setOfflineQueue] = React.useState<OfflineQueuedSale[]>(() => readOfflineQueue());
  const [syncingOffline, setSyncingOffline] = React.useState(false);
  const [lastSyncResult, setLastSyncResult] = React.useState<OfflineSyncResponse | null>(null);

  const currency = company.data?.baseCurrency ?? 'LKR';
  const totals = React.useMemo(
    () => computeCartTotals(cart, cartDiscountMode, cartDiscountValue),
    [cart, cartDiscountMode, cartDiscountValue],
  );
  const paidTotal = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const remainingDue = Math.max(0, totals.grandTotal - paidTotal);
  const changeDue = Math.max(0, paidTotal - totals.grandTotal);

  const addVariantToCart = (v: { variantId: string; sku: string; name: string; price: string }) => {
    setCart((cur) => {
      const idx = cur.findIndex((i) => i.variantId === v.variantId);
      if (idx >= 0) {
        return cur.map((item, i) => (i === idx ? { ...item, qty: item.qty + 1 } : item));
      }
      return [
        ...cur,
        {
          variantId: v.variantId,
          sku: v.sku,
          name: v.name,
          qty: 1,
          unitPrice: formatDecimal(v.price) === '-' ? '0.00' : Number(v.price).toFixed(2),
          discountPercent: '0',
          taxRate: '0',
        },
      ];
    });
  };

  const handleBarcodeScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    setScanning(true);
    try {
      const res = await api.get<BarcodeLookupResult>(`/inventory/barcodes/${encodeURIComponent(code)}`);
      const found = res.data;
      addVariantToCart({
        variantId: found.variant.id,
        sku: found.variant.sku,
        name: `${found.product.name} (${found.variant.name})`,
        price: found.variant.effectiveSellingPrice,
      });
      toast.success(`Scanned ${found.variant.sku}`);
      setBarcodeInput('');
    } catch {
      // Fall back to filtering catalog by typed code
      setProductSearch(code);
      toast.info(`No exact barcode match for "${code}"; filtering catalog instead.`);
    } finally {
      setScanning(false);
    }
  };

  const buildSaleLinesAndPayments = () => {
    const lines = cart.map((c) => ({
      variantId: c.variantId,
      qty: String(c.qty),
      unitPrice: Number(c.unitPrice || 0).toFixed(2),
      ...(Number(c.discountPercent) > 0 ? { discountPercent: String(Number(c.discountPercent)) } : {}),
      ...(Number(c.taxRate) > 0 ? { taxRate: String(Number(c.taxRate)) } : {}),
    }));
    const validPayments = payments
      .filter((p) => (Number(p.amount) || 0) > 0)
      .map((p) => ({
        method: p.method,
        amount: Number(p.amount).toFixed(2),
        ...(p.reference.trim() ? { reference: p.reference.trim() } : {}),
      }));
    const discountPatch =
      Number(cartDiscountValue) > 0
        ? cartDiscountMode === 'percent'
          ? { cartDiscountPercent: String(Number(cartDiscountValue)) }
          : { cartDiscountAmount: Number(cartDiscountValue).toFixed(2) }
        : {};
    return { lines, validPayments, discountPatch };
  };

  const resetCart = () => {
    setCart([]);
    setCartDiscountValue('');
    setCustomerId('');
    setPayments([{ key: `pay-${Date.now()}`, method: 'cash', amount: '', reference: '' }]);
  };

  const handleCheckout = async (hold: boolean) => {
    if (!activeShift) {
      toast.error('Please open or select an active POS shift first.');
      return;
    }
    if (cart.length === 0) {
      toast.error('Add at least one item to the cart.');
      return;
    }
    const { lines, validPayments, discountPatch } = buildSaleLinesAndPayments();
    if (!hold && validPayments.length === 0) {
      toast.error('Enter at least one payment amount.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post<PosSale>('/pos/sales', {
        shiftId: activeShift.id,
        ...(customerId ? { customerId } : {}),
        currency,
        deviceId: 'web-pos-terminal',
        ...discountPatch,
        hold,
        lines,
        ...(hold ? {} : { payments: validPayments }),
      });
      toast.success(hold ? `Cart held as ${res.data.receiptNo}` : `Sale ${res.data.receiptNo} completed`);
      await qc.invalidateQueries({ queryKey: ['pos'] });
      resetCart();
      if (!hold) setReceiptSale(res.data);
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleQueueOffline = () => {
    if (!activeShift) {
      toast.error('Select an active shift so the offline sale is tied to a shift.');
      return;
    }
    if (cart.length === 0) {
      toast.error('Add at least one item to the cart.');
      return;
    }
    const { lines, validPayments, discountPatch } = buildSaleLinesAndPayments();
    if (validPayments.length === 0) {
      toast.error('Enter payment amounts before queuing an offline sale.');
      return;
    }
    const item: OfflineQueuedSale = {
      id: crypto.randomUUID(),
      shiftId: activeShift.id,
      deviceId: 'web-pos-offline',
      soldAt: new Date().toISOString(),
      ...(customerId ? { customerId } : {}),
      currency,
      ...discountPatch,
      lines,
      payments: validPayments,
      previewTotal: totals.grandTotal.toFixed(2),
      itemCount: cart.reduce((s, c) => s + c.qty, 0),
    };
    const next = [...offlineQueue, item];
    setOfflineQueue(next);
    writeOfflineQueue(next);
    resetCart();
    toast.info(`Sale queued offline (${next.length} pending sync)`);
  };

  const handleSyncOfflineQueue = async () => {
    if (offlineQueue.length === 0) return;
    setSyncingOffline(true);
    try {
      const payload = {
        sales: offlineQueue.map(({ previewTotal: _pt, itemCount: _ic, ...sale }) => sale),
      };
      const res = await api.post<OfflineSyncResponse>('/pos/sync', payload);
      setLastSyncResult(res.data);
      const syncedIds = new Set(res.data.results.map((r) => r.id));
      const remaining = offlineQueue.filter((item) => !syncedIds.has(item.id));
      setOfflineQueue(remaining);
      writeOfflineQueue(remaining);
      toast.success(
        `Synced ${res.data.processed}: ${res.data.created} created, ${res.data.duplicates} duplicate, ${res.data.conflicts} conflict`,
      );
      await qc.invalidateQueries({ queryKey: ['pos'] });
    } catch (err) {
      toast.error(err);
    } finally {
      setSyncingOffline(false);
    }
  };

  if (!canCreateSale) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">You do not have permission to operate the POS Terminal.</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Shift & Offline Bar */}
      <Card>
        <CardContent className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Active shift:</span>
            {canShifts ? (
              <>
                <Select
                  aria-label="Select open POS shift"
                  className="h-8 w-64 text-xs"
                  value={activeShift?.id ?? ''}
                  onChange={(e) => setSelectedShiftId(e.target.value)}
                >
                  {(openShifts.data ?? []).length === 0 ? <option value="">No open shift</option> : null}
                  {(openShifts.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shiftNo} · {s.register.code} ({s.register.name})
                    </option>
                  ))}
                </Select>
                <Button size="sm" variant="secondary" onClick={() => setOpenShiftModal(true)}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Open shift
                </Button>
              </>
            ) : (
              <Badge tone="warning">Requires pos.shifts.manage to select shift</Badge>
            )}
            {activeShift ? (
              <Badge tone="success">
                Float {formatMoney(activeShift.openingFloat)} {currency}
              </Badge>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setHeldModalOpen(true)}>
              <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Held carts
            </Button>
            <Button
              size="sm"
              variant={offlineQueue.length > 0 ? 'default' : 'secondary'}
              disabled={offlineQueue.length === 0}
              loading={syncingOffline}
              onClick={() => void handleSyncOfflineQueue()}
            >
              <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
              Sync offline ({offlineQueue.length})
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Offline Sync Result Banner */}
      {lastSyncResult ? (
        <Card className="border-primary/40">
          <CardContent className="space-y-2 py-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex flex-wrap items-center gap-2 font-medium">
                <span>Last offline sync:</span>
                <Badge tone="success">Created: {lastSyncResult.created}</Badge>
                <Badge tone="neutral">Duplicate: {lastSyncResult.duplicates}</Badge>
                <Badge tone={lastSyncResult.conflicts > 0 ? 'danger' : 'neutral'}>Conflicts: {lastSyncResult.conflicts}</Badge>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setLastSyncResult(null)}>
                Dismiss
              </Button>
            </div>
            <div className="grid gap-1">
              {lastSyncResult.results.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between rounded bg-muted/40 px-2 py-1 font-mono">
                  <span>
                    {r.receiptNo} ({r.id.slice(0, 8)}...)
                  </span>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={r.status === 'conflict' ? 'conflict' : 'synced'} />
                    <span>{r.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Main 2-column POS Terminal */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Barcode + Product Catalog */}
        <div className="space-y-4 lg:col-span-7">
          <Card>
            <CardContent className="space-y-3">
              <form onSubmit={(e) => void handleBarcodeScan(e)} className="flex gap-2">
                <div className="relative flex-1">
                  <Barcode className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <Input
                    aria-label="Scan barcode"
                    placeholder="Scan barcode and press Enter..."
                    className="pl-8"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="secondary" loading={scanning}>
                  Scan
                </Button>
              </form>

              <Input
                type="search"
                aria-label="Search inventory products"
                placeholder="Search products by name, code, or SKU..."
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
              />

              {!canInventory ? (
                <p className="text-xs text-muted-foreground">Inventory view permission is required to browse products.</p>
              ) : (
                <div className="grid max-h-[34rem] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {(products.data ?? []).flatMap((p) =>
                    p.variants
                      .filter((v) => v.isActive)
                      .map((v) => {
                        const price = v.effectiveSellingPrice ?? v.sellingPrice ?? p.sellingPrice;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() =>
                              addVariantToCart({
                                variantId: v.id,
                                sku: v.sku,
                                name: p.variants.length > 1 ? `${p.name} — ${v.name}` : p.name,
                                price,
                              })
                            }
                            className="flex flex-col justify-between rounded-md border border-border bg-card p-3 text-left transition-colors hover:border-primary hover:bg-muted/40"
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-medium leading-snug">{p.name}</span>
                                <span className="shrink-0 font-mono text-xs font-semibold text-primary">
                                  {formatMoney(price)} {currency}
                                </span>
                              </div>
                              <p className="mt-1 font-mono text-xs text-muted-foreground">
                                {v.sku}
                                {p.variants.length > 1 ? ` · ${v.name}` : ''}
                              </p>
                            </div>
                            <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                              <span>{p.category?.name ?? 'General'}</span>
                              <Badge tone="neutral">{p.unit.code}</Badge>
                            </div>
                          </button>
                        );
                      }),
                  )}
                  {!products.isPending && (products.data ?? []).length === 0 ? (
                    <p className="col-span-2 py-8 text-center text-sm text-muted-foreground">
                      No matching inventory products found.
                    </p>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Pending Offline Queue Preview */}
          {offlineQueue.length > 0 ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <CloudOff className="h-4 w-4 text-warning" aria-hidden="true" />
                  Queued Offline Sales ({offlineQueue.length})
                </CardTitle>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setOfflineQueue([]);
                    writeOfflineQueue([]);
                  }}
                >
                  Clear queue
                </Button>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                {offlineQueue.map((o) => (
                  <div key={o.id} className="flex items-center justify-between rounded border border-border px-2.5 py-1.5 font-mono">
                    <span>
                      {o.id.slice(0, 8)} · {o.itemCount} item(s) · {formatDateTime(o.soldAt)}
                    </span>
                    <span className="font-semibold">
                      {formatMoney(o.previewTotal)} {o.currency}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>

        {/* Right: Cart, Discounts & Split Payments */}
        <div className="space-y-4 lg:col-span-5">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                Current Cart ({cart.reduce((s, c) => s + c.qty, 0)})
              </CardTitle>
              {cart.length > 0 ? (
                <Button size="sm" variant="ghost" onClick={resetCart}>
                  Clear
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Optional Customer */}
              {canCustomers ? (
                <Field label="Customer (optional, earns loyalty)" htmlFor="pos-cust">
                  <Select id="pos-cust" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                    <option value="">Walk-in customer</option>
                    {(customers.data ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.customerCode} — {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}

              {/* Cart Items */}
              {cart.length === 0 ? (
                <div className="rounded-md border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
                  Scan a barcode or click a product to add items.
                </div>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {cart.map((item) => {
                    const gross = item.qty * (Number(item.unitPrice) || 0);
                    const net = gross * (1 - (Number(item.discountPercent) || 0) / 100);
                    const total = net * (1 + (Number(item.taxRate) || 0) / 100);
                    return (
                      <div key={item.variantId} className="space-y-2 rounded-md border border-border p-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-medium text-foreground">{item.name}</p>
                            <p className="font-mono text-[11px] text-muted-foreground">{item.sku}</p>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="font-mono font-semibold">{formatMoney(total)}</span>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 w-6 p-0"
                              aria-label={`Remove ${item.name}`}
                              onClick={() => setCart((cur) => cur.filter((x) => x.variantId !== item.variantId))}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          <div>
                            <span className="text-[10px] text-muted-foreground">Qty</span>
                            <Input
                              type="number"
                              min={1}
                              step={1}
                              className="h-7 px-2 text-xs"
                              value={item.qty}
                              onChange={(e) => {
                                const nextQty = Math.max(1, Number(e.target.value) || 1);
                                setCart((cur) => cur.map((x) => (x.variantId === item.variantId ? { ...x, qty: nextQty } : x)));
                              }}
                            />
                          </div>
                          <div>
                            <span className="text-[10px] text-muted-foreground">Price</span>
                            <Input
                              className="h-7 px-2 font-mono text-xs"
                              value={item.unitPrice}
                              onChange={(e) =>
                                setCart((cur) => cur.map((x) => (x.variantId === item.variantId ? { ...x, unitPrice: e.target.value } : x)))
                              }
                            />
                          </div>
                          <div>
                            <span className="text-[10px] text-muted-foreground">Disc %</span>
                            <Input
                              className="h-7 px-2 font-mono text-xs"
                              value={item.discountPercent}
                              onChange={(e) =>
                                setCart((cur) =>
                                  cur.map((x) => (x.variantId === item.variantId ? { ...x, discountPercent: e.target.value } : x)),
                                )
                              }
                            />
                          </div>
                          <div>
                            <span className="text-[10px] text-muted-foreground">Tax %</span>
                            <Input
                              className="h-7 px-2 font-mono text-xs"
                              value={item.taxRate}
                              onChange={(e) =>
                                setCart((cur) => cur.map((x) => (x.variantId === item.variantId ? { ...x, taxRate: e.target.value } : x)))
                              }
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Cart-level Discount */}
              <div className="grid grid-cols-[1fr_7rem] gap-2 border-t border-border pt-3">
                <Select
                  aria-label="Cart discount type"
                  className="h-8 text-xs"
                  value={cartDiscountMode}
                  onChange={(e) => setCartDiscountMode(e.target.value as 'amount' | 'percent')}
                >
                  <option value="amount">Cart discount (amount)</option>
                  <option value="percent">Cart discount (%)</option>
                </Select>
                <Input
                  aria-label="Cart discount value"
                  className="h-8 font-mono text-xs"
                  placeholder="0.00"
                  value={cartDiscountValue}
                  onChange={(e) => setCartDiscountValue(e.target.value)}
                />
              </div>

              {/* Totals Summary */}
              <div className="space-y-1 rounded-md bg-muted/40 p-3 font-mono text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>
                    {formatMoney(totals.subtotal)} {currency}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Discount</span>
                  <span>
                    -{formatMoney(totals.discountAmount)} {currency}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Tax</span>
                  <span>
                    {formatMoney(totals.taxAmount)} {currency}
                  </span>
                </div>
                <div className="flex justify-between border-t border-border pt-1.5 text-sm font-bold">
                  <span>TOTAL</span>
                  <span>
                    {formatMoney(totals.grandTotal)} {currency}
                  </span>
                </div>
              </div>

              {/* Split Payments */}
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Payments (Split supported)</span>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        const first = payments[0];
                        if (first) {
                          setPayments([{ ...first, amount: totals.grandTotal.toFixed(2) }]);
                        }
                      }}
                    >
                      Exact
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() =>
                        setPayments((cur) => [
                          ...cur,
                          {
                            key: `pay-${Date.now()}-${cur.length}`,
                            method: 'card',
                            amount: remainingDue > 0 ? remainingDue.toFixed(2) : '',
                            reference: '',
                          },
                        ])
                      }
                    >
                      + Split
                    </Button>
                  </div>
                </div>

                {payments.map((p) => (
                  <div key={p.key} className="grid grid-cols-[7.5rem_1fr_auto] gap-1.5">
                    <Select
                      aria-label="Payment method"
                      className="h-8 text-xs"
                      value={p.method}
                      onChange={(e) =>
                        setPayments((cur) =>
                          cur.map((x) => (x.key === p.key ? { ...x, method: e.target.value as PosPaymentMethod } : x)),
                        )
                      }
                    >
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="bank_transfer">Bank transfer</option>
                      <option value="digital">Digital</option>
                    </Select>
                    <Input
                      aria-label="Payment amount"
                      className="h-8 font-mono text-xs"
                      placeholder="Amount"
                      value={p.amount}
                      onChange={(e) =>
                        setPayments((cur) => cur.map((x) => (x.key === p.key ? { ...x, amount: e.target.value } : x)))
                      }
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 w-8 p-0"
                      disabled={payments.length <= 1}
                      onClick={() => setPayments((cur) => cur.filter((x) => x.key !== p.key))}
                    >
                      ×
                    </Button>
                  </div>
                ))}

                <div className="flex justify-between font-mono text-xs">
                  <span className="text-muted-foreground">
                    Paid: {formatMoney(paidTotal)} {currency}
                  </span>
                  {remainingDue > 0.005 ? (
                    <span className="text-destructive">Due: {formatMoney(remainingDue)}</span>
                  ) : (
                    <span className="font-semibold text-success">Change: {formatMoney(changeDue)}</span>
                  )}
                </div>
              </div>

              {/* Checkout Actions */}
              <div className="grid gap-2 pt-1">
                <Button
                  className="w-full"
                  disabled={!activeShift || cart.length === 0 || remainingDue > 0.005}
                  loading={submitting}
                  onClick={() => void handleCheckout(false)}
                >
                  Complete sale ({formatMoney(totals.grandTotal)} {currency})
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    disabled={!activeShift || cart.length === 0 || submitting}
                    onClick={() => void handleCheckout(true)}
                  >
                    <PauseCircle className="h-4 w-4" aria-hidden="true" />
                    Hold cart
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!activeShift || cart.length === 0 || remainingDue > 0.005 || submitting}
                    onClick={handleQueueOffline}
                  >
                    <CloudOff className="h-4 w-4" aria-hidden="true" />
                    Queue offline
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {openShiftModal ? (
        <OpenShiftDialog
          open
          onOpenChange={setOpenShiftModal}
          registers={registers.data ?? []}
          onOpened={(shift) => setSelectedShiftId(shift.id)}
        />
      ) : null}

      {heldModalOpen ? (
        <HeldSalesDialog
          open
          onOpenChange={setHeldModalOpen}
          shiftId={activeShift?.id ?? ''}
          onCompleted={(s) => setReceiptSale(s)}
        />
      ) : null}

      {receiptSale ? (
        <ReceiptDialog key={receiptSale.id} sale={receiptSale} open onOpenChange={(o) => !o && setReceiptSale(null)} />
      ) : null}
    </div>
  );
}
