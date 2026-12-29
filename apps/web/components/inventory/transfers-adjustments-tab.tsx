'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, PackageCheck, Plus, Send, Trash2, Truck, X } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDateTime, formatDecimal, formatMoney, humanize } from '@/lib/utils';
import {
  ADJUSTMENT_REASONS,
  ADJUSTMENT_STATUSES,
  TRANSFER_STATUSES,
  useInventoryVariants,
  useInventoryWarehouses,
  type AdjustmentReason,
  type StockAdjustment,
  type StockTransfer,
  type TransferMarginType,
} from './types';

export function TransfersAdjustmentsTab() {
  const { can } = useSession();
  const canTransfer = can('inventory.transfer');
  const canAdjust = can('inventory.adjust');
  const canApproveAdj = can('inventory.adjust.approve');
  const qc = useQueryClient();
  const toast = useToast();

  const warehouses = useInventoryWarehouses();
  const variants = useInventoryVariants(true, true);

  // Transfers
  const [trQuery, setTrQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [trStatus, setTrStatus] = React.useState('');
  const [trOpen, setTrOpen] = React.useState(false);
  const [trFromId, setTrFromId] = React.useState('');
  const [trToId, setTrToId] = React.useState('');
  const [trNote, setTrNote] = React.useState('');
  const [trLines, setTrLines] = React.useState<{ variantId: string; qty: string }[]>([{ variantId: '', qty: '1' }]);
  const [trIncludeMargin, setTrIncludeMargin] = React.useState(false);
  const [trMarginType, setTrMarginType] = React.useState<TransferMarginType>('percent');
  const [trMarginValue, setTrMarginValue] = React.useState('');
  const [trError, setTrError] = React.useState<string | null>(null);

  // Adjustments
  const [adjQuery, setAdjQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [adjStatus, setAdjStatus] = React.useState('');
  const [adjOpen, setAdjOpen] = React.useState(false);
  const [adjWhId, setAdjWhId] = React.useState('');
  const [adjReason, setAdjReason] = React.useState<AdjustmentReason>('count');
  const [adjNote, setAdjNote] = React.useState('');
  const [adjLines, setAdjLines] = React.useState<{ variantId: string; qtyChange: string; unitCost: string }[]>([
    { variantId: '', qtyChange: '1', unitCost: '' },
  ]);
  const [adjError, setAdjError] = React.useState<string | null>(null);

  const trList = useQuery({
    queryKey: ['inventory', 'transfers', trQuery, trStatus],
    queryFn: () =>
      apiRequest<StockTransfer[], PageMeta>('/inventory/transfers', {
        query: { page: trQuery.page, pageSize: trQuery.pageSize, sort: trQuery.sort, status: trStatus || undefined },
      }),
    placeholderData: (prev) => prev,
  });

  const adjList = useQuery({
    queryKey: ['inventory', 'adjustments', adjQuery, adjStatus],
    queryFn: () =>
      apiRequest<StockAdjustment[], PageMeta>('/inventory/adjustments', {
        query: { page: adjQuery.page, pageSize: adjQuery.pageSize, sort: adjQuery.sort, status: adjStatus || undefined },
      }),
    placeholderData: (prev) => prev,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  // A margin only makes sense when stock moves to a different branch (a warehouse with no branch is company-wide).
  const trFromWh = (warehouses.data ?? []).find((w) => w.id === trFromId);
  const trToWh = (warehouses.data ?? []).find((w) => w.id === trToId);
  const trInterBranch = !!trFromWh && !!trToWh && (trFromWh.branchId ?? null) !== (trToWh.branchId ?? null);
  const trMarginOn = trInterBranch && trIncludeMargin;

  const createTransfer = useMutation({
    mutationFn: () =>
      api.post<StockTransfer>('/inventory/transfers', {
        fromWarehouseId: trFromId,
        toWarehouseId: trToId,
        note: trNote.trim() || undefined,
        ...(trMarginOn ? { includeMargin: true, marginType: trMarginType, marginValue: trMarginValue.trim() } : {}),
        lines: trLines.map((l) => ({ variantId: l.variantId, qty: l.qty.trim() })),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setTrOpen(false);
      setTrError(null);
      setTrNote('');
      setTrLines([{ variantId: '', qty: '1' }]);
      setTrIncludeMargin(false);
      setTrMarginValue('');
      invalidateAll();
    },
    onError: (err) => setTrError(errorMessage(err)),
  });

  const transferAction = useMutation({
    mutationFn: ({ id, action, version }: { id: string; action: 'dispatch' | 'receive' | 'cancel'; version: number }) =>
      api.post<StockTransfer>(`/inventory/transfers/${id}/${action}`, { version }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const createAdjustment = useMutation({
    mutationFn: () =>
      api.post<StockAdjustment>('/inventory/adjustments', {
        warehouseId: adjWhId,
        reason: adjReason,
        note: adjNote.trim() || undefined,
        lines: adjLines.map((l) => ({
          variantId: l.variantId,
          qtyChange: l.qtyChange.trim(),
          unitCost: l.unitCost.trim() || undefined,
        })),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setAdjOpen(false);
      setAdjError(null);
      setAdjNote('');
      setAdjLines([{ variantId: '', qtyChange: '1', unitCost: '' }]);
      invalidateAll();
    },
    onError: (err) => setAdjError(errorMessage(err)),
  });

  const adjustmentAction = useMutation({
    mutationFn: ({ id, action, version }: { id: string; action: 'submit' | 'approve' | 'reject' | 'cancel'; version: number }) =>
      api.post<StockAdjustment>(`/inventory/adjustments/${id}/${action}`, { version }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const trColumns: Column<StockTransfer>[] = [
    { key: 'no', header: 'Transfer #', sortKey: 'transferNo', cell: (t) => <span className="font-mono text-xs">{t.transferNo}</span> },
    { key: 'route', header: 'Route', cell: (t) => `${t.fromWarehouse.code} → ${t.toWarehouse.code}` },
    {
      key: 'lines',
      header: 'Items',
      cell: (t) => (
        <span className="text-xs">
          {t.lines.map((l) => `${l.sku} × ${formatDecimal(l.qty)}`).join(', ')}
        </span>
      ),
    },
    {
      key: 'margin',
      header: 'Margin',
      cell: (t) =>
        t.includeMargin ? (
          <span className="text-xs">{t.marginType === 'percent' ? `${formatDecimal(t.marginValue)}%` : `+${formatMoney(t.marginValue)} / unit`}</span>
        ) : (
          <span className="text-xs text-muted-foreground">{t.isInterBranch ? 'At cost' : '—'}</span>
        ),
    },
    {
      key: 'value',
      header: 'Value',
      className: 'text-right',
      cell: (t) =>
        t.totalTransferValue !== null ? (
          <span className="text-xs tabular-nums" title={`Cost ${formatMoney(t.totalCost ?? '0')} + margin ${formatMoney(t.totalMargin ?? '0')}`}>
            {formatMoney(t.totalTransferValue)}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Set at dispatch</span>
        ),
    },
    { key: 'created', header: 'Created', sortKey: 'createdAt', cell: (t) => <span className="text-xs">{formatDateTime(t.createdAt)}</span> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (t) => <StatusBadge status={t.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (t) =>
        canTransfer ? (
          <div className="flex justify-end gap-1">
            {t.status === 'draft' ? (
              <>
                <Button variant="secondary" size="sm" loading={transferAction.isPending} onClick={() => transferAction.mutate({ id: t.id, action: 'dispatch', version: t.version })}>
                  <Truck className="h-3.5 w-3.5" aria-hidden="true" /> Dispatch
                </Button>
                <Button variant="ghost" size="sm" loading={transferAction.isPending} onClick={() => transferAction.mutate({ id: t.id, action: 'cancel', version: t.version })}>
                  <X className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Cancel
                </Button>
              </>
            ) : null}
            {t.status === 'in_transit' ? (
              <>
                <Button variant="secondary" size="sm" loading={transferAction.isPending} onClick={() => transferAction.mutate({ id: t.id, action: 'receive', version: t.version })}>
                  <PackageCheck className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Receive
                </Button>
                <Button variant="ghost" size="sm" loading={transferAction.isPending} onClick={() => transferAction.mutate({ id: t.id, action: 'cancel', version: t.version })}>
                  Cancel
                </Button>
              </>
            ) : null}
          </div>
        ) : null,
    },
  ];

  const adjColumns: Column<StockAdjustment>[] = [
    { key: 'no', header: 'Adjustment #', sortKey: 'adjustmentNo', cell: (a) => <span className="font-mono text-xs">{a.adjustmentNo}</span> },
    { key: 'wh', header: 'Warehouse', cell: (a) => `${a.warehouse.code} — ${a.warehouse.name}` },
    { key: 'reason', header: 'Reason', cell: (a) => humanize(a.reason) },
    {
      key: 'lines',
      header: 'Adjustments',
      cell: (a) => (
        <span className="text-xs font-mono">
          {a.lines.map((l) => `${l.sku} (${l.qtyChange.startsWith('-') ? formatDecimal(l.qtyChange) : `+${formatDecimal(l.qtyChange)}`})`).join(', ')}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (a) => <StatusBadge status={a.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (a) => (
        <div className="flex justify-end gap-1">
          {a.status === 'draft' && canAdjust ? (
            <Button variant="secondary" size="sm" loading={adjustmentAction.isPending} onClick={() => adjustmentAction.mutate({ id: a.id, action: 'submit', version: a.version })}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> Submit
            </Button>
          ) : null}
          {(a.status === 'draft' || a.status === 'pending_approval') && !a.workflowInstanceId && canApproveAdj ? (
            <>
              <Button variant="secondary" size="sm" loading={adjustmentAction.isPending} onClick={() => adjustmentAction.mutate({ id: a.id, action: 'approve', version: a.version })}>
                <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Approve
              </Button>
              <Button variant="ghost" size="sm" loading={adjustmentAction.isPending} onClick={() => adjustmentAction.mutate({ id: a.id, action: 'reject', version: a.version })}>
                <X className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Reject
              </Button>
            </>
          ) : null}
          {(a.status === 'draft' || a.status === 'pending_approval') && canAdjust ? (
            <Button variant="ghost" size="sm" loading={adjustmentAction.isPending} onClick={() => adjustmentAction.mutate({ id: a.id, action: 'cancel', version: a.version })}>
              Cancel
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Stock Transfers */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Stock Transfers</CardTitle>
            <CardDescription>
              Two-step transfers: dispatch deducts source stock; receive adds it to the destination at source cost, plus any inter-branch margin.
            </CardDescription>
          </div>
          {canTransfer ? (
            <Button onClick={() => { setTrError(null); setTrOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New transfer
            </Button>
          ) : null}
        </CardHeader>
        <div className="border-b border-border p-3">
          <Select aria-label="Filter transfers by status" className="w-40" value={trStatus} onChange={(e) => { setTrStatus(e.target.value); setTrQuery((c) => ({ ...c, page: 1 })); }}>
            <option value="">All statuses</option>
            {TRANSFER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Stock transfers"
          columns={trColumns}
          rows={trList.data?.data}
          meta={trList.data?.meta}
          query={trQuery}
          onQueryChange={(p) => setTrQuery((c) => ({ ...c, ...p }))}
          loading={trList.isFetching}
          error={trList.error}
          onRetry={() => void trList.refetch()}
          rowKey={(t) => t.id}
          emptyTitle="No stock transfers"
          emptyDescription="Create a transfer to move stock between warehouses."
        />
      </Card>

      {/* Stock Adjustments */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Stock Adjustments</CardTitle>
            <CardDescription>Cycle count reconciliations, write-offs, and damage/found adjustments requiring approval.</CardDescription>
          </div>
          {canAdjust ? (
            <Button onClick={() => { setAdjError(null); setAdjOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New adjustment
            </Button>
          ) : null}
        </CardHeader>
        <div className="border-b border-border p-3">
          <Select aria-label="Filter adjustments by status" className="w-44" value={adjStatus} onChange={(e) => { setAdjStatus(e.target.value); setAdjQuery((c) => ({ ...c, page: 1 })); }}>
            <option value="">All statuses</option>
            {ADJUSTMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Stock adjustments"
          columns={adjColumns}
          rows={adjList.data?.data}
          meta={adjList.data?.meta}
          query={adjQuery}
          onQueryChange={(p) => setAdjQuery((c) => ({ ...c, ...p }))}
          loading={adjList.isFetching}
          error={adjList.error}
          onRetry={() => void adjList.refetch()}
          rowKey={(a) => a.id}
          emptyTitle="No stock adjustments"
          emptyDescription="Submit positive or negative stock adjustments for approval."
        />
      </Card>

      {/* Create Transfer Dialog */}
      <Dialog open={trOpen} onOpenChange={setTrOpen}>
        <DialogContent title="New stock transfer" description="Select source and destination warehouses and items to move." className="max-w-xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createTransfer.mutate();
            }}
          >
            <FormError message={trError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="From warehouse" htmlFor="tr-from" required>
                <Select id="tr-from" required value={trFromId} onChange={(e) => setTrFromId(e.target.value)}>
                  <option value="">Select source...</option>
                  {(warehouses.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="To warehouse" htmlFor="tr-to" required>
                <Select id="tr-to" required value={trToId} onChange={(e) => setTrToId(e.target.value)}>
                  <option value="">Select destination...</option>
                  {(warehouses.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {trInterBranch ? (
              <div className="space-y-3 rounded-md border border-border p-3">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={trIncludeMargin} onChange={(e) => setTrIncludeMargin(e.target.checked)} />
                  Add inter-branch margin
                </label>
                {trIncludeMargin ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Margin type" htmlFor="tr-margin-type">
                      <Select id="tr-margin-type" value={trMarginType} onChange={(e) => setTrMarginType(e.target.value as TransferMarginType)}>
                        <option value="percent">Percent of cost</option>
                        <option value="fixed">Fixed amount per unit</option>
                      </Select>
                    </Field>
                    <Field label={trMarginType === 'percent' ? 'Margin %' : 'Margin per unit'} htmlFor="tr-margin-value" required>
                      <Input
                        id="tr-margin-value"
                        required
                        inputMode="decimal"
                        placeholder={trMarginType === 'percent' ? 'e.g. 10' : 'e.g. 50.00'}
                        value={trMarginValue}
                        onChange={(e) => setTrMarginValue(e.target.value)}
                      />
                    </Field>
                  </div>
                ) : null}
                <p className="text-xs text-muted-foreground">
                  The receiving branch gets the stock at cost{trIncludeMargin ? ' + margin' : ''}. Cost is the source warehouse&apos;s average cost at dispatch.
                </p>
              </div>
            ) : null}
            <Field label="Note" htmlFor="tr-note">
              <Input id="tr-note" value={trNote} onChange={(e) => setTrNote(e.target.value)} />
            </Field>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Lines</span>
                <Button variant="secondary" size="sm" onClick={() => setTrLines((c) => [...c, { variantId: '', qty: '1' }])}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add line
                </Button>
              </div>
              {trLines.map((l, idx) => (
                <div key={idx} className="grid gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-8">
                    <Select
                      aria-label={`Transfer line ${idx + 1} variant`}
                      required
                      value={l.variantId}
                      onChange={(e) => setTrLines((c) => c.map((x, i) => (i === idx ? { ...x, variantId: e.target.value } : x)))}
                    >
                      <option value="">Select variant...</option>
                      {(variants.data ?? []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.sku} — {v.productName} ({v.unitCode})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      aria-label={`Transfer line ${idx + 1} qty`}
                      required
                      placeholder="Qty"
                      value={l.qty}
                      onChange={(e) => setTrLines((c) => c.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))}
                    />
                  </div>
                  <div className="flex items-center justify-end sm:col-span-1">
                    {trLines.length > 1 ? (
                      <Button variant="ghost" size="sm" onClick={() => setTrLines((c) => c.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setTrOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createTransfer.isPending}>
                Create transfer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Adjustment Dialog */}
      <Dialog open={adjOpen} onOpenChange={setAdjOpen}>
        <DialogContent title="New stock adjustment" description="Enter signed quantity changes (e.g. +5 or -2). Unit cost is optional for increases." className="max-w-xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createAdjustment.mutate();
            }}
          >
            <FormError message={adjError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Warehouse" htmlFor="adj-wh" required>
                <Select id="adj-wh" required value={adjWhId} onChange={(e) => setAdjWhId(e.target.value)}>
                  <option value="">Select warehouse...</option>
                  {(warehouses.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reason" htmlFor="adj-reason" required>
                <Select id="adj-reason" value={adjReason} onChange={(e) => setAdjReason(e.target.value as AdjustmentReason)}>
                  {ADJUSTMENT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {humanize(r)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Note" htmlFor="adj-note">
              <Input id="adj-note" placeholder="Cycle count reference or notes" value={adjNote} onChange={(e) => setAdjNote(e.target.value)} />
            </Field>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Adjustment lines</span>
                <Button variant="secondary" size="sm" onClick={() => setAdjLines((c) => [...c, { variantId: '', qtyChange: '1', unitCost: '' }])}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add line
                </Button>
              </div>
              {adjLines.map((l, idx) => (
                <div key={idx} className="grid gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <Select
                      aria-label={`Adjustment line ${idx + 1} variant`}
                      required
                      value={l.variantId}
                      onChange={(e) => setAdjLines((c) => c.map((x, i) => (i === idx ? { ...x, variantId: e.target.value } : x)))}
                    >
                      <option value="">Select variant...</option>
                      {(variants.data ?? []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.sku} — {v.productName}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      aria-label={`Adjustment line ${idx + 1} qty change`}
                      required
                      placeholder="+5 or -2"
                      value={l.qtyChange}
                      onChange={(e) => setAdjLines((c) => c.map((x, i) => (i === idx ? { ...x, qtyChange: e.target.value } : x)))}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      aria-label={`Adjustment line ${idx + 1} unit cost`}
                      placeholder="Cost"
                      value={l.unitCost}
                      onChange={(e) => setAdjLines((c) => c.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)))}
                    />
                  </div>
                  <div className="flex items-center justify-end sm:col-span-1">
                    {adjLines.length > 1 ? (
                      <Button variant="ghost" size="sm" onClick={() => setAdjLines((c) => c.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setAdjOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createAdjustment.isPending}>
                Create adjustment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
