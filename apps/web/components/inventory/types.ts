'use client';

import { useQuery } from '@tanstack/react-query';
import { listOf } from '@/lib/api';

export const PRODUCT_TYPES = ['raw_material', 'semi_finished', 'finished_good'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export function formatProductType(t: ProductType | string | undefined): string {
  if (t === 'raw_material') return 'Raw Material';
  return t === 'semi_finished' ? 'Semi-finished Item' : 'Complete Product';
}

export function productTypeTone(t: ProductType | string | undefined): 'warning' | 'info' | 'success' {
  if (t === 'raw_material') return 'warning';
  return t === 'semi_finished' ? 'info' : 'success';
}

export const INBOUND_MOVEMENTS = ['opening', 'receipt', 'return_in', 'transfer_in'] as const;
export type InboundMovementType = (typeof INBOUND_MOVEMENTS)[number];

export const OUTBOUND_MOVEMENTS = ['issue', 'return_out', 'transfer_out'] as const;
export type OutboundMovementType = (typeof OUTBOUND_MOVEMENTS)[number];

export const ALL_MOVEMENTS = [...INBOUND_MOVEMENTS, ...OUTBOUND_MOVEMENTS, 'adjustment'] as const;
export type MovementType = (typeof ALL_MOVEMENTS)[number];

export const ADJUSTMENT_REASONS = ['count', 'damage', 'loss', 'found', 'expiry', 'other'] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export const ADJUSTMENT_STATUSES = ['draft', 'pending_approval', 'posted', 'rejected', 'cancelled'] as const;
export type AdjustmentStatus = (typeof ADJUSTMENT_STATUSES)[number];

export const TRANSFER_STATUSES = ['draft', 'in_transit', 'received', 'cancelled'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export interface Category {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
  version: number;
  createdAt: string;
}

export interface Unit {
  id: string;
  code: string;
  name: string;
  decimals: number;
  isActive: boolean;
  version: number;
  createdAt: string;
}

export interface BarcodeRow {
  id: string;
  code: string;
  isPrimary: boolean;
}

export interface ProductVariant {
  id: string;
  productId: string;
  sku: string;
  name: string;
  isDefault: boolean;
  costPrice: string | null;
  sellingPrice: string | null;
  effectiveCostPrice?: string;
  effectiveSellingPrice?: string;
  isActive: boolean;
  version: number;
  createdAt: string;
  barcodes?: BarcodeRow[];
}

export interface Product {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: { id: string; code: string; name: string } | null;
  unit: { id: string; code: string; name: string; decimals: number };
  productType: ProductType;
  isStockTracked: boolean;
  costPrice: string;
  sellingPrice: string;
  isActive: boolean;
  version: number;
  createdAt: string;
  variants: ProductVariant[];
}

export interface BarcodeLookupResult {
  barcode: { id: string; code: string; isPrimary: boolean };
  variant: {
    id: string;
    sku: string;
    name: string;
    isDefault: boolean;
    isActive: boolean;
    effectiveCostPrice: string;
    effectiveSellingPrice: string;
  };
  product: {
    id: string;
    code: string;
    name: string;
    isStockTracked: boolean;
    isActive: boolean;
    category: { id: string; code: string; name: string } | null;
    unit: { id: string; code: string; name: string; decimals: number };
  };
}

export interface Warehouse {
  id: string;
  code: string;
  name: string;
  branchId: string | null;
  branch: { id: string; code: string; name: string } | null;
  address: string | null;
  isActive: boolean;
  version: number;
  createdAt: string;
}

export interface WarehouseLocation {
  id: string;
  warehouseId: string;
  code: string;
  name: string | null;
  isActive: boolean;
  version: number;
  createdAt: string;
}

export interface StockBalanceRow {
  id: string;
  warehouse: { id: string; code: string; name: string };
  variant: { id: string; sku: string; name: string };
  product: { id: string; code: string; name: string; unit: { code: string; decimals: number } };
  qtyOnHand: string;
  qtyReserved: string;
  qtyAvailable: string;
  avgCost: string;
  updatedAt: string;
}

export interface StockLedgerRow {
  id: string;
  seq: number;
  variantId: string;
  warehouseId: string;
  locationId: string | null;
  movementType: string;
  qtyChange: string;
  unitCost: string;
  balanceAfter: string;
  refType: string;
  refId: string;
  refNo: string | null;
  lineRef: string | null;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
  warehouse: { id: string; code: string; name: string };
  location: { id: string; code: string; name: string | null } | null;
  variant: { id: string; sku: string; name: string };
  product: { id: string; code: string; name: string };
}

export interface ValuationReport {
  asOf: string;
  totalQty: string;
  totalValue: string;
  byWarehouse: {
    warehouse: { id: string; code: string; name: string };
    itemCount: number;
    totalQty: string;
    totalValue: string;
  }[];
  items: {
    warehouse: { id: string; code: string; name: string };
    variant: { id: string; sku: string; name: string };
    product: { id: string; code: string; name: string; category: { id: string; code: string; name: string } | null; unit: string };
    qtyOnHand: string;
    qtyReserved: string;
    qtyAvailable: string;
    avgCost: string;
    totalValue: string;
  }[];
}

export interface LowStockAlert {
  reorderLevelId: string;
  warehouse: { id: string; code: string; name: string };
  variant: { id: string; sku: string; name: string };
  product: { id: string; code: string; name: string };
  unit: string;
  qtyOnHand: string;
  qtyReserved: string;
  qtyAvailable: string;
  reorderLevel: string;
  reorderQty: string;
  deficit: string;
}

export interface ReconciliationDrift {
  variantId: string;
  warehouseId: string;
  expectedQtyOnHand: string;
  actualQtyOnHand: string;
  qtyDrift: string;
  expectedQtyReserved: string;
  actualQtyReserved: string;
  reservedDrift: string;
}

export interface ReconcileResult {
  ok: boolean;
  checked: number;
  drifts: ReconciliationDrift[];
}

export interface ReorderLevel {
  id: string;
  warehouse: { id: string; code: string; name: string };
  variant: { id: string; sku: string; name: string };
  product: { id: string; code: string; name: string };
  unit: string;
  reorderLevel: string;
  reorderQty: string;
  version: number;
  createdAt: string;
}

export interface StockTransfer {
  id: string;
  transferNo: string;
  status: TransferStatus;
  fromWarehouse: { id: string; code: string; name: string; branchId: string | null };
  toWarehouse: { id: string; code: string; name: string; branchId: string | null };
  isInterBranch: boolean;
  includeMargin: boolean;
  marginType: TransferMarginType;
  marginValue: string;
  /** Totals are set at dispatch. */
  totalCost: string | null;
  totalMargin: string | null;
  totalTransferValue: string | null;
  note: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  version: number;
  createdAt: string;
  lines: {
    id: string;
    variantId: string;
    sku: string;
    variantName: string;
    product: { id: string; code: string; name: string };
    unit: string;
    qty: string;
    unitCost: string | null;
    unitMargin: string | null;
    unitTransferPrice: string | null;
  }[];
}

export type TransferMarginType = 'percent' | 'fixed';

export interface StockAdjustment {
  id: string;
  adjustmentNo: string;
  warehouse: { id: string; code: string; name: string };
  reason: AdjustmentReason;
  status: AdjustmentStatus;
  note: string | null;
  workflowInstanceId: string | null;
  postedAt: string | null;
  version: number;
  createdAt: string;
  lines: {
    id: string;
    variantId: string;
    sku: string;
    variantName: string;
    product: { id: string; code: string; name: string };
    unit: string;
    qtyChange: string;
    unitCost: string | null;
  }[];
}

export interface VariantOption {
  id: string;
  sku: string;
  name: string;
  productCode: string;
  productName: string;
  productType: ProductType;
  categoryName: string | null;
  unitCode: string;
  costPrice: string;
  isStockTracked: boolean;
}

export function useInventoryWarehouses(enabled = true) {
  return useQuery({
    queryKey: ['inventory', 'lookup', 'warehouses'],
    enabled,
    queryFn: async () => (await listOf<Warehouse>('/inventory/warehouses', { pageSize: 100, sort: 'name' })).items,
  });
}

export function useInventoryCategories(enabled = true) {
  return useQuery({
    queryKey: ['inventory', 'lookup', 'categories'],
    enabled,
    queryFn: async () => (await listOf<Category>('/inventory/categories', { pageSize: 100, sort: 'name' })).items,
  });
}

export function useInventoryUnits(enabled = true) {
  return useQuery({
    queryKey: ['inventory', 'lookup', 'units'],
    enabled,
    queryFn: async () => (await listOf<Unit>('/inventory/units', { pageSize: 100, sort: 'name' })).items,
  });
}

export function useInventoryVariants(enabled = true, stockTrackedOnly = true) {
  return useQuery({
    queryKey: ['inventory', 'lookup', 'variants', stockTrackedOnly],
    enabled,
    queryFn: async () => {
      const { items } = await listOf<Product>('/inventory/products', {
        pageSize: 100,
        sort: 'name',
        stockTrackedOnly: stockTrackedOnly ? 'true' : undefined,
      });
      const out: VariantOption[] = [];
      for (const p of items) {
        for (const v of p.variants) {
          if (!v.isActive) continue;
          out.push({
            id: v.id,
            sku: v.sku,
            name: v.name,
            productCode: p.code,
            productName: p.name,
            productType: p.productType ?? 'finished_good',
            categoryName: p.category?.name ?? null,
            unitCode: p.unit.code,
            costPrice: v.effectiveCostPrice ?? v.costPrice ?? p.costPrice ?? '0',
            isStockTracked: p.isStockTracked,
          });
        }
      }
      return out;
    },
  });
}
