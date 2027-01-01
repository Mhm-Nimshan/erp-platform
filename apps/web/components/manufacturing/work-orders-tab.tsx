'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Factory,
  Package,
  Pencil,
  Play,
  Plus,
  Send,
  Settings2,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDateTime, formatDecimal, humanize } from '@/lib/utils';
import {
  COST_BASES,
  COST_TYPES,
  MARGIN_TYPES,
  WORK_ORDER_STATUSES,
  ManufacturingStatusBadge,
  computeMarginPercent,
  formatMoney,
  formatPercent,
  formatWarehouseLabel,
  useManufacturingBomsLookup,
  useManufacturingCostingReport,
  useProductionUnits,
  useVariantLookupMap,
  useWarehouseLookupMap,
  type CostBasis,
  type ManufacturingCostType,
  type ManufacturingTransfer,
  type MarginType,
  type WorkOrder,
  type WorkOrderDetail,
} from './types';

type TransferMode = 'two_step' | 'auto_dispatch' | 'instant';

export function WorkOrdersTab() {
  const { can, canAny } = useSession();
  const canManageOrders = can('manufacturing.orders.manage');
  const canManageTransfers = canAny('manufacturing.orders.manage', 'manufacturing.transfers.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const bomsLookup = useManufacturingBomsLookup();
  const warehouses = useWarehouseLookupMap();
  const variants = useVariantLookupMap();
  const units = useProductionUnits();
  const componentVariants = React.useMemo(
    () => (variants.data ?? []).filter((v) => v.productType !== 'finished_good'),
    [variants.data],
  );
  const kpiReport = useManufacturingCostingReport();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [statusFilter, setStatusFilter] = React.useState('');
  const [unitFilter, setUnitFilter] = React.useState('');

  // Create Work Order modal state
  const [createOpen, setCreateOpen] = React.useState(false);
  const [bomId, setBomId] = React.useState('');
  const [sourceWarehouseId, setSourceWarehouseId] = React.useState('');
  const [destinationWarehouseId, setDestinationWarehouseId] = React.useState('');
  const [plannedQty, setPlannedQty] = React.useState('10');
  const [marginType, setMarginType] = React.useState<MarginType>('percent');
  const [marginValue, setMarginValue] = React.useState('20');
  const [plannedStartDate, setPlannedStartDate] = React.useState('');
  const [plannedEndDate, setPlannedEndDate] = React.useState('');
  const [batchNo, setBatchNo] = React.useState('');
  const [expiryDate, setExpiryDate] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [createError, setCreateError] = React.useState<string | null>(null);

  // Selected Work Order Detail modal state
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  // Inline margin edit inside Detail modal
  const [editMarginType, setEditMarginType] = React.useState<MarginType>('percent');
  const [editMarginValue, setEditMarginValue] = React.useState('0');

  // Inline planned materials edit inside Detail modal (before materials are issued)
  const [editingMaterials, setEditingMaterials] = React.useState(false);
  const [materialDrafts, setMaterialDrafts] = React.useState<{ componentVariantId: string; plannedQty: string }[]>([]);
  const [materialEditError, setMaterialEditError] = React.useState<string | null>(null);

  // Add cost line inside Detail modal
  const [newCostType, setNewCostType] = React.useState<ManufacturingCostType>('labour');
  const [newCostDesc, setNewCostDesc] = React.useState('');
  const [newCostAmount, setNewCostAmount] = React.useState('');
  const [newCostBasis, setNewCostBasis] = React.useState<CostBasis>('per_unit');

  // Complete Work Order modal state
  const [completeOpen, setCompleteOpen] = React.useState(false);
  const [compProducedQty, setCompProducedQty] = React.useState('');
  const [compScrapQty, setCompScrapQty] = React.useState('0');
  const [compAutoIssue, setCompAutoIssue] = React.useState(true);
  const [compUpdateSellingPrice, setCompUpdateSellingPrice] = React.useState(true);
  const [compBatchNo, setCompBatchNo] = React.useState('');
  const [compExpiryDate, setCompExpiryDate] = React.useState('');
  const [completeError, setCompleteError] = React.useState<string | null>(null);

  // Transfer Finished Goods modal state
  const [transferOrder, setTransferOrder] = React.useState<WorkOrder | null>(null);
  const [trToWarehouseId, setTrToWarehouseId] = React.useState('');
  const [trQty, setTrQty] = React.useState('');
  const [trIncludeMargin, setTrIncludeMargin] = React.useState(true);
  const [trMarginType, setTrMarginType] = React.useState<MarginType>('percent');
  const [trMarginValue, setTrMarginValue] = React.useState('0');
  const [trMode, setTrMode] = React.useState<TransferMode>('instant');
  const [trNotes, setTrNotes] = React.useState('');
  const [transferError, setTransferError] = React.useState<string | null>(null);

  const ordersQuery = useQuery({
    queryKey: ['manufacturing', 'work-orders', query, statusFilter, unitFilter],
    queryFn: () =>
      apiRequest<WorkOrder[], PageMeta>('/manufacturing/work-orders', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          status: statusFilter || undefined,
          departmentId: unitFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const detailQuery = useQuery({
    queryKey: ['manufacturing', 'work-orders', 'detail', selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => (await api.get<WorkOrderDetail>(`/manufacturing/work-orders/${selectedId}`)).data,
  });

  const openDetail = (wo: Pick<WorkOrder, 'id' | 'marginType' | 'marginValue'>) => {
    setSelectedId(wo.id);
    setEditMarginType(wo.marginType);
    setEditMarginValue(formatDecimal(wo.marginValue));
    setEditingMaterials(false);
    setMaterialEditError(null);
  };

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['manufacturing'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  const handleSelectBom = (nextBomId: string) => {
    setBomId(nextBomId);
    const chosen = (bomsLookup.data ?? []).find((b) => b.id === nextBomId);
    if (chosen) {
      setMarginType(chosen.marginType);
      setMarginValue(formatDecimal(chosen.marginValue));
    }
  };

  const openCreateModal = () => {
    setCreateError(null);
    setBomId('');
    setSourceWarehouseId('');
    setDestinationWarehouseId('');
    setPlannedQty('10');
    setMarginType('percent');
    setMarginValue('20');
    setPlannedStartDate('');
    setPlannedEndDate('');
    setBatchNo('');
    setExpiryDate('');
    setNotes('');
    setCreateOpen(true);
  };

  const openCompleteModal = (wo: WorkOrderDetail) => {
    setCompProducedQty(formatDecimal(wo.plannedQty));
    setCompScrapQty('0');
    setCompAutoIssue(!wo.materialsIssued);
    setCompUpdateSellingPrice(true);
    setCompBatchNo(wo.batchNo ?? '');
    setCompExpiryDate(wo.expiryDate ? wo.expiryDate.slice(0, 10) : '');
    setCompleteError(null);
    setCompleteOpen(true);
  };

  const openTransferModal = (wo: WorkOrder) => {
    setTransferOrder(wo);
    setTrToWarehouseId('');
    setTrQty(formatDecimal(wo.producedQty || wo.plannedQty));
    setTrIncludeMargin(true);
    setTrMarginType(wo.marginType);
    setTrMarginValue(formatDecimal(wo.marginValue));
    setTrMode('instant');
    setTrNotes('');
    setTransferError(null);
  };

  const createWorkOrder = useMutation({
    mutationFn: () =>
      api.post<WorkOrderDetail>('/manufacturing/work-orders', {
        bomId,
        sourceWarehouseId,
        destinationWarehouseId,
        plannedQty: plannedQty.trim(),
        marginType,
        marginValue: marginValue.trim() || '0',
        plannedStartDate: plannedStartDate || undefined,
        plannedEndDate: plannedEndDate || undefined,
        batchNo: batchNo.trim() || undefined,
        expiryDate: expiryDate || undefined,
        notes: notes.trim() || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message || 'Work order created');
      setCreateOpen(false);
      setCreateError(null);
      invalidateAll();
      if (res.data?.id) openDetail(res.data);
    },
    onError: (err) => setCreateError(errorMessage(err)),
  });

  const lifecycleMutation = useMutation({
    mutationFn: ({ id, action, version }: { id: string; action: 'release' | 'issue-materials' | 'cancel'; version: number }) =>
      api.post<WorkOrderDetail>(`/manufacturing/work-orders/${id}/${action}`, { version }),
    onSuccess: (res) => {
      toast.success(res.message || 'Work order updated');
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const completeMutation = useMutation({
    mutationFn: (wo: WorkOrderDetail) =>
      api.post<WorkOrderDetail>(`/manufacturing/work-orders/${wo.id}/complete`, {
        version: wo.version,
        producedQty: compProducedQty.trim() || undefined,
        scrapQty: compScrapQty.trim() || undefined,
        autoIssueMaterials: compAutoIssue,
        updateSellingPrice: compUpdateSellingPrice,
        batchNo: compBatchNo.trim() || undefined,
        expiryDate: compExpiryDate || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message || 'Production completed');
      setCompleteOpen(false);
      setCompleteError(null);
      invalidateAll();
    },
    onError: (err) => setCompleteError(errorMessage(err)),
  });

  const addCostMutation = useMutation({
    mutationFn: (workOrderId: string) =>
      api.post<WorkOrderDetail>(`/manufacturing/work-orders/${workOrderId}/costs`, {
        costType: newCostType,
        description: newCostDesc.trim(),
        amount: newCostAmount.trim(),
        basis: newCostBasis,
      }),
    onSuccess: (res) => {
      toast.success(res.message || 'Manufacturing cost added');
      setNewCostDesc('');
      setNewCostAmount('');
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const deleteCostMutation = useMutation({
    mutationFn: ({ workOrderId, costId }: { workOrderId: string; costId: string }) =>
      api.delete<WorkOrderDetail>(`/manufacturing/work-orders/${workOrderId}/costs/${costId}`),
    onSuccess: (res) => {
      toast.success(res.message || 'Cost line removed');
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const updateMarginMutation = useMutation({
    mutationFn: (wo: WorkOrderDetail) =>
      api.patch<WorkOrderDetail>(`/manufacturing/work-orders/${wo.id}/margin`, {
        version: wo.version,
        marginType: editMarginType,
        marginValue: editMarginValue.trim() || '0',
      }),
    onSuccess: (res) => {
      toast.success(res.message || 'Manufacturing margin updated');
      invalidateAll();
    },
    onError: (err) => toast.error(err),
  });

  const updateMaterialsMutation = useMutation({
    mutationFn: (wo: WorkOrderDetail) => {
      const cleaned = materialDrafts
        .filter((m) => m.componentVariantId && Number(m.plannedQty) > 0)
        .map((m) => ({
          componentVariantId: m.componentVariantId,
          plannedQty: m.plannedQty.trim(),
        }));
      if (cleaned.length === 0) {
        throw new Error('Keep at least one raw material with quantity greater than 0.');
      }
      return api.patch<WorkOrderDetail>(`/manufacturing/work-orders/${wo.id}/materials`, {
        version: wo.version,
        materials: cleaned,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message || 'Planned materials updated');
      setEditingMaterials(false);
      setMaterialEditError(null);
      invalidateAll();
    },
    onError: (err) => setMaterialEditError(errorMessage(err)),
  });

  const startEditingMaterials = (wo: WorkOrderDetail) => {
    setMaterialDrafts(
      wo.materials.map((m) => ({
        componentVariantId: m.componentVariantId,
        plannedQty: formatDecimal(m.plannedQty),
      })),
    );
    setMaterialEditError(null);
    setEditingMaterials(true);
  };

  const createTransferMutation = useMutation({
    mutationFn: (wo: WorkOrder) =>
      api.post<ManufacturingTransfer>(`/manufacturing/work-orders/${wo.id}/transfers`, {
        toWarehouseId: trToWarehouseId,
        qty: trQty.trim(),
        includeMargin: trIncludeMargin,
        marginType: trIncludeMargin ? trMarginType : undefined,
        marginValue: trIncludeMargin ? trMarginValue.trim() || '0' : undefined,
        autoDispatch: trMode === 'auto_dispatch',
        instantTransfer: trMode === 'instant',
        notes: trNotes.trim() || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message || 'Finished goods transfer created');
      setTransferOrder(null);
      setTransferError(null);
      invalidateAll();
    },
    onError: (err) => setTransferError(errorMessage(err)),
  });

  // Live transfer pricing preview
  const transferPreview = React.useMemo(() => {
    if (!transferOrder) return null;
    const qtyNum = Math.max(Number(trQty) || 0, 0);
    const unitCost = Number(transferOrder.unitManufacturingCost) || 0;
    const mv = Number(trMarginValue) || 0;
    const unitMargin = trIncludeMargin
      ? trMarginType === 'percent'
        ? unitCost * (mv / 100)
        : mv
      : 0;
    const unitTransferPrice = unitCost + unitMargin;
    const totalCost = unitCost * qtyNum;
    const totalMargin = unitMargin * qtyNum;
    const totalTransferValue = unitTransferPrice * qtyNum;

    const fromWh = warehouses.map.get(transferOrder.destinationWarehouseId);
    const toWh = warehouses.map.get(trToWarehouseId);
    const isInterBranch = Boolean(
      fromWh?.branch?.id && toWh?.branch?.id && fromWh.branch.id !== toWh.branch.id,
    );

    return {
      unitCost: unitCost.toFixed(2),
      unitMargin: unitMargin.toFixed(2),
      unitTransferPrice: unitTransferPrice.toFixed(2),
      totalCost: totalCost.toFixed(2),
      totalMargin: totalMargin.toFixed(2),
      totalTransferValue: totalTransferValue.toFixed(2),
      fromWh,
      toWh,
      isInterBranch,
    };
  }, [transferOrder, trQty, trIncludeMargin, trMarginType, trMarginValue, trToWarehouseId, warehouses.map]);

  const columns: Column<WorkOrder>[] = [
    {
      key: 'workOrderNo',
      header: 'Work Order',
      sortKey: 'workOrderNo',
      cell: (wo) => (
        <div>
          <button
            type="button"
            className="font-mono text-xs font-semibold text-primary hover:underline"
            onClick={() => openDetail(wo)}
          >
            {wo.workOrderNo}
          </button>
          {wo.batchNo ? <p className="text-[11px] text-muted-foreground">Batch: {wo.batchNo}</p> : null}
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Finished Product / BOM',
      cell: (wo) => {
        const v = variants.map.get(wo.finishedVariantId);
        return (
          <div>
            <p className="font-medium">{wo.finishedVariantName ?? v?.productName ?? wo.finishedVariantId.slice(0, 8)}</p>
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">{wo.finishedVariantSku ?? v?.sku ?? ''}</span>
              {wo.bomCode ? ` · ${wo.bomCode}` : ''}
            </p>
          </div>
        );
      },
    },
    {
      key: 'warehouses',
      header: 'Warehouses',
      cell: (wo) => {
        const src = warehouses.map.get(wo.sourceWarehouseId);
        const dst = warehouses.map.get(wo.destinationWarehouseId);
        return (
          <div className="flex items-center gap-1 text-xs">
            <span>{wo.sourceWarehouseName ?? src?.name ?? '-'}</span>
            <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="font-medium">{wo.destinationWarehouseName ?? dst?.name ?? '-'}</span>
          </div>
        );
      },
    },
    {
      key: 'qty',
      header: 'Qty (Prod / Plan)',
      className: 'text-right tabular-nums',
      cell: (wo) => (
        <div>
          <p className="font-medium">
            {formatDecimal(wo.producedQty)} / {formatDecimal(wo.plannedQty)}
          </p>
          {Number(wo.scrapQty) > 0 ? <p className="text-[11px] text-destructive">Scrap: {formatDecimal(wo.scrapQty)}</p> : null}
        </div>
      ),
    },
    {
      key: 'totalCost',
      header: 'Total Cost',
      className: 'text-right tabular-nums',
      cell: (wo) => (
        <div>
          <p className="font-medium">{formatMoney(wo.totalManufacturingCost)}</p>
          <p className="text-[11px] text-muted-foreground">Unit: {formatMoney(wo.unitManufacturingCost)}</p>
        </div>
      ),
    },
    {
      key: 'selling',
      header: 'Selling / Margin',
      className: 'text-right tabular-nums',
      cell: (wo) => (
        <div>
          <p className="font-medium text-primary">{formatMoney(wo.unitSellingPrice)}</p>
          <p className="text-[11px] text-success">
            +{formatMoney(wo.unitMargin)} ({wo.marginType === 'percent' ? `${formatDecimal(wo.marginValue)}%` : 'fixed'})
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      cell: (wo) => (
        <div className="space-y-0.5">
          <ManufacturingStatusBadge status={wo.status} />
          {wo.materialsIssued && wo.status !== 'completed' && wo.status !== 'cancelled' ? (
            <p className="text-[11px] text-muted-foreground">Materials issued</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (wo) => (
        <div className="flex justify-end gap-1">
          <Button variant="secondary" size="sm" onClick={() => openDetail(wo)}>
            <Settings2 className="h-3.5 w-3.5" aria-hidden="true" /> Manage
          </Button>
          {wo.status === 'completed' && canManageTransfers ? (
            <Button variant="ghost" size="sm" onClick={() => openTransferModal(wo)}>
              <Truck className="h-3.5 w-3.5 text-primary" aria-hidden="true" /> Transfer
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const kpi = kpiReport.data?.summary;
  const detail = detailQuery.data;
  const isDetailEditable = detail ? detail.status !== 'cancelled' && detail.status !== 'completed' : false;
  const isMarginEditable = detail ? detail.status !== 'cancelled' : false;

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs text-muted-foreground">Total Work Orders</p>
            {kpiReport.isPending ? (
              <Skeleton className="mt-2 h-7 w-16" />
            ) : (
              <>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{kpi?.totalOrders ?? 0}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{kpi?.completedOrders ?? 0} completed</p>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs text-muted-foreground">Completed Units</p>
            {kpiReport.isPending ? (
              <Skeleton className="mt-2 h-7 w-20" />
            ) : (
              <>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{formatDecimal(kpi?.totalUnitsProduced ?? '0')}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Total finished output</p>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs text-muted-foreground">Total Manufacturing Cost</p>
            {kpiReport.isPending ? (
              <Skeleton className="mt-2 h-7 w-24" />
            ) : (
              <>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(kpi?.totalManufacturingCost ?? '0')}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Mat: {formatMoney(kpi?.totalMaterialCost ?? '0')} · OH: {formatMoney(kpi?.totalAdditionalCost ?? '0')}
                </p>
              </>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs text-muted-foreground">Average Margin %</p>
            {kpiReport.isPending ? (
              <Skeleton className="mt-2 h-7 w-20" />
            ) : (
              <>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-success">
                  {formatPercent(kpi?.averageMarginPercent ?? '0')}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Margin value: +{formatMoney(kpi?.totalMarginValue ?? '0')}
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Work Orders Table Card */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Factory className="h-4 w-4 text-primary" aria-hidden="true" />
              Production Work Orders
            </CardTitle>
            <CardDescription>
              Schedule production runs, issue raw materials, track direct/overhead costs, set selling margins, and transfer finished stock across branches.
            </CardDescription>
          </div>
          {canManageOrders ? (
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New Work Order
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
          <Select
            aria-label="Filter work orders by status"
            className="w-44"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            {WORK_ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter work orders by production unit"
            className="w-52"
            value={unitFilter}
            onChange={(e) => {
              setUnitFilter(e.target.value);
              setQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All production units</option>
            {(units.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Manufacturing work orders"
          columns={columns}
          rows={ordersQuery.data?.data}
          meta={ordersQuery.data?.meta}
          query={query}
          onQueryChange={(p) => setQuery((c) => ({ ...c, ...p }))}
          loading={ordersQuery.isFetching}
          error={ordersQuery.error}
          onRetry={() => void ordersQuery.refetch()}
          rowKey={(wo) => wo.id}
          emptyTitle="No work orders yet"
          emptyDescription="Create a work order from an active BOM to begin manufacturing finished goods."
          emptyAction={
            canManageOrders ? (
              <Button size="sm" onClick={openCreateModal}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Create Work Order
              </Button>
            ) : undefined
          }
        />
      </Card>

      {/* Create Work Order Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          title="Create Production Work Order"
          description="Select a BOM, source warehouse for raw materials, destination warehouse for finished goods, and planned batch size."
          className="max-w-2xl"
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createWorkOrder.mutate();
            }}
          >
            <FormError message={createError} />

            <Field label="Bill of Materials (BOM)" htmlFor="wo-bom" required>
              <Select id="wo-bom" required value={bomId} onChange={(e) => handleSelectBom(e.target.value)}>
                <option value="">Select active BOM...</option>
                {(bomsLookup.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name} {b.finishedVariantSku ? `(${b.finishedVariantSku})` : ''}
                    {b.department ? ` · ${b.department.name}` : ''}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Raw Material Source Warehouse" htmlFor="wo-src-wh" required>
                <Select id="wo-src-wh" required value={sourceWarehouseId} onChange={(e) => setSourceWarehouseId(e.target.value)}>
                  <option value="">Select source warehouse...</option>
                  {(warehouses.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {formatWarehouseLabel(w)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Finished Goods Destination Warehouse" htmlFor="wo-dst-wh" required>
                <Select id="wo-dst-wh" required value={destinationWarehouseId} onChange={(e) => setDestinationWarehouseId(e.target.value)}>
                  <option value="">Select destination warehouse...</option>
                  {(warehouses.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {formatWarehouseLabel(w)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Planned Qty" htmlFor="wo-qty" required>
                <Input id="wo-qty" type="number" step="any" min="0.0001" required value={plannedQty} onChange={(e) => setPlannedQty(e.target.value)} />
              </Field>
              <Field label="Margin Type" htmlFor="wo-mtype">
                <Select id="wo-mtype" value={marginType} onChange={(e) => setMarginType(e.target.value as MarginType)}>
                  {MARGIN_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t === 'percent' ? 'Percentage (%)' : 'Fixed / Unit'}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={marginType === 'percent' ? 'Margin (%)' : 'Fixed Margin'} htmlFor="wo-mval">
                <Input id="wo-mval" type="number" step="any" min="0" value={marginValue} onChange={(e) => setMarginValue(e.target.value)} />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Batch Number" htmlFor="wo-batch">
                <Input id="wo-batch" placeholder="e.g. BATCH-2026-01" value={batchNo} onChange={(e) => setBatchNo(e.target.value)} />
              </Field>
              <Field label="Expiry Date" htmlFor="wo-expiry">
                <Input id="wo-expiry" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Planned Start Date" htmlFor="wo-start">
                <Input id="wo-start" type="date" value={plannedStartDate} onChange={(e) => setPlannedStartDate(e.target.value)} />
              </Field>
              <Field label="Planned End Date" htmlFor="wo-end">
                <Input id="wo-end" type="date" value={plannedEndDate} onChange={(e) => setPlannedEndDate(e.target.value)} />
              </Field>
            </div>

            <Field label="Notes" htmlFor="wo-notes">
              <Textarea id="wo-notes" placeholder="Shop-floor instructions or notes..." value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>

            <DialogFooter>
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createWorkOrder.isPending}>
                Create Work Order
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Work Order Detail & Operations Modal */}
      <Dialog open={Boolean(selectedId)} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent
          title={detail ? `${detail.workOrderNo} — Production & Costing` : 'Work Order Details'}
          description="Manage lifecycle operations, raw material issues, direct/overhead manufacturing costs, margin pricing, and branch transfers."
          className="max-w-4xl"
        >
          {detailQuery.isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-36 w-full" />
              <Skeleton className="h-36 w-full" />
            </div>
          ) : detailQuery.isError ? (
            <ErrorState error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
          ) : detail ? (
            <div className="space-y-5">
              {/* Summary Meta Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/30 p-3 text-sm">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {detail.finishedVariantName ?? variants.map.get(detail.finishedVariantId)?.productName ?? detail.finishedVariantId}
                    </span>
                    {detail.finishedVariantSku ? (
                      <span className="font-mono text-xs text-muted-foreground">{detail.finishedVariantSku}</span>
                    ) : null}
                    <ManufacturingStatusBadge status={detail.status} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    BOM: {detail.bomCode ?? detail.bomId.slice(0, 8)} {detail.bomName ? `(${detail.bomName})` : ''} ·
                    Qty: {formatDecimal(detail.producedQty)} / {formatDecimal(detail.plannedQty)}
                    {Number(detail.scrapQty) > 0 ? ` (Scrap: ${formatDecimal(detail.scrapQty)})` : ''}
                    {detail.batchNo ? ` · Batch: ${detail.batchNo}` : ''}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Source: {detail.sourceWarehouseName ?? warehouses.map.get(detail.sourceWarehouseId)?.name ?? '-'} → Destination:{' '}
                    {detail.destinationWarehouseName ?? warehouses.map.get(detail.destinationWarehouseId)?.name ?? '-'}
                  </p>
                </div>

                {/* Lifecycle Actions */}
                <div className="flex flex-wrap gap-2">
                  {canManageOrders && detail.status === 'draft' ? (
                    <Button
                      size="sm"
                      loading={lifecycleMutation.isPending && lifecycleMutation.variables?.action === 'release'}
                      onClick={() => lifecycleMutation.mutate({ id: detail.id, action: 'release', version: detail.version })}
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" /> Release
                    </Button>
                  ) : null}

                  {canManageOrders && (detail.status === 'released' || detail.status === 'in_progress') && !detail.materialsIssued ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={lifecycleMutation.isPending && lifecycleMutation.variables?.action === 'issue-materials'}
                      onClick={() => lifecycleMutation.mutate({ id: detail.id, action: 'issue-materials', version: detail.version })}
                    >
                      <Package className="h-3.5 w-3.5" aria-hidden="true" /> Issue Materials
                    </Button>
                  ) : null}

                  {canManageOrders && (detail.status === 'released' || detail.status === 'in_progress') ? (
                    <Button size="sm" onClick={() => openCompleteModal(detail)}>
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Complete Production
                    </Button>
                  ) : null}

                  {canManageTransfers && detail.status === 'completed' ? (
                    <Button size="sm" onClick={() => openTransferModal(detail)}>
                      <Truck className="h-3.5 w-3.5" aria-hidden="true" /> Transfer to Warehouse / Branch
                    </Button>
                  ) : null}

                  {canManageOrders && detail.status !== 'completed' && detail.status !== 'cancelled' ? (
                    <Button
                      variant="destructive"
                      size="sm"
                      loading={lifecycleMutation.isPending && lifecycleMutation.variables?.action === 'cancel'}
                      onClick={() => lifecycleMutation.mutate({ id: detail.id, action: 'cancel', version: detail.version })}
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Cancel
                    </Button>
                  ) : null}
                </div>
              </div>

              {/* Live Cost & Margin Breakdown Card */}
              <Card>
                <CardHeader className="py-3">
                  <CardTitle className="text-sm">Live Cost &amp; Margin Breakdown</CardTitle>
                  <CardDescription>
                    Material Cost + Direct/Overhead Cost = Total Manufacturing Cost, plus your manufacturing margin.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded-md border border-border p-2.5">
                      <p className="text-xs text-muted-foreground">Material Cost</p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatMoney(detail.materialCost)}</p>
                    </div>
                    <div className="rounded-md border border-border p-2.5">
                      <p className="text-xs text-muted-foreground">Labour / OH Cost</p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatMoney(detail.additionalCost)}</p>
                    </div>
                    <div className="rounded-md border border-border bg-muted/40 p-2.5">
                      <p className="text-xs text-muted-foreground">Total Mfg Cost</p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatMoney(detail.totalManufacturingCost)}</p>
                    </div>
                    <div className="rounded-md border border-border p-2.5">
                      <p className="text-xs text-muted-foreground">Unit Cost</p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatMoney(detail.unitManufacturingCost)}</p>
                    </div>
                    <div className="rounded-md border border-border p-2.5">
                      <p className="text-xs text-muted-foreground">
                        Unit Margin ({computeMarginPercent(detail.unitManufacturingCost, detail.unitMargin)}%)
                      </p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-success">+{formatMoney(detail.unitMargin)}</p>
                    </div>
                    <div className="rounded-md border border-primary/30 bg-primary/5 p-2.5">
                      <p className="text-xs text-muted-foreground">Unit Selling Price</p>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-primary">{formatMoney(detail.unitSellingPrice)}</p>
                    </div>
                  </div>

                  {/* Inline Edit Manufacturing Margin */}
                  {canManageOrders && isMarginEditable ? (
                    <form
                      className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-muted/20 p-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        updateMarginMutation.mutate(detail);
                      }}
                    >
                      <div className="flex flex-col gap-1">
                        <label htmlFor="wo-edit-mtype" className="text-xs font-medium text-muted-foreground">
                          Margin Type
                        </label>
                        <Select
                          id="wo-edit-mtype"
                          className="h-8 w-36"
                          value={editMarginType}
                          onChange={(e) => setEditMarginType(e.target.value as MarginType)}
                        >
                          {MARGIN_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t === 'percent' ? 'Percent (%)' : 'Fixed / Unit'}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor="wo-edit-mval" className="text-xs font-medium text-muted-foreground">
                          {editMarginType === 'percent' ? 'Margin (%)' : 'Fixed Amount'}
                        </label>
                        <Input
                          id="wo-edit-mval"
                          type="number"
                          step="any"
                          min="0"
                          className="h-8 w-32"
                          value={editMarginValue}
                          onChange={(e) => setEditMarginValue(e.target.value)}
                        />
                      </div>
                      <Button type="submit" variant="secondary" size="sm" loading={updateMarginMutation.isPending}>
                        Update Margin
                      </Button>
                    </form>
                  ) : null}
                </CardContent>
              </Card>

              {/* Materials Table */}
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Raw Materials ({detail.materials.length})</h3>
                  <div className="flex items-center gap-2">
                    {canManageOrders && !detail.materialsIssued && (detail.status === 'draft' || detail.status === 'released') && !editingMaterials ? (
                      <Button variant="secondary" size="sm" onClick={() => startEditingMaterials(detail)}>
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit Quantities
                      </Button>
                    ) : null}
                    <Badge tone={detail.materialsIssued ? 'success' : 'warning'}>
                      {detail.materialsIssued ? 'Materials Issued' : 'Pending Issue'}
                    </Badge>
                  </div>
                </div>

                {editingMaterials ? (
                  <form
                    className="space-y-2.5 rounded-md border border-border bg-muted/20 p-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      updateMaterialsMutation.mutate(detail);
                    }}
                  >
                    <FormError message={materialEditError} />
                    <p className="text-xs text-muted-foreground">
                      Adjust raw material quantities for this specific job before issuing stock from the warehouse.
                    </p>
                    <div className="space-y-2">
                      {materialDrafts.map((m, idx) => {
                        const v = m.componentVariantId ? variants.map.get(m.componentVariantId) : undefined;
                        return (
                          <div key={idx} className="grid items-center gap-2 sm:grid-cols-12">
                            <div className="sm:col-span-7">
                              <Select
                                aria-label={`Work order material ${idx + 1}`}
                                value={m.componentVariantId}
                                onChange={(e) =>
                                  setMaterialDrafts((list) => list.map((x, i) => (i === idx ? { ...x, componentVariantId: e.target.value } : x)))
                                }
                              >
                                <option value="">Select component...</option>
                                {componentVariants.map((rv) => (
                                  <option key={rv.id} value={rv.id}>
                                    {rv.categoryName ? `[${rv.categoryName}] ` : ''}
                                    {rv.sku} — {rv.productName} ({rv.unitCode})
                                  </option>
                                ))}
                              </Select>
                            </div>
                            <div className="sm:col-span-4">
                              <Input
                                aria-label={`Work order material ${idx + 1} quantity`}
                                type="number"
                                step="any"
                                min="0.0001"
                                required
                                placeholder={v ? `Qty (${v.unitCode})` : 'Planned Qty'}
                                value={m.plannedQty}
                                onChange={(e) =>
                                  setMaterialDrafts((list) => list.map((x, i) => (i === idx ? { ...x, plannedQty: e.target.value } : x)))
                                }
                              />
                            </div>
                            <div className="flex justify-end sm:col-span-1">
                              {materialDrafts.length > 1 ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label="Remove material"
                                  onClick={() => setMaterialDrafts((list) => list.filter((_, i) => i !== idx))}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setMaterialDrafts((list) => [...list, { componentVariantId: '', plannedQty: '1' }])}
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Material
                      </Button>
                      <div className="flex gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setEditingMaterials(false)}>
                          Cancel
                        </Button>
                        <Button type="submit" size="sm" loading={updateMaterialsMutation.isPending}>
                          Save Materials
                        </Button>
                      </div>
                    </div>
                  </form>
                ) : (
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                          <th className="px-3 py-2 font-medium">Component</th>
                          <th className="px-3 py-2 text-center font-medium">Units</th>
                          <th className="px-3 py-2 text-right font-medium">Planned Qty</th>
                          <th className="px-3 py-2 text-right font-medium">Issued Qty</th>
                          <th className="px-3 py-2 text-right font-medium">Unit Cost</th>
                          <th className="px-3 py-2 text-right font-medium">Total Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.materials.map((m) => {
                          const v = variants.map.get(m.componentVariantId);
                          const displayName = m.productName ?? m.componentVariantName ?? v?.productName ?? m.componentVariantId;
                          const displaySku = m.sku ?? m.componentVariantSku ?? v?.sku;
                          const displayUnit = m.unitCode ?? v?.unitCode ?? '-';
                          return (
                            <tr key={m.id} className="border-b border-border last:border-0">
                              <td className="px-3 py-2">
                                <span className="font-medium">{displayName}</span>
                                {displaySku ? (
                                  <span className="ml-1.5 font-mono text-xs text-muted-foreground">{displaySku}</span>
                                ) : null}
                                {m.categoryName ?? v?.categoryName ? (
                                  <span className="ml-1.5 text-xs text-muted-foreground">({m.categoryName ?? v?.categoryName})</span>
                                ) : null}
                              </td>
                              <td className="px-3 py-2 text-center text-xs uppercase text-muted-foreground">{displayUnit}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatDecimal(m.plannedQty)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatDecimal(m.issuedQty)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatMoney(m.actualUnitCost)}</td>
                              <td className="px-3 py-2 text-right font-medium tabular-nums">{formatMoney(m.totalCost)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Additional Manufacturing Costs Section */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold">Direct &amp; Overhead Manufacturing Costs ({detail.costs.length})</h3>
                {detail.costs.length > 0 ? (
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                          <th className="px-3 py-2 font-medium">Cost Type</th>
                          <th className="px-3 py-2 font-medium">Description</th>
                          <th className="px-3 py-2 font-medium">Basis</th>
                          <th className="px-3 py-2 text-right font-medium">Rate</th>
                          <th className="px-3 py-2 text-right font-medium">Computed Total</th>
                          {canManageOrders && isDetailEditable ? <th className="px-3 py-2 text-right font-medium">Remove</th> : null}
                        </tr>
                      </thead>
                      <tbody>
                        {detail.costs.map((c) => (
                          <tr key={c.id} className="border-b border-border last:border-0">
                            <td className="px-3 py-2">
                              <Badge>{humanize(c.costType)}</Badge>
                            </td>
                            <td className="px-3 py-2">{c.description}</td>
                            <td className="px-3 py-2 text-xs text-muted-foreground">{humanize(c.basis)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{formatMoney(c.amount)}</td>
                            <td className="px-3 py-2 text-right font-medium tabular-nums">{formatMoney(c.computedTotal)}</td>
                            {canManageOrders && isDetailEditable ? (
                              <td className="px-3 py-2 text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Delete cost ${c.description}`}
                                  loading={deleteCostMutation.isPending && deleteCostMutation.variables?.costId === c.id}
                                  onClick={() => deleteCostMutation.mutate({ workOrderId: detail.id, costId: c.id })}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                                </Button>
                              </td>
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No additional cost lines added to this work order yet.</p>
                )}

                {canManageOrders && isDetailEditable ? (
                  <form
                    className="grid gap-2 rounded-md border border-border bg-muted/20 p-3 sm:grid-cols-12"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addCostMutation.mutate(detail.id);
                    }}
                  >
                    <div className="sm:col-span-2">
                      <Select aria-label="New cost type" className="h-8" value={newCostType} onChange={(e) => setNewCostType(e.target.value as ManufacturingCostType)}>
                        {COST_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {humanize(t)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-4">
                      <Input
                        aria-label="Cost description"
                        required
                        className="h-8"
                        placeholder="e.g. Operator overtime, electricity..."
                        value={newCostDesc}
                        onChange={(e) => setNewCostDesc(e.target.value)}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        aria-label="Cost amount"
                        type="number"
                        step="any"
                        min="0"
                        required
                        className="h-8"
                        placeholder="Amount"
                        value={newCostAmount}
                        onChange={(e) => setNewCostAmount(e.target.value)}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Select aria-label="Cost basis" className="h-8" value={newCostBasis} onChange={(e) => setNewCostBasis(e.target.value as CostBasis)}>
                        {COST_BASES.map((b) => (
                          <option key={b} value={b}>
                            {humanize(b)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Button type="submit" variant="secondary" size="sm" className="w-full" loading={addCostMutation.isPending}>
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Cost
                      </Button>
                    </div>
                  </form>
                ) : null}
              </div>

              {/* Related Transfers on this Work Order */}
              {detail.transfers.length > 0 ? (
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Finished-Goods Transfers ({detail.transfers.length})</h3>
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                          <th className="px-3 py-2 font-medium">Transfer #</th>
                          <th className="px-3 py-2 font-medium">Destination</th>
                          <th className="px-3 py-2 text-right font-medium">Qty</th>
                          <th className="px-3 py-2 text-right font-medium">Unit Price</th>
                          <th className="px-3 py-2 text-right font-medium">Total Value</th>
                          <th className="px-3 py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.transfers.map((tr) => {
                          const toWh = warehouses.map.get(tr.toWarehouseId);
                          return (
                            <tr key={tr.id} className="border-b border-border last:border-0">
                              <td className="px-3 py-2 font-mono text-xs font-medium">{tr.transferNo}</td>
                              <td className="px-3 py-2 text-xs">
                                {tr.toWarehouseName ?? toWh?.name ?? tr.toWarehouseId}
                                {tr.toBranchName ?? toWh?.branch?.name ? (
                                  <span className="text-muted-foreground"> ({tr.toBranchName ?? toWh?.branch?.name})</span>
                                ) : null}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatDecimal(tr.qty)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {formatMoney(tr.unitTransferPrice)}
                                {tr.includeMargin ? <span className="ml-1 text-[11px] text-success">(+margin)</span> : null}
                              </td>
                              <td className="px-3 py-2 text-right font-medium tabular-nums">{formatMoney(tr.totalTransferValue)}</td>
                              <td className="px-3 py-2">
                                <ManufacturingStatusBadge status={tr.status} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                <span>Created {formatDateTime(detail.createdAt)}</span>
                {detail.completedAt ? <span>Completed {formatDateTime(detail.completedAt)}</span> : null}
                {detail.plannedEndDate ? <span>Target date: {formatDate(detail.plannedEndDate)}</span> : null}
              </div>

              <DialogFooter>
                <Button variant="secondary" onClick={() => setSelectedId(null)}>
                  Close
                </Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Complete Production Modal */}
      <Dialog open={completeOpen} onOpenChange={setCompleteOpen}>
        <DialogContent
          title={detail ? `Complete Production — ${detail.workOrderNo}` : 'Complete Production'}
          description="Record actual finished output, scrap quantity, and post finished goods into destination warehouse inventory."
          className="max-w-lg"
        >
          {detail ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                completeMutation.mutate(detail);
              }}
            >
              <FormError message={completeError} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Produced Qty" htmlFor="comp-prod" required>
                  <Input id="comp-prod" type="number" step="any" min="0.0001" required value={compProducedQty} onChange={(e) => setCompProducedQty(e.target.value)} />
                </Field>
                <Field label="Scrap Qty" htmlFor="comp-scrap">
                  <Input id="comp-scrap" type="number" step="any" min="0" value={compScrapQty} onChange={(e) => setCompScrapQty(e.target.value)} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Batch Number" htmlFor="comp-batch">
                  <Input id="comp-batch" value={compBatchNo} onChange={(e) => setCompBatchNo(e.target.value)} />
                </Field>
                <Field label="Expiry Date" htmlFor="comp-exp">
                  <Input id="comp-exp" type="date" value={compExpiryDate} onChange={(e) => setCompExpiryDate(e.target.value)} />
                </Field>
              </div>
              <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={compAutoIssue} onChange={(e) => setCompAutoIssue(e.target.checked)} className="mt-0.5" />
                  <span>
                    <span className="font-medium">Auto-issue remaining raw materials</span>
                    <span className="block text-xs text-muted-foreground">
                      Automatically deduct BOM raw materials from source warehouse if not already issued.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={compUpdateSellingPrice} onChange={(e) => setCompUpdateSellingPrice(e.target.checked)} className="mt-0.5" />
                  <span>
                    <span className="font-medium">Update product selling price</span>
                    <span className="block text-xs text-muted-foreground">
                      Apply the calculated unit selling price (cost + manufacturing margin) to the finished product variant.
                    </span>
                  </span>
                </label>
              </div>
              <DialogFooter>
                <Button variant="secondary" onClick={() => setCompleteOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={completeMutation.isPending}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Complete Production
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Transfer Finished Goods to Warehouse / Other Branch Modal */}
      <Dialog open={Boolean(transferOrder)} onOpenChange={(open) => !open && setTransferOrder(null)}>
        <DialogContent
          title={transferOrder ? `Transfer Finished Goods — ${transferOrder.workOrderNo}` : 'Transfer Finished Goods'}
          description="Move manufactured stock to another warehouse or branch with optional manufacturing margin pricing."
          className="max-w-xl"
        >
          {transferOrder ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createTransferMutation.mutate(transferOrder);
              }}
            >
              <FormError message={transferError} />

              <div className="rounded-md border border-border bg-muted/30 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {transferOrder.finishedVariantName ?? variants.map.get(transferOrder.finishedVariantId)?.productName ?? transferOrder.finishedVariantId}
                    </p>
                    <p className="text-muted-foreground">
                      From:{' '}
                      {transferPreview?.fromWh
                        ? formatWarehouseLabel(transferPreview.fromWh)
                        : transferOrder.destinationWarehouseName ?? transferOrder.destinationWarehouseId}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium text-foreground">Produced: {formatDecimal(transferOrder.producedQty)}</p>
                    <p className="text-muted-foreground">Unit Cost: {formatMoney(transferOrder.unitManufacturingCost)}</p>
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Target Warehouse (Branch)" htmlFor="tr-dst" required className="sm:col-span-2">
                  <Select id="tr-dst" required value={trToWarehouseId} onChange={(e) => setTrToWarehouseId(e.target.value)}>
                    <option value="">Select target warehouse...</option>
                    {(warehouses.data ?? [])
                      .filter((w) => w.id !== transferOrder.destinationWarehouseId)
                      .map((w) => (
                        <option key={w.id} value={w.id}>
                          {formatWarehouseLabel(w)}
                        </option>
                      ))}
                  </Select>
                </Field>
                <Field label="Transfer Qty" htmlFor="tr-qty" required>
                  <Input id="tr-qty" type="number" step="any" min="0.0001" required value={trQty} onChange={(e) => setTrQty(e.target.value)} />
                </Field>
              </div>

              {transferPreview?.isInterBranch ? (
                <div className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-primary">
                  <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    <strong>Inter-Branch Transfer:</strong> {transferPreview.fromWh?.branch?.name} → {transferPreview.toWh?.branch?.name}
                  </span>
                </div>
              ) : null}

              {/* Include Manufacturing Margin Toggle */}
              <div className="space-y-3 rounded-md border border-border p-3">
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={trIncludeMargin} onChange={(e) => setTrIncludeMargin(e.target.checked)} className="mt-0.5" />
                  <span>
                    <span className="font-medium">Include Manufacturing Margin in Transfer Price</span>
                    <span className="block text-xs text-muted-foreground">
                      When enabled, the receiving warehouse/branch receives stock valued at Manufacturing Cost + Margin instead of cost only.
                    </span>
                  </span>
                </label>

                {trIncludeMargin ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Transfer Margin Type" htmlFor="tr-mtype">
                      <Select id="tr-mtype" value={trMarginType} onChange={(e) => setTrMarginType(e.target.value as MarginType)}>
                        {MARGIN_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t === 'percent' ? 'Percentage (%)' : 'Fixed Amount / Unit'}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label={trMarginType === 'percent' ? 'Margin (%)' : 'Fixed Margin / Unit'} htmlFor="tr-mval">
                      <Input id="tr-mval" type="number" step="any" min="0" value={trMarginValue} onChange={(e) => setTrMarginValue(e.target.value)} />
                    </Field>
                  </div>
                ) : null}
              </div>

              {/* Execution Mode */}
              <Field label="Transfer Execution Mode" htmlFor="tr-mode" required>
                <Select id="tr-mode" value={trMode} onChange={(e) => setTrMode(e.target.value as TransferMode)}>
                  <option value="instant">Instant Inter-Branch / Warehouse Transfer (Dispatch &amp; Receive Now)</option>
                  <option value="auto_dispatch">Auto-Dispatch (Deduct Source Now, Mark In-Transit)</option>
                  <option value="two_step">2-Step Draft (Manual Dispatch, then Manual Receive)</option>
                </Select>
              </Field>

              {/* Live Transfer Valuation Preview */}
              {transferPreview ? (
                <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-muted/30 p-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">Unit Cost</p>
                    <p className="font-semibold tabular-nums">{formatMoney(transferPreview.unitCost)}</p>
                    <p className="mt-1 text-muted-foreground">Total Cost: {formatMoney(transferPreview.totalCost)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Unit Margin</p>
                    <p className="font-semibold tabular-nums text-success">+{formatMoney(transferPreview.unitMargin)}</p>
                    <p className="mt-1 text-muted-foreground">Total Margin: +{formatMoney(transferPreview.totalMargin)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Unit Transfer Price</p>
                    <p className="font-semibold tabular-nums text-primary">{formatMoney(transferPreview.unitTransferPrice)}</p>
                    <p className="mt-1 font-medium text-foreground">Total: {formatMoney(transferPreview.totalTransferValue)}</p>
                  </div>
                </div>
              ) : null}

              <Field label="Transfer Notes" htmlFor="tr-notes">
                <Input id="tr-notes" placeholder="Waybill, branch request ref, or notes..." value={trNotes} onChange={(e) => setTrNotes(e.target.value)} />
              </Field>

              <DialogFooter>
                <Button variant="secondary" onClick={() => setTransferOrder(null)}>
                  Cancel
                </Button>
                <Button type="submit" loading={createTransferMutation.isPending}>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  {trMode === 'instant' ? 'Transfer Immediately' : trMode === 'auto_dispatch' ? 'Create & Dispatch' : 'Create Draft Transfer'}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
