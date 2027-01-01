'use client';

import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { Badge, type BadgeTone } from '@/components/ui/card';
import { useInventoryVariants, useInventoryWarehouses, type VariantOption, type Warehouse } from '@/components/inventory/types';
import { api, listOf } from '@/lib/api';
import { formatMoney as formatMoneyUtil } from '@/lib/utils';

export const MARGIN_TYPES = ['percent', 'fixed'] as const;
export type MarginType = (typeof MARGIN_TYPES)[number];

export const COST_TYPES = ['labour', 'overhead', 'packaging', 'utility', 'machine', 'other'] as const;
export type ManufacturingCostType = (typeof COST_TYPES)[number];

export const COST_BASES = ['per_unit', 'per_batch'] as const;
export type CostBasis = (typeof COST_BASES)[number];

export const WORK_ORDER_STATUSES = ['draft', 'released', 'in_progress', 'completed', 'cancelled'] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const MFG_TRANSFER_STATUSES = ['draft', 'in_transit', 'received', 'cancelled'] as const;
export type ManufacturingTransferStatus = (typeof MFG_TRANSFER_STATUSES)[number];

export const MANUFACTURING_PERMISSIONS = [
  'manufacturing.view',
  'manufacturing.bom.manage',
  'manufacturing.orders.manage',
] as const;

export interface ProductionUnit {
  id: string;
  code: string;
  name: string;
}

interface BreakdownVariant {
  variantId: string;
  sku: string | null;
  productName: string | null;
  productType: string | null;
  unitCode: string | null;
  qty: string;
}

export interface BomBreakdown {
  bomId: string;
  code: string;
  name: string;
  qty: string;
  items: (BreakdownVariant & {
    bomId: string;
    bomCode: string;
    department: ProductionUnit | null;
    materialCost: string;
    additionalCost: string;
    totalCost: string;
    components: BreakdownVariant[];
  })[];
  rawMaterials: (BreakdownVariant & { unitCost: string; totalCost: string; missingBom: boolean })[];
  totalCost: string;
  unitCost: string;
}

export interface BomEstimate {
  materialCostPerUnit: string;
  additionalCostPerUnit: string;
  totalUnitCost: string;
  unitMargin: string;
  suggestedSellingPrice: string;
  effectiveMarginPercent: string;
}

export interface BomLine {
  id: string;
  componentVariantId: string;
  sku?: string | null;
  name?: string | null;
  productName?: string | null;
  productType?: string | null;
  categoryName?: string | null;
  unitCode?: string | null;
  componentVariantSku?: string | null;
  componentVariantName?: string | null;
  componentProductName?: string | null;
  unitCost?: string | null;
  estimatedUnitCost?: string | null;
  estimatedLineCost?: string | null;
  qtyRequired: string;
  scrapPercent: string;
  notes?: string | null;
}

export interface BomCostItem {
  id: string;
  costType: ManufacturingCostType;
  description: string;
  amount: string;
  basis: CostBasis;
}

export interface BomSummary {
  id: string;
  code: string;
  name: string;
  finishedVariantId: string;
  finishedVariant?: {
    id: string;
    sku: string;
    name: string;
    productId: string;
    productName: string;
    productType?: string;
    unitCode: string;
  } | null;
  departmentId?: string | null;
  department?: ProductionUnit | null;
  finishedVariantSku?: string | null;
  finishedVariantName?: string | null;
  outputQty: string;
  marginType: MarginType;
  marginValue: string;
  isActive: boolean;
  notes?: string | null;
  version: number;
  lines?: BomLine[];
  costItems?: BomCostItem[];
  linesCount?: number;
  costItemsCount?: number;
  estimate?: BomEstimate | null;
  createdAt?: string;
}

export interface BomDetail extends BomSummary {
  lines: BomLine[];
  costItems: BomCostItem[];
  estimate: BomEstimate;
}

export interface WorkOrderMaterial {
  id: string;
  componentVariantId: string;
  sku?: string | null;
  name?: string | null;
  productName?: string | null;
  categoryName?: string | null;
  unitCode?: string | null;
  componentVariantSku?: string | null;
  componentVariantName?: string | null;
  plannedQty: string;
  issuedQty: string;
  actualUnitCost: string;
  totalCost: string;
}

export interface WorkOrderCost {
  id: string;
  costType: ManufacturingCostType;
  description: string;
  amount: string;
  basis: CostBasis;
  computedTotal: string;
  createdAt?: string;
}

export interface ManufacturingTransfer {
  id: string;
  transferNo: string;
  workOrderId: string;
  workOrderNo?: string | null;
  finishedVariantId: string;
  finishedVariantSku?: string | null;
  finishedVariantName?: string | null;
  fromWarehouseId: string;
  fromWarehouseName?: string | null;
  fromBranchId?: string | null;
  fromBranchName?: string | null;
  toWarehouseId: string;
  toWarehouseName?: string | null;
  toBranchId?: string | null;
  toBranchName?: string | null;
  qty: string;
  unitManufacturingCost: string;
  includeMargin: boolean;
  marginType: MarginType;
  marginValue: string;
  unitMargin: string;
  unitTransferPrice: string;
  totalCost: string;
  totalMargin: string;
  totalTransferValue: string;
  status: ManufacturingTransferStatus;
  dispatchedAt: string | null;
  receivedAt: string | null;
  notes?: string | null;
  version: number;
  createdAt?: string;
}

