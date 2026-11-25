'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownUp, CheckCircle2, Lock, Plus, Printer, RotateCcw, ShieldCheck, XCircle } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useBranchChoices } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { formatDateTime, formatDecimal } from '@/lib/utils';
import type {
  InventoryWarehouse,
  PosPaymentMethod,
  PosReceiptPayload,
  PosRefund,
  PosRegister,
  PosSale,
  PosShift,
} from './types';

function CreateRegisterDialog({
  open,
  onOpenChange,
  branches,
  warehouses,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  branches: { id: string; name: string }[];
  warehouses: InventoryWarehouse[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [branchId, setBranchId] = React.useState(branches[0]?.id ?? '');
  const [warehouseId, setWarehouseId] = React.useState(warehouses[0]?.id ?? '');
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!branchId || !warehouseId || !code.trim() || !name.trim()) {
      setError('Branch, warehouse, code, and name are required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/pos/registers', {
        branchId,
        warehouseId,
        code: code.trim().toUpperCase(),
        name: name.trim(),
      });
      toast.success('POS register created');
      await qc.invalidateQueries({ queryKey: ['pos'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New POS register" description="Link a point-of-sale counter to a branch and stock warehouse.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Code" htmlFor="reg-code" required>
              <Input id="reg-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="REG-01" required />
            </Field>
            <Field label="Name" htmlFor="reg-name" required>
              <Input id="reg-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Front Counter 1" required />
            </Field>
          </div>
          <Field label="Branch" htmlFor="reg-br" required>
            <Select id="reg-br" value={branchId} onChange={(e) => setBranchId(e.target.value)} required>
              <option value="">Select branch...</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Warehouse" htmlFor="reg-wh" required>
            <Select id="reg-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required>
              <option value="">Select warehouse...</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </Select>
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create register
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CashMovementDialog({ shift, open, onOpenChange }: { shift: PosShift; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [kind, setKind] = React.useState<'cash_in' | 'cash_out'>('cash_in');
  const [amount, setAmount] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!amount.trim() || reason.trim().length < 2) {
      setError('Positive amount and reason (min 2 chars) are required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/pos/shifts/${shift.id}/cash-movements`, {
        kind,
        amount: amount.trim(),
        reason: reason.trim(),
      });
      toast.success('Cash movement recorded');
      await qc.invalidateQueries({ queryKey: ['pos'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Cash movement — ${shift.shiftNo}`} description={`${shift.register.code} · ${shift.register.name}`}>
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Kind" htmlFor="cm-kind" required>
              <Select id="cm-kind" value={kind} onChange={(e) => setKind(e.target.value as 'cash_in' | 'cash_out')}>
                <option value="cash_in">Cash In</option>
                <option value="cash_out">Cash Out (Drop / Paid Out)</option>
              </Select>
            </Field>
            <Field label="Amount" htmlFor="cm-amt" required>
              <Input id="cm-amt" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="500.00" required />
            </Field>
          </div>
          <Field label="Reason" htmlFor="cm-reason" required>
            <Input id="cm-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Safe drop / petty cash float" required />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Record movement
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CloseShiftDialog({ shift, open, onOpenChange }: { shift: PosShift; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [actualCash, setActualCash] = React.useState(formatDecimal(shift.openingFloat));
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.post<PosShift>(`/pos/shifts/${shift.id}/close`, {
        actualCash: actualCash.trim() || '0',
        version: shift.version,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      toast.success(`Shift ${shift.shiftNo} closed (variance: ${formatDecimal(res.data.variance)})`);
      await qc.invalidateQueries({ queryKey: ['pos'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Close shift — ${shift.shiftNo}`} description="Enter counted cash in drawer to close this shift.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="Actual cash counted" htmlFor="cs-cash" required>
            <Input id="cs-cash" value={actualCash} onChange={(e) => setActualCash(e.target.value)} required />
          </Field>
          <Field label="Closing notes" htmlFor="cs-notes">
            <Textarea id="cs-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Close shift
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RequestRefundDialog({
  sale,
  openShifts,
  open,
  onOpenChange,
}: {
  sale: PosSale;
  openShifts: PosShift[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [shiftId, setShiftId] = React.useState(openShifts[0]?.id ?? '');
  const [refundMethod, setRefundMethod] = React.useState<PosPaymentMethod>('cash');
  const [reason, setReason] = React.useState('');
  const [qtys, setQtys] = React.useState<Record<string, string>>(
    Object.fromEntries(sale.lines.map((l) => [l.id, formatDecimal(l.qty)])),
  );
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const lines = sale.lines
      .map((l) => ({ saleLineId: l.id, qty: (qtys[l.id] ?? '').trim() }))
      .filter((l) => Number(l.qty) > 0);
    if (!shiftId || reason.trim().length < 2 || lines.length === 0) {
      setError('Select an open shift, enter a reason, and specify at least one line quantity > 0.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/pos/refunds', {
        saleId: sale.id,
        shiftId,
        reason: reason.trim(),
        refundMethod,
        lines,
      });
      toast.success('POS refund requested (pending manager approval)');
      await qc.invalidateQueries({ queryKey: ['pos'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Request refund — ${sale.receiptNo}`} description="Specify quantities to return. Requires approval by another user.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Open shift" htmlFor="rf-shift" required>
              <Select id="rf-shift" value={shiftId} onChange={(e) => setShiftId(e.target.value)} required>
                {openShifts.length === 0 ? <option value="">No open shift available</option> : null}
                {openShifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shiftNo} ({s.register.code})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Refund method" htmlFor="rf-meth" required>
              <Select id="rf-meth" value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as PosPaymentMethod)}>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="digital">Digital</option>
              </Select>
            </Field>
          </div>
          <Field label="Reason" htmlFor="rf-reason" required>
            <Input id="rf-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Defective item / customer return" required />
          </Field>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Lines to refund (set 0 to skip)</p>
            {sale.lines.map((l) => (
              <div key={l.id} className="grid grid-cols-[1fr_6rem] items-center gap-2 rounded border border-border p-2 text-xs">
                <div>
                  <p className="font-mono">{l.variantId.slice(0, 8)}...</p>
                  <p className="text-muted-foreground">
                    Sold {formatDecimal(l.qty)} @ {formatDecimal(l.unitPrice)} = {formatDecimal(l.lineTotal)}
                  </p>
                </div>
                <Input
                  aria-label="Refund qty"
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
            <Button type="submit" loading={submitting} disabled={openShifts.length === 0}>
              Submit refund request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PosOpsTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canShifts = can('pos.shifts.manage');
  const canReconcile = can('pos.shifts.reconcile');
  const canConfig = can('pos.config.manage');
  const canSales = can('pos.sales.create');
  const canRefundReq = can('pos.refunds.request');
  const canRefundApprove = can('pos.refunds.approve');
  const canInventory = can('inventory.view');

  const branches = useBranchChoices(can('branches.manage'));
  const warehouses = useQuery({
    queryKey: ['inventory', 'warehouses', 'lookup'],
    enabled: canInventory && canConfig,
    queryFn: async () => (await listOf<InventoryWarehouse>('/inventory/warehouses', { pageSize: 100 })).items,
  });

  // Registers
  const [regOpen, setRegOpen] = React.useState(false);
  const registers = useQuery({
    queryKey: ['pos', 'registers', 'all'],
    enabled: canShifts,
    queryFn: async () => (await listOf<PosRegister>('/pos/registers', { includeInactive: 'true', pageSize: 100 })).items,
  });

  // Shifts
  const [shiftQuery, setShiftQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-openedAt' });
  const [shiftStatus, setShiftStatus] = React.useState('');
  const [cashMoveShift, setCashMoveShift] = React.useState<PosShift | null>(null);
  const [closeShiftTarget, setCloseShiftTarget] = React.useState<PosShift | null>(null);

  const shifts = useQuery({
    queryKey: ['pos', 'shifts', shiftQuery, shiftStatus],
    enabled: canShifts,
    queryFn: () =>
      apiRequest<PosShift[], PageMeta>('/pos/shifts', {
        query: {
          page: shiftQuery.page,
          pageSize: shiftQuery.pageSize,
          sort: shiftQuery.sort,
          status: shiftStatus || undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  const openShiftsList = useQuery({
    queryKey: ['pos', 'shifts', 'open-for-refunds'],
    enabled: canShifts && canRefundReq,
    queryFn: async () => (await listOf<PosShift>('/pos/shifts', { status: 'open', pageSize: 50 })).items,
  });

  // Sales history
  const [saleQuery, setSaleQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-soldAt' });
  const [saleQ, setSaleQ] = React.useState('');
  const [saleStatus, setSaleStatus] = React.useState('');
  const [refundSaleTarget, setRefundSaleTarget] = React.useState<PosSale | null>(null);
  const [reprintPreview, setReprintPreview] = React.useState<PosReceiptPayload | null>(null);

  const sales = useQuery({
    queryKey: ['pos', 'sales', saleQuery, saleQ, saleStatus],
    enabled: canSales,
    queryFn: () =>
      apiRequest<PosSale[], PageMeta>('/pos/sales', {
        query: {
          page: saleQuery.page,
          pageSize: saleQuery.pageSize,
          sort: saleQuery.sort,
          q: saleQ || undefined,
          status: saleStatus || undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  // Refunds
  const [refundQuery, setRefundQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [refundStatus, setRefundStatus] = React.useState('');
  const refunds = useQuery({
    queryKey: ['pos', 'refunds', refundQuery, refundStatus],
    enabled: canRefundReq,
    queryFn: () =>
      apiRequest<PosRefund[], PageMeta>('/pos/refunds', {
        query: {
          page: refundQuery.page,
          pageSize: refundQuery.pageSize,
          sort: refundQuery.sort,
          status: refundStatus || undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  const handleReconcile = async (s: PosShift) => {
    try {
      await api.post(`/pos/shifts/${s.id}/reconcile`, { version: s.version });
      toast.success(`Shift ${s.shiftNo} reconciled`);
      await qc.invalidateQueries({ queryKey: ['pos'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const handleReprint = async (saleId: string) => {
    try {
      const res = await api.post<PosReceiptPayload>(`/pos/sales/${saleId}/reprint`, {});
      setReprintPreview(res.data);
    } catch (err) {
      toast.error(err);
    }
  };

  const handleDecideRefund = async (r: PosRefund, action: 'approve' | 'reject') => {
    try {
      await api.post(`/pos/refunds/${r.id}/${action}`, {});
      toast.success(`Refund ${r.refundNo} ${action === 'approve' ? 'approved' : 'rejected'}`);
      await qc.invalidateQueries({ queryKey: ['pos'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const shiftColumns: Column<PosShift>[] = [
    { key: 'shiftNo', header: 'Shift #', sortKey: 'shiftNo', cell: (s) => <span className="font-mono text-xs">{s.shiftNo}</span> },
    {
      key: 'register',
      header: 'Register',
      cell: (s) => (
        <div className="text-xs">
          <p className="font-medium">{s.register.name}</p>
          <p className="font-mono text-muted-foreground">{s.register.code}</p>
        </div>
      ),
    },
    { key: 'opened', header: 'Opened', sortKey: 'openedAt', cell: (s) => <span className="text-xs">{formatDateTime(s.openedAt)}</span> },
    {
      key: 'float',
      header: 'Float / Expected / Actual',
      className: 'text-right',
      cell: (s) => (
        <div className="font-mono text-xs">
          <p>Float: {formatDecimal(s.openingFloat)}</p>
          {s.expectedCash !== null ? (
            <p className="text-muted-foreground">
              Exp {formatDecimal(s.expectedCash)} / Act {formatDecimal(s.actualCash)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'variance',
      header: 'Variance',
      className: 'text-right',
      cell: (s) => (
        <span className="font-mono text-xs">{s.variance !== null ? formatDecimal(s.variance) : '-'}</span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (s) => <StatusBadge status={s.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (s) => (
        <div className="flex justify-end gap-1">
          {s.status === 'open' ? (
            <>
              <Button size="sm" variant="ghost" onClick={() => setCashMoveShift(s)}>
                <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                Cash
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setCloseShiftTarget(s)}>
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Close
              </Button>
            </>
          ) : null}
          {s.status === 'closed' && canReconcile ? (
            <Button size="sm" variant="secondary" onClick={() => void handleReconcile(s)}>
              <ShieldCheck className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              Reconcile
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const saleColumns: Column<PosSale>[] = [
    {
      key: 'receiptNo',
      header: 'Receipt #',
      sortKey: 'receiptNo',
      cell: (s) => (
        <div>
          <span className="font-mono text-xs font-medium">{s.receiptNo}</span>
          {s.isOffline ? <Badge tone="info" className="ml-1.5">Offline</Badge> : null}
        </div>
      ),
    },
    { key: 'soldAt', header: 'Sold at', sortKey: 'soldAt', cell: (s) => <span className="text-xs">{formatDateTime(s.soldAt)}</span> },
    { key: 'items', header: 'Lines', cell: (s) => <span className="text-xs">{s.lines.length} line(s)</span> },
    {
      key: 'total',
      header: 'Total',
      sortKey: 'totalAmount',
      className: 'text-right',
      cell: (s) => (
        <span className="font-mono text-xs font-semibold">
          {formatDecimal(s.totalAmount)} {s.currency}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status / Sync',
      sortKey: 'status',
      cell: (s) => (
        <div className="flex items-center gap-1">
          <StatusBadge status={s.status} />
          {s.syncStatus === 'conflict' ? <StatusBadge status="conflict" /> : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (s) => (
        <div className="flex justify-end gap-1">
          {s.status !== 'held' && s.status !== 'voided' ? (
            <Button size="sm" variant="ghost" onClick={() => void handleReprint(s.id)} title="Reprint receipt">
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          ) : null}
          {canRefundReq && (s.status === 'completed' || s.status === 'partially_refunded') ? (
            <Button size="sm" variant="secondary" onClick={() => setRefundSaleTarget(s)}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Refund
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const refundColumns: Column<PosRefund>[] = [
    { key: 'refundNo', header: 'Refund #', sortKey: 'refundNo', cell: (r) => <span className="font-mono text-xs">{r.refundNo}</span> },
    { key: 'reason', header: 'Reason', cell: (r) => <span className="text-xs">{r.reason}</span> },
    { key: 'method', header: 'Method', cell: (r) => <Badge tone="neutral">{r.refundMethod.replace(/_/g, ' ')}</Badge> },
    {
      key: 'total',
      header: 'Amount',
      sortKey: 'totalAmount',
      className: 'text-right',
      cell: (r) => <span className="font-mono text-xs font-semibold">{formatDecimal(r.totalAmount)}</span>,
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (r) =>
        canRefundApprove && r.status === 'pending' ? (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="secondary" onClick={() => void handleDecideRefund(r, 'approve')}>
              <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              Approve
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void handleDecideRefund(r, 'reject')}>
              <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
              Reject
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Registers */}
      {canShifts ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>POS Registers ({registers.data?.length ?? 0})</CardTitle>
            {canConfig ? (
              <Button size="sm" onClick={() => setRegOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New register
              </Button>
            ) : null}
          </CardHeader>
          <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-4">
            {(registers.data ?? []).map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-md border border-border p-3 text-sm">
                <div>
                  <p className="font-medium">{r.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">{r.code}</p>
                </div>
                <StatusBadge status={r.isActive ? 'active' : 'inactive'} />
              </div>
            ))}
            {!registers.isPending && (registers.data ?? []).length === 0 ? (
              <p className="col-span-full text-xs text-muted-foreground">No POS registers configured yet.</p>
            ) : null}
          </div>
        </Card>
      ) : null}

      {/* Shifts */}
      {canShifts ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>POS Shifts</CardTitle>
            <Select
              aria-label="Filter shifts by status"
              className="h-8 w-40 text-xs"
              value={shiftStatus}
              onChange={(e) => {
                setShiftStatus(e.target.value);
                setShiftQuery((p) => ({ ...p, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
              <option value="reconciled">Reconciled</option>
            </Select>
          </CardHeader>
          <DataTable
            caption="POS Shifts"
            columns={shiftColumns}
            rows={shifts.data?.data}
            meta={shifts.data?.meta}
            query={shiftQuery}
            onQueryChange={(patch) => setShiftQuery((p) => ({ ...p, ...patch }))}
            loading={shifts.isFetching}
            error={shifts.error}
            onRetry={() => void shifts.refetch()}
            rowKey={(s) => s.id}
            emptyTitle="No POS shifts found"
          />
        </Card>
      ) : null}

      {/* POS Sales */}
      {canSales ? (
        <Card>
          <CardHeader>
            <CardTitle>POS Sales History</CardTitle>
          </CardHeader>
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            <SearchBox
              value={saleQ}
              onChange={(v) => {
                setSaleQ(v);
                setSaleQuery((p) => ({ ...p, page: 1 }));
              }}
              placeholder="Search receipt number..."
              label="Search POS sales"
            />
            <Select
              aria-label="Filter sales by status"
              className="sm:w-44"
              value={saleStatus}
              onChange={(e) => {
                setSaleStatus(e.target.value);
                setSaleQuery((p) => ({ ...p, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              <option value="completed">Completed</option>
              <option value="held">Held</option>
              <option value="partially_refunded">Partially refunded</option>
              <option value="refunded">Refunded</option>
              <option value="voided">Voided</option>
            </Select>
          </div>
          <DataTable
            caption="POS Sales"
            columns={saleColumns}
            rows={sales.data?.data}
            meta={sales.data?.meta}
            query={saleQuery}
            onQueryChange={(patch) => setSaleQuery((p) => ({ ...p, ...patch }))}
            loading={sales.isFetching}
            error={sales.error}
            onRetry={() => void sales.refetch()}
            rowKey={(s) => s.id}
            emptyTitle="No POS sales yet"
          />
        </Card>
      ) : null}

      {/* POS Refunds */}
      {canRefundReq ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>POS Refunds</CardTitle>
            <Select
              aria-label="Filter refunds by status"
              className="h-8 w-40 text-xs"
              value={refundStatus}
              onChange={(e) => {
                setRefundStatus(e.target.value);
                setRefundQuery((p) => ({ ...p, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </Select>
          </CardHeader>
          <DataTable
            caption="POS Refunds"
            columns={refundColumns}
            rows={refunds.data?.data}
            meta={refunds.data?.meta}
            query={refundQuery}
            onQueryChange={(patch) => setRefundQuery((p) => ({ ...p, ...patch }))}
            loading={refunds.isFetching}
            error={refunds.error}
            onRetry={() => void refunds.refetch()}
            rowKey={(r) => r.id}
            emptyTitle="No POS refunds"
          />
        </Card>
      ) : null}

      {regOpen ? (
        <CreateRegisterDialog
          open
          onOpenChange={setRegOpen}
          branches={branches.data ?? []}
          warehouses={warehouses.data ?? []}
        />
      ) : null}
      {cashMoveShift ? (
        <CashMovementDialog key={cashMoveShift.id} shift={cashMoveShift} open onOpenChange={(o) => !o && setCashMoveShift(null)} />
      ) : null}
      {closeShiftTarget ? (
        <CloseShiftDialog key={closeShiftTarget.id} shift={closeShiftTarget} open onOpenChange={(o) => !o && setCloseShiftTarget(null)} />
      ) : null}
      {refundSaleTarget ? (
        <RequestRefundDialog
          key={refundSaleTarget.id}
          sale={refundSaleTarget}
          openShifts={openShiftsList.data ?? []}
          open
          onOpenChange={(o) => !o && setRefundSaleTarget(null)}
        />
      ) : null}
      {reprintPreview ? (
        <Dialog open onOpenChange={(o) => !o && setReprintPreview(null)}>
          <DialogContent title={`Reprint — ${reprintPreview.receiptNo}`} className="max-w-md">
            <pre className="max-h-96 overflow-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
              {reprintPreview.renderedText}
            </pre>
            <DialogFooter>
              <Button onClick={() => setReprintPreview(null)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
