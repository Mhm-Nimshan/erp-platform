'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, CheckCircle2, ShieldCheck } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDateTime, formatDecimal, formatMoney, humanize } from '@/lib/utils';
import {
  ALL_MOVEMENTS,
  INBOUND_MOVEMENTS,
  OUTBOUND_MOVEMENTS,
  useInventoryVariants,
  useInventoryWarehouses,
  type InboundMovementType,
  type LowStockAlert,
  type OutboundMovementType,
  type ReconcileResult,
  type StockBalanceRow,
  type StockLedgerRow,
  type ValuationReport,
} from './types';

export function StockValuationTab() {
  const { can } = useSession();
  const canAdjust = can('inventory.adjust');
  const qc = useQueryClient();
  const toast = useToast();

  const warehouses = useInventoryWarehouses();
  const variants = useInventoryVariants(true, true);
  const variantMap = React.useMemo(() => new Map((variants.data ?? []).map((v) => [v.id, v])), [variants.data]);

  const [warehouseFilter, setWarehouseFilter] = React.useState('');
  const [balQuery, setBalQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-updatedAt' });
  const [balQ, setBalQ] = React.useState('');

  const [ledgerQuery, setLedgerQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-seq' });
  const [ledgerMoveFilter, setLedgerMoveFilter] = React.useState('');

  // Receive dialog
  const [receiveOpen, setReceiveOpen] = React.useState(false);
  const [recVariantId, setRecVariantId] = React.useState('');
  const [recWarehouseId, setRecWarehouseId] = React.useState('');
  const [recQty, setRecQty] = React.useState('1');
  const [recUnitCost, setRecUnitCost] = React.useState('0');
  const [recMoveType, setRecMoveType] = React.useState<InboundMovementType>('receipt');
  const [recRefType, setRecRefType] = React.useState('manual_receipt');
  const [recRefId, setRecRefId] = React.useState('');
  const [recRefNo, setRecRefNo] = React.useState('');
  const [recNote, setRecNote] = React.useState('');
  const [recError, setRecError] = React.useState<string | null>(null);

  // Issue dialog
  const [issueOpen, setIssueOpen] = React.useState(false);
  const [issVariantId, setIssVariantId] = React.useState('');
  const [issWarehouseId, setIssWarehouseId] = React.useState('');
  const [issQty, setIssQty] = React.useState('1');
  const [issMoveType, setIssMoveType] = React.useState<OutboundMovementType>('issue');
  const [issRefType, setIssRefType] = React.useState('manual_issue');
  const [issRefId, setIssRefId] = React.useState('');
  const [issRefNo, setIssRefNo] = React.useState('');
  const [issNote, setIssNote] = React.useState('');
  const [issError, setIssError] = React.useState<string | null>(null);

  // Reconcile result
  const [reconcileResult, setReconcileResult] = React.useState<ReconcileResult | null>(null);

  const valuation = useQuery({
    queryKey: ['inventory', 'valuation', warehouseFilter],
    queryFn: async () => (await api.get<ValuationReport>('/inventory/reports/valuation', { warehouseId: warehouseFilter || undefined })).data,
  });

  const lowStock = useQuery({
    queryKey: ['inventory', 'low-stock', warehouseFilter],
    queryFn: () =>
      apiRequest<LowStockAlert[], PageMeta>('/inventory/reports/low-stock', {
        query: { pageSize: 20, warehouseId: warehouseFilter || undefined },
      }),
  });

  const balances = useQuery({
    queryKey: ['inventory', 'balances', balQuery, balQ, warehouseFilter],
    queryFn: () =>
      apiRequest<StockBalanceRow[], PageMeta>('/inventory/stock/balances', {
        query: {
          page: balQuery.page,
          pageSize: balQuery.pageSize,
          sort: balQuery.sort,
          q: balQ || undefined,
          warehouseId: warehouseFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const ledger = useQuery({
    queryKey: ['inventory', 'ledger', ledgerQuery, warehouseFilter, ledgerMoveFilter],
    queryFn: () =>
      apiRequest<StockLedgerRow[], PageMeta>('/inventory/stock/ledger', {
        query: {
          page: ledgerQuery.page,
          pageSize: ledgerQuery.pageSize,
          sort: ledgerQuery.sort,
          warehouseId: warehouseFilter || undefined,
          movementType: ledgerMoveFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const invalidateStock = () => {
    void qc.invalidateQueries({ queryKey: ['inventory', 'valuation'] });
    void qc.invalidateQueries({ queryKey: ['inventory', 'low-stock'] });
    void qc.invalidateQueries({ queryKey: ['inventory', 'balances'] });
    void qc.invalidateQueries({ queryKey: ['inventory', 'ledger'] });
  };

  const receiveMut = useMutation({
    mutationFn: () =>
      api.post('/inventory/stock/receive', {
        variantId: recVariantId,
        warehouseId: recWarehouseId,
        qty: recQty.trim(),
        unitCost: recUnitCost.trim(),
        movementType: recMoveType,
        refType: recRefType.trim(),
        refId: recRefId.trim() || `rec-${Date.now()}`,
        refNo: recRefNo.trim() || undefined,
        note: recNote.trim() || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setReceiveOpen(false);
      setRecError(null);
      setRecNote('');
      setRecRefId('');
      setRecRefNo('');
      invalidateStock();
    },
    onError: (err) => setRecError(errorMessage(err)),
  });

  const issueMut = useMutation({
    mutationFn: () =>
      api.post('/inventory/stock/issue', {
        variantId: issVariantId,
        warehouseId: issWarehouseId,
        qty: issQty.trim(),
        movementType: issMoveType,
        refType: issRefType.trim(),
        refId: issRefId.trim() || `iss-${Date.now()}`,
        refNo: issRefNo.trim() || undefined,
        note: issNote.trim() || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setIssueOpen(false);
      setIssError(null);
      setIssNote('');
      setIssRefId('');
      setIssRefNo('');
      invalidateStock();
    },
    onError: (err) => setIssError(errorMessage(err)),
  });

  const reconcileMut = useMutation({
    mutationFn: async () => (await api.get<ReconcileResult>('/inventory/reports/reconcile')).data,
    onSuccess: (res) => {
      setReconcileResult(res);
      if (res.ok) toast.success(`Reconciliation clean (${res.checked} stock pairs verified).`);
      else toast.info(`Found ${res.drifts.length} balance drift(s) across ${res.checked} pairs.`);
    },
    onError: (err) => toast.error(err),
  });

  const balColumns: Column<StockBalanceRow>[] = [
    { key: 'sku', header: 'SKU', cell: (r) => <span className="font-mono text-xs font-medium">{r.variant.sku}</span> },
    {
      key: 'product',
      header: 'Product / Variant',
      cell: (r) => (
        <div>
          <p className="font-medium">{r.product.name}</p>
          <p className="text-xs text-muted-foreground">{r.variant.name}</p>
        </div>
      ),
    },
    { key: 'wh', header: 'Warehouse', cell: (r) => `${r.warehouse.code} — ${r.warehouse.name}` },
    {
      key: 'onHand',
      header: 'On hand',
      sortKey: 'qtyOnHand',
      cell: (r) => (
        <span className="font-mono">
          {formatDecimal(r.qtyOnHand)} {r.product.unit.code}
        </span>
      ),
    },
    { key: 'reserved', header: 'Reserved', sortKey: 'qtyReserved', cell: (r) => <span className="font-mono">{formatDecimal(r.qtyReserved)}</span> },
    { key: 'avail', header: 'Available', cell: (r) => <span className="font-mono font-medium">{formatDecimal(r.qtyAvailable)}</span> },
    { key: 'avg', header: 'Avg cost', sortKey: 'avgCost', cell: (r) => <span className="font-mono">{formatMoney(r.avgCost)}</span> },
  ];

  const ledgerColumns: Column<StockLedgerRow>[] = [
    { key: 'seq', header: 'Seq', sortKey: 'seq', cell: (l) => <span className="font-mono text-xs">#{l.seq}</span> },
    { key: 'time', header: 'Recorded', sortKey: 'createdAt', cell: (l) => <span className="text-xs">{formatDateTime(l.createdAt)}</span> },
    { key: 'wh', header: 'Warehouse', cell: (l) => l.warehouse.code },
    { key: 'sku', header: 'SKU', cell: (l) => <span className="font-mono text-xs">{l.variant.sku}</span> },
    { key: 'type', header: 'Movement', sortKey: 'movementType', cell: (l) => <Badge tone={l.qtyChange.startsWith('-') ? 'warning' : 'success'}>{humanize(l.movementType)}</Badge> },
    {
      key: 'qty',
      header: 'Qty change',
      cell: (l) => (
        <span className={l.qtyChange.startsWith('-') ? 'font-mono text-destructive' : 'font-mono text-success'}>
          {l.qtyChange.startsWith('-') ? formatDecimal(l.qtyChange) : `+${formatDecimal(l.qtyChange)}`}
        </span>
      ),
    },
    { key: 'cost', header: 'Unit cost', cell: (l) => <span className="font-mono">{formatMoney(l.unitCost)}</span> },
    { key: 'after', header: 'Balance after', cell: (l) => <span className="font-mono">{formatDecimal(l.balanceAfter)}</span> },
    { key: 'ref', header: 'Reference', cell: (l) => <span className="font-mono text-xs text-muted-foreground">{l.refNo ?? `${l.refType}:${l.refId.slice(0, 8)}`}</span> },
  ];

  const lowStockItems = lowStock.data?.data ?? [];

  return (
    <div className="space-y-6">
      {/* Toolbar + KPI Valuation Cards */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select
          aria-label="Filter stock by warehouse"
          className="w-56"
          value={warehouseFilter}
          onChange={(e) => {
            setWarehouseFilter(e.target.value);
            setBalQuery((c) => ({ ...c, page: 1 }));
            setLedgerQuery((c) => ({ ...c, page: 1 }));
          }}
        >
          <option value="">All warehouses</option>
          {(warehouses.data ?? []).map((w) => (
            <option key={w.id} value={w.id}>
              {w.code} — {w.name}
            </option>
          ))}
        </Select>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={reconcileMut.isPending} onClick={() => reconcileMut.mutate()}>
            <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Reconcile ledger
          </Button>
          {canAdjust ? (
            <>
              <Button variant="secondary" onClick={() => { setIssError(null); setIssueOpen(true); }}>
                <ArrowUpFromLine className="h-4 w-4" aria-hidden="true" /> Issue stock
              </Button>
              <Button onClick={() => { setRecError(null); setReceiveOpen(true); }}>
                <ArrowDownToLine className="h-4 w-4" aria-hidden="true" /> Receive stock
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium uppercase text-muted-foreground">Total Stock Value</p>
            {valuation.isLoading ? <Skeleton className="mt-2 h-7 w-28" /> : <p className="mt-1 font-mono text-2xl font-semibold">{formatMoney(valuation.data?.totalValue ?? '0')}</p>}
            <p className="mt-1 text-xs text-muted-foreground">Weighted-average valuation</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium uppercase text-muted-foreground">Total Units On Hand</p>
            {valuation.isLoading ? <Skeleton className="mt-2 h-7 w-24" /> : <p className="mt-1 font-mono text-2xl font-semibold">{formatDecimal(valuation.data?.totalQty ?? '0')}</p>}
            <p className="mt-1 text-xs text-muted-foreground">{valuation.data?.items.length ?? 0} SKU-warehouse balances</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium uppercase text-muted-foreground">Warehouses with Stock</p>
            {valuation.isLoading ? <Skeleton className="mt-2 h-7 w-16" /> : <p className="mt-1 font-mono text-2xl font-semibold">{valuation.data?.byWarehouse.length ?? 0}</p>}
            <p className="mt-1 text-xs text-muted-foreground">Active valuation locations</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium uppercase text-muted-foreground">Low-Stock Alerts</p>
            {lowStock.isLoading ? (
              <Skeleton className="mt-2 h-7 w-16" />
            ) : (
              <p className={`mt-1 font-mono text-2xl font-semibold ${lowStockItems.length > 0 ? 'text-warning' : 'text-success'}`}>
                {lowStock.data?.meta?.total ?? lowStockItems.length}
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">At or below reorder level</p>
          </CardContent>
        </Card>
      </div>

      {/* Low-Stock Alerts Banner/Table */}
      {lowStockItems.length > 0 ? (
        <Card className="border-warning/40">
          <CardHeader>
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
              <CardTitle>Low-Stock Alerts</CardTitle>
            </div>
            <CardDescription>Items whose on-hand quantity has reached or fallen below their configured reorder level.</CardDescription>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Product</th>
                  <th className="px-3 py-2">Warehouse</th>
                  <th className="px-3 py-2">On hand</th>
                  <th className="px-3 py-2">Reorder level</th>
                  <th className="px-3 py-2">Deficit</th>
                  <th className="px-3 py-2">Suggested reorder</th>
                </tr>
              </thead>
              <tbody>
                {lowStockItems.map((al) => (
                  <tr key={al.reorderLevelId} className="border-b border-border last:border-0">
                    <td className="px-3 py-2 font-mono text-xs">{al.variant.sku}</td>
                    <td className="px-3 py-2 font-medium">{al.product.name}</td>
                    <td className="px-3 py-2">{al.warehouse.code}</td>
                    <td className="px-3 py-2 font-mono text-destructive">
                      {formatDecimal(al.qtyOnHand)} {al.unit}
                    </td>
                    <td className="px-3 py-2 font-mono">{formatDecimal(al.reorderLevel)}</td>
                    <td className="px-3 py-2 font-mono text-warning">{formatDecimal(al.deficit)}</td>
                    <td className="px-3 py-2 font-mono">{formatDecimal(al.reorderQty)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {/* Stock Balances */}
      <Card>
        <CardHeader>
          <CardTitle>Stock Balances</CardTitle>
          <CardDescription>Real-time on-hand, reserved, available quantities and weighted-average cost per warehouse.</CardDescription>
        </CardHeader>
        <div className="border-b border-border p-3">
          <SearchBox
            value={balQ}
            onChange={(v) => {
              setBalQ(v);
              setBalQuery((c) => ({ ...c, page: 1 }));
            }}
            label="Search stock balances"
            placeholder="Search SKU or product name"
          />
        </div>
        <DataTable
          caption="Stock balances"
          columns={balColumns}
          rows={balances.data?.data}
          meta={balances.data?.meta}
          query={balQuery}
          onQueryChange={(p) => setBalQuery((c) => ({ ...c, ...p }))}
          loading={balances.isFetching}
          error={balances.error}
          onRetry={() => void balances.refetch()}
          rowKey={(r) => r.id}
          emptyTitle="No stock balances yet"
          emptyDescription="Receive stock or post a GRN to initialize warehouse balances."
        />
      </Card>

      {/* Stock Ledger Viewer */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Stock Ledger</CardTitle>
            <CardDescription>Append-only audit trail of all inventory receipts, issues, transfers, and adjustments.</CardDescription>
          </div>
          <Select
            aria-label="Filter ledger by movement type"
            className="sm:w-44"
            value={ledgerMoveFilter}
            onChange={(e) => {
              setLedgerMoveFilter(e.target.value);
              setLedgerQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All movements</option>
            {ALL_MOVEMENTS.map((m) => (
              <option key={m} value={m}>
                {humanize(m)}
              </option>
            ))}
          </Select>
        </CardHeader>
        <DataTable
          caption="Stock ledger"
          columns={ledgerColumns}
          rows={ledger.data?.data}
          meta={ledger.data?.meta}
          query={ledgerQuery}
          onQueryChange={(p) => setLedgerQuery((c) => ({ ...c, ...p }))}
          loading={ledger.isFetching}
          error={ledger.error}
          onRetry={() => void ledger.refetch()}
          rowKey={(l) => l.id}
          emptyTitle="No stock movements recorded"
        />
      </Card>

      {/* Receive Stock Dialog */}
      <Dialog open={receiveOpen} onOpenChange={setReceiveOpen}>
        <DialogContent title="Receive stock" description="Post an inbound stock movement and recalculate weighted-average cost.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              receiveMut.mutate();
            }}
          >
            <FormError message={recError} />
            <Field label="Product variant" htmlFor="rec-var" required>
              <Select
                id="rec-var"
                required
                value={recVariantId}
                onChange={(e) => {
                  setRecVariantId(e.target.value);
                  const v = variantMap.get(e.target.value);
                  if (v) setRecUnitCost(v.costPrice);
                }}
              >
                <option value="">Select stock-tracked variant...</option>
                {(variants.data ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.sku} — {v.productName} ({v.unitCode})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Warehouse" htmlFor="rec-wh" required>
              <Select id="rec-wh" required value={recWarehouseId} onChange={(e) => setRecWarehouseId(e.target.value)}>
                <option value="">Select warehouse...</option>
                {(warehouses.data ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Quantity" htmlFor="rec-qty" required>
                <Input id="rec-qty" required value={recQty} onChange={(e) => setRecQty(e.target.value)} />
              </Field>
              <Field label="Unit cost" htmlFor="rec-cost" required>
                <Input id="rec-cost" required value={recUnitCost} onChange={(e) => setRecUnitCost(e.target.value)} />
              </Field>
              <Field label="Movement type" htmlFor="rec-type">
                <Select id="rec-type" value={recMoveType} onChange={(e) => setRecMoveType(e.target.value as InboundMovementType)}>
                  {INBOUND_MOVEMENTS.map((m) => (
                    <option key={m} value={m}>
                      {humanize(m)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reference type" htmlFor="rec-reftype" required>
                <Input id="rec-reftype" required value={recRefType} onChange={(e) => setRecRefType(e.target.value)} />
              </Field>
              <Field label="Reference ID" htmlFor="rec-refid" hint="Auto-generated if blank">
                <Input id="rec-refid" placeholder="e.g. OB-001" value={recRefId} onChange={(e) => setRecRefId(e.target.value)} />
              </Field>
              <Field label="Reference number" htmlFor="rec-refno">
                <Input id="rec-refno" placeholder="Optional document #" value={recRefNo} onChange={(e) => setRecRefNo(e.target.value)} />
              </Field>
            </div>
            <Field label="Note" htmlFor="rec-note">
              <Input id="rec-note" value={recNote} onChange={(e) => setRecNote(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setReceiveOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={receiveMut.isPending}>
                Receive stock
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Issue Stock Dialog */}
      <Dialog open={issueOpen} onOpenChange={setIssueOpen}>
        <DialogContent title="Issue stock" description="Deduct stock from a warehouse using current weighted-average cost.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              issueMut.mutate();
            }}
          >
            <FormError message={issError} />
            <Field label="Product variant" htmlFor="iss-var" required>
              <Select id="iss-var" required value={issVariantId} onChange={(e) => setIssVariantId(e.target.value)}>
                <option value="">Select stock-tracked variant...</option>
                {(variants.data ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.sku} — {v.productName} ({v.unitCode})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Warehouse" htmlFor="iss-wh" required>
              <Select id="iss-wh" required value={issWarehouseId} onChange={(e) => setIssWarehouseId(e.target.value)}>
                <option value="">Select warehouse...</option>
                {(warehouses.data ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Quantity" htmlFor="iss-qty" required>
                <Input id="iss-qty" required value={issQty} onChange={(e) => setIssQty(e.target.value)} />
              </Field>
              <Field label="Movement type" htmlFor="iss-type">
                <Select id="iss-type" value={issMoveType} onChange={(e) => setIssMoveType(e.target.value as OutboundMovementType)}>
                  {OUTBOUND_MOVEMENTS.map((m) => (
                    <option key={m} value={m}>
                      {humanize(m)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reference type" htmlFor="iss-reftype" required>
                <Input id="iss-reftype" required value={issRefType} onChange={(e) => setIssRefType(e.target.value)} />
              </Field>
              <Field label="Reference ID" htmlFor="iss-refid" hint="Auto-generated if blank">
                <Input id="iss-refid" placeholder="e.g. ISS-001" value={issRefId} onChange={(e) => setIssRefId(e.target.value)} />
              </Field>
              <Field label="Reference number" htmlFor="iss-refno">
                <Input id="iss-refno" value={issRefNo} onChange={(e) => setIssRefNo(e.target.value)} />
              </Field>
            </div>
            <Field label="Note" htmlFor="iss-note">
              <Input id="iss-note" value={issNote} onChange={(e) => setIssNote(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setIssueOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={issueMut.isPending}>
                Issue stock
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Reconcile Result Dialog */}
      <Dialog open={!!reconcileResult} onOpenChange={(o) => !o && setReconcileResult(null)}>
        <DialogContent title="Stock Ledger Reconciliation" description="Comparison between append-only stock ledger sums and current stock balances.">
          {reconcileResult ? (
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2">
                {reconcileResult.ok ? (
                  <>
                    <CheckCircle2 className="h-5 w-5 text-success" aria-hidden="true" />
                    <span className="font-medium text-success">All {reconcileResult.checked} variant-warehouse balances match the ledger.</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-5 w-5 text-destructive" aria-hidden="true" />
                    <span className="font-medium text-destructive">
                      Detected {reconcileResult.drifts.length} drift(s) across {reconcileResult.checked} checked balances.
                    </span>
                  </>
                )}
              </div>
              {reconcileResult.drifts.length > 0 ? (
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                        <th className="px-2 py-1.5">Variant</th>
                        <th className="px-2 py-1.5">Expected</th>
                        <th className="px-2 py-1.5">Actual</th>
                        <th className="px-2 py-1.5">Drift</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reconcileResult.drifts.map((d) => (
                        <tr key={`${d.variantId}-${d.warehouseId}`} className="border-b border-border last:border-0">
                          <td className="px-2 py-1.5 font-mono">{variantMap.get(d.variantId)?.sku ?? d.variantId}</td>
                          <td className="px-2 py-1.5 font-mono">{formatDecimal(d.expectedQtyOnHand)}</td>
                          <td className="px-2 py-1.5 font-mono">{formatDecimal(d.actualQtyOnHand)}</td>
                          <td className="px-2 py-1.5 font-mono text-destructive">{formatDecimal(d.qtyDrift)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