export interface WorkOrder {
  id: string;
  workOrderNo: string;
  status: WorkOrderStatus;
  bomId: string;
  bomCode?: string | null;
  bomName?: string | null;
  bom?: { code: string; name: string; department?: ProductionUnit | null } | null;
  finishedVariantId: string;
  finishedVariantSku?: string | null;
  finishedVariantName?: string | null;
  sourceWarehouseId: string;
  sourceWarehouseName?: string | null;
  destinationWarehouseId: string;
  destinationWarehouseName?: string | null;
  branchId: string | null;
  plannedQty: string;
  producedQty: string;
  scrapQty: string;
  materialsIssued: boolean;
  marginType: MarginType;
  marginValue: string;
  materialCost: string;
  additionalCost: string;
  totalManufacturingCost: string;
  unitManufacturingCost: string;
  unitMargin: string;
  unitSellingPrice: string;
  plannedStartDate?: string | null;
  plannedEndDate?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  batchNo: string | null;
  expiryDate?: string | null;
  notes?: string | null;
  version: number;
  createdAt: string;
}

export interface WorkOrderDetail extends WorkOrder {
  materials: WorkOrderMaterial[];
  costs: WorkOrderCost[];
  transfers: ManufacturingTransfer[];
}

export interface CostingReportOrder {
  id: string;
  workOrderNo: string;
  status: WorkOrderStatus;
  bomCode?: string | null;
  bomName?: string | null;
  finishedVariantId: string;
  finishedVariantSku?: string | null;
  finishedVariantName?: string | null;
  plannedQty: string;
  producedQty: string;
  scrapQty?: string;
  marginType: MarginType;
  marginValue: string;
  materialCost: string;
  additionalCost: string;
  totalManufacturingCost: string;
  unitManufacturingCost: string;
  unitMargin: string;
  unitSellingPrice: string;
  totalMargin?: string;
  totalSellingValue?: string;
  effectiveMarginPercent?: string;
  completedAt?: string | null;
  createdAt?: string;
}

export interface CostingReportSummary {
  totalOrders: number;
  completedOrders: number;
  totalUnitsProduced: string;
  totalMaterialCost: string;
  totalAdditionalCost: string;
  totalManufacturingCost: string;
  totalMarginValue: string;
  totalSellingValue: string;
  averageMarginPercent: string;
  totalTransfersCount: number;
  totalTransferredValue: string;
}

export interface CostingReport {
  summary: CostingReportSummary;
  orders: CostingReportOrder[];
}

export function formatMoney(value: string | number | null | undefined, currency?: string): string {
  return formatMoneyUtil(value, currency);
}

export function formatPercent(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '-';
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  return `${num.toFixed(2)}%`;
}

export function formatWarehouseLabel(w: Warehouse): string {
  return w.branch ? `${w.code} — ${w.name} (${w.branch.name})` : `${w.code} — ${w.name}`;
}

export function formatVariantLabel(v: VariantOption): string {
  return `${v.sku} — ${v.productName}${v.name && v.name !== v.productName ? ` / ${v.name}` : ''} (${v.unitCode})`;
}

export function computeMarginPercent(unitCostStr: string, unitMarginStr: string): string {
  const cost = Number(unitCostStr);
  const margin = Number(unitMarginStr);
  if (!Number.isFinite(cost) || !Number.isFinite(margin) || cost <= 0) return '0.00';
  return ((margin / cost) * 100).toFixed(2);
}

const MFG_STATUS_TONES: Record<string, BadgeTone> = {
  draft: 'neutral',
  released: 'info',
  in_progress: 'warning',
  completed: 'success',
  cancelled: 'danger',
  in_transit: 'warning',
  received: 'success',
  active: 'success',
  inactive: 'neutral',
};

export function ManufacturingStatusBadge({ status }: { status: string }) {
  return React.createElement(Badge, { tone: MFG_STATUS_TONES[status] ?? 'neutral' }, status.replace(/_/g, ' '));
}

export function useManufacturingBomsLookup(enabled = true) {
  return useQuery({
    queryKey: ['manufacturing', 'lookup', 'boms'],
    enabled,
    queryFn: async () => (await listOf<BomSummary>('/manufacturing/boms', { pageSize: 100, isActive: 'true' })).items,
  });
}

/** Active production units (manufacturing departments, managed under Settings). */
export function useProductionUnits() {
  return useQuery({
    queryKey: ['manufacturing', 'config', 'departments', 'active'],
    queryFn: async () => (await api.get<ProductionUnit[]>('/manufacturing/config/departments')).data,
  });
}

export function useManufacturingCostingReport(params: { from?: string; to?: string; status?: string } = {}, enabled = true) {
  return useQuery({
    queryKey: ['manufacturing', 'reports', 'costing', params],
    enabled,
    queryFn: async () =>
      (
        await api.get<CostingReport>('/manufacturing/reports/costing', {
          from: params.from || undefined,
          to: params.to || undefined,
          status: params.status || undefined,
        })
      ).data,
  });
}

export function useVariantLookupMap(enabled = true) {
  const query = useInventoryVariants(enabled, false);
  const map = React.useMemo(() => {
    const m = new Map<string, VariantOption>();
    for (const v of query.data ?? []) m.set(v.id, v);
    return m;
  }, [query.data]);
  return { ...query, map };
}

export function useWarehouseLookupMap(enabled = true) {
  const query = useInventoryWarehouses(enabled);
  const map = React.useMemo(() => {
    const m = new Map<string, Warehouse>();
    for (const w of query.data ?? []) m.set(w.id, w);
    return m;
  }, [query.data]);
  return { ...query, map };
}
