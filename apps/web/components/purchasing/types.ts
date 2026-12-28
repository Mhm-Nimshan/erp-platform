'use client';

import { useQuery } from '@tanstack/react-query';
import { listOf } from '@/lib/api';

export const SUPPLIER_STATUSES = ['active', 'inactive'] as const;
export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number];

export const REQUISITION_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'rejected',
  'ordered',
  'cancelled',
] as const;
export type RequisitionStatus = (typeof REQUISITION_STATUSES)[number];

export const RFQ_STATUSES = ['open', 'closed', 'awarded', 'cancelled'] as const;
export type RfqStatus = (typeof RFQ_STATUSES)[number];

export const PO_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'partially_received',
  'received',
  'closed',
  'cancelled',
] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

export const GRN_STATUSES = ['draft', 'posted', 'cancelled'] as const;
export type GrnStatus = (typeof GRN_STATUSES)[number];

export const INVOICE_STATUSES = ['draft', 'approved', 'partially_paid', 'paid', 'voided'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'cheque', 'card', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['posted', 'voided'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CHEQUE_STATUSES = ['pending', 'deposited', 'cleared', 'bounced', 'cancelled', 'endorsed'] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

export const CHEQUE_SOURCES = ['own', 'party'] as const;
export type ChequeSource = (typeof CHEQUE_SOURCES)[number];

export const MATCH_STATUSES = ['matched', 'variance_warning', 'mismatch', 'not_applicable'] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const RETURN_STATUSES = ['draft', 'posted', 'cancelled'] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];

export interface SupplierContact {
  id: string;
  supplierId: string;
  name: string;
  role: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
}

export interface Supplier {
  id: string;
  supplierNo: string;
  name: string;
  category: string | null;
  registrationNo: string | null;
  taxId: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  paymentTermDays: number;
  currency: string;
  openingBalance: string;
  openingBalanceDate: string | null;
  status: SupplierStatus;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  contacts: SupplierContact[];
}

export interface SupplierBalanceRow {
  supplierId: string;
  supplierNo: string;
  name: string;
  currency: string;
  status: SupplierStatus;
  openingBalance: string;
  openingBalanceDate: string | null;
  openInvoiceCount: number;
  openInvoicesBalance: string;
  totalBalance: string;
}

export interface SupplierBalanceCurrencyTotal {
  currency: string;
  supplierCount: number;
  openInvoiceCount: number;
  openingBalance: string;
  openInvoicesBalance: string;
  totalBalance: string;
}

export interface SupplierBalancesSummary {
  suppliers: SupplierBalanceRow[];
  totalsByCurrency: SupplierBalanceCurrencyTotal[];
}

export interface RequisitionLine {
  id: string;
  variantId: string;
  description: string | null;
  qty: string;
  estimatedUnitCost: string;
}

export interface PurchaseRequisition {
  id: string;
  reqNo: string;
  branchId: string | null;
  requestedBy: string;
  neededBy: string | null;
  justification: string | null;
  status: RequisitionStatus;
  workflowInstanceId: string | null;
  estimatedTotal: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  lines: RequisitionLine[];
}

export interface RfqItem {
  variantId: string;
  description: string | null;
  qty: string;
}

export interface QuotationLine {
  variantId: string;
  description: string | null;
  qty: string;
  unitCost: string;
  lineTotal?: string;
}

export interface SupplierQuotation {
  id: string;
  rfqId: string;
  supplierId: string;
  supplier: { id: string; supplierNo: string; name: string };
  quoteRef: string | null;
  currency: string;
  totalAmount: string;
  leadTimeDays: number | null;
  validUntil: string | null;
  lines: QuotationLine[];
  isSelected: boolean;
  createdAt: string;
}

export interface Rfq {
  id: string;
  rfqNo: string;
  requisitionId: string | null;
  title: string;
  dueDate: string | null;
  status: RfqStatus;
  items: RfqItem[];
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  quotations: SupplierQuotation[];
}

export interface RankedQuotation {
  rank: number;
  id: string;
  supplierId: string;
  supplierName?: string;
  quoteRef?: string | null;
  currency: string;
  totalAmount: string;
  leadTimeDays: number | null;
  validUntil?: string | null;
  isSelected: boolean;
  isLowestTotal: boolean;
  isFastestDelivery: boolean;
  varianceFromLowestAmount: string;
  varianceFromLowestPercent: string;
}

export interface RfqComparison {
  rfqId: string;
  rfqNo: string;
  title: string;
  status: RfqStatus;
  count: number;
  lowestTotalQuotationId: string | null;
  fastestDeliveryQuotationId: string | null;
  ranked: RankedQuotation[];
}

export interface PurchaseOrderLine {
  id: string;
  variantId: string;
  description: string | null;
  qtyOrdered: string;
  qtyReceived: string;
  qtyInvoiced: string;
  unitCost: string;
  taxRate: string;
  lineTotal: string;
}

export interface PurchaseOrder {
  id: string;
  poNo: string;
  revision: number;
  branchId: string | null;
  supplierId: string;
  supplier: { id: string; supplierNo: string; name: string; currency: string };
  warehouseId: string;
  requisitionId: string | null;
  orderDate: string | null;
  expectedDate: string | null;
  currency: string;
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  status: PoStatus;
  workflowInstanceId: string | null;
  notes: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  lines: PurchaseOrderLine[];
}

export interface GrnLine {
  id: string;
  purchaseOrderLineId: string;
  variantId: string;
  qtyReceived: string;
  unitCost: string;
  batchNo: string | null;
  expiryDate: string | null;
}

export interface GoodsReceivedNote {
  id: string;
  grnNo: string;
  branchId: string | null;
  purchaseOrderId: string;
  purchaseOrder: { id: string; poNo: string; currency: string; status: string };
  supplierId: string;
  supplier: { id: string; supplierNo: string; name: string };
  warehouseId: string;
  receivedDate: string | null;
  status: GrnStatus;
  totalCost: string;
  notes: string | null;
  postedAt: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  lines: GrnLine[];
}

export interface ThreeWayMatchLineDetail {
  purchaseOrderLineId: string | null;
  variantId: string | null;
  description: string;
  status: 'matched' | 'variance_warning' | 'mismatch';
  reasons: string[];
  poOrderedQty: string | null;
  grnReceivedQty: string | null;
  previouslyInvoicedQty: string;
  invoicedQty: string;
  qtyVariance: string | null;
  qtyVariancePercent: string | null;
  poUnitCost: string | null;
  invoicedUnitCost: string;
  priceVariance: string | null;
  priceVariancePercent: string | null;
}

export interface ThreeWayMatchDetails {
  tolerancePercent?: string;
  summary?: {
    totalLines: number;
    matchedLines: number;
    warningLines: number;
    mismatchLines: number;
  };
  lines?: ThreeWayMatchLineDetail[];
}

export interface SupplierInvoiceLine {
  id: string;
  purchaseOrderLineId: string | null;
  variantId: string | null;
  description: string;
  qty: string;
  unitCost: string;
  taxRate: string;
  lineTotal: string;
}

export interface SupplierInvoice {
  id: string;
  invoiceNo: string;
  supplierRef: string;
  branchId: string | null;
  supplierId: string;
  supplier: { id: string; supplierNo: string; name: string };
  purchaseOrderId: string | null;
  purchaseOrder: { id: string; poNo: string; status: string } | null;
  grnId: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  currency: string;
  subtotal: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  balanceDue: string;
  overpaidAmount?: string;
  isOverpaid?: boolean;
  matchStatus: MatchStatus;
  matchDetails: ThreeWayMatchDetails | null;
  status: InvoiceStatus;
  approvedAt: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  lines: SupplierInvoiceLine[];
}

export interface SupplierPayment {
  id: string;
  paymentNo: string;
  branchId: string | null;
  supplierId: string;
  supplier: { id: string; supplierNo: string; name: string };
  supplierInvoiceId: string;
  invoice: {
    id: string;
    invoiceNo: string;
    supplierRef: string;
    totalAmount: string;
    paidAmount: string;
    status: InvoiceStatus;
  };
  paymentDate: string | null;
  amount: string;
  currency: string;
  method: PaymentMethod;
  reference: string | null;
  bankAccountId: string | null;
  bankName: string | null;
  bankBranch: string | null;
  chequeNo: string | null;
  chequeDate: string | null;
  chequeStatus: ChequeStatus | null;
  chequeSource: ChequeSource | null;
  partyChequeSalesPaymentId: string | null;
  partyChequeId: string | null;
  partyDrawerName: string | null;
  notes: string | null;
  status: PaymentStatus;
  voidedAt: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseReturnLine {
  id: string;
  variantId: string;
  qty: string;
  unitCost: string;
}

export interface PurchaseReturn {
  id: string;
  returnNo: string;
  branchId: string | null;
  supplierId: string;
  supplier: { id: string; supplierNo: string; name: string };
  warehouseId: string;
  grnId: string | null;
  returnDate: string | null;
  reason: string;
  status: ReturnStatus;
  totalAmount: string;
  postedAt: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  lines: PurchaseReturnLine[];
}

export interface VariantChoice {
  id: string;
  sku: string;
  name: string;
  productCode: string;
  productName: string;
  productType: 'raw_material' | 'finished_good';
  costPrice: string;
}

export interface WarehouseChoice {
  id: string;
  code: string;
  name: string;
}

interface ProductLookupRow {
  id: string;
  code: string;
  name: string;
  productType?: 'raw_material' | 'finished_good';
  costPrice: string;
  variants: {
    id: string;
    sku: string;
    name: string;
    isActive: boolean;
    effectiveCostPrice?: string;
    costPrice: string | null;
  }[];
}

export function formatPurchasingVariantLabel(v: VariantChoice): string {
  const tag = v.productType === 'raw_material' ? 'Raw Material' : 'Complete Product';
  return `${v.sku} — ${v.productName} [${tag}]`;
}

export function useSuppliersLookup(enabled = true) {
  return useQuery({
    queryKey: ['procurement', 'lookup', 'suppliers'],
    enabled,
    queryFn: async () => (await listOf<Supplier>('/procurement/suppliers', { pageSize: 100, status: 'active', sort: 'name' })).items,
  });
}

export function useWarehousesLookup(enabled = true) {
  return useQuery({
    queryKey: ['procurement', 'lookup', 'warehouses'],
    enabled,
    queryFn: async () => (await listOf<WarehouseChoice>('/inventory/warehouses', { pageSize: 100, sort: 'name' })).items,
  });
}

export function useVariantsLookup(enabled = true) {
  return useQuery({
    queryKey: ['procurement', 'lookup', 'variants'],
    enabled,
    queryFn: async () => {
      const { items } = await listOf<ProductLookupRow>('/inventory/products', { pageSize: 100, sort: 'name' });
      const out: VariantChoice[] = [];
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
            costPrice: v.effectiveCostPrice ?? v.costPrice ?? p.costPrice ?? '0',
          });
        }
      }
      return out;
    },
  });
}

export function usePurchaseOrdersLookup(enabled = true) {
  return useQuery({
    queryKey: ['procurement', 'lookup', 'purchase-orders'],
    enabled,
    queryFn: async () => (await listOf<PurchaseOrder>('/procurement/purchase-orders', { pageSize: 100, sort: '-createdAt' })).items,
  });
}
