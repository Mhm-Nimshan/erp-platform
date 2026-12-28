export type PosPaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'digital';
export type PosShiftStatus = 'open' | 'closed' | 'reconciled';
export type PosSaleStatus = 'held' | 'completed' | 'refunded' | 'partially_refunded' | 'voided';
export type PosSyncStatus = 'synced' | 'conflict';
export type PosRefundStatus = 'pending' | 'approved' | 'rejected';

export type QuotationStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'sent'
  | 'converted'
  | 'expired'
  | 'rejected'
  | 'cancelled';

export type SalesOrderStatus = 'draft' | 'confirmed' | 'partially_delivered' | 'delivered' | 'invoiced' | 'cancelled';
export type SalesInvoiceStatus = 'draft' | 'issued' | 'partially_paid' | 'paid' | 'voided';

export const SALES_PAYMENT_METHODS = ['cash', 'bank_transfer', 'cheque', 'card', 'other'] as const;
export type SalesPaymentMethod = (typeof SALES_PAYMENT_METHODS)[number];

export const SALES_PAYMENT_STATUSES = ['posted', 'voided'] as const;
export type SalesPaymentStatus = (typeof SALES_PAYMENT_STATUSES)[number];

export const SALES_CHEQUE_STATUSES = ['pending', 'deposited', 'cleared', 'bounced', 'cancelled', 'endorsed'] as const;
export type SalesChequeStatus = (typeof SALES_CHEQUE_STATUSES)[number];

export interface InventoryWarehouse {
  id: string;
  code: string;
  name: string;
  branchId: string | null;
  branch: { id: string; code: string; name: string } | null;
  address: string | null;
  isActive: boolean;
  version: number;
}

export interface InventoryVariant {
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
  barcodes?: { id: string; code: string; isPrimary: boolean }[];
}

export interface InventoryProduct {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: { id: string; code: string; name: string } | null;
  unit: { id: string; code: string; name: string; decimals: number };
  isStockTracked: boolean;
  costPrice: string;
  sellingPrice: string;
  isActive: boolean;
  variants: InventoryVariant[];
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
  };
}

export interface PosRegister {
  id: string;
  branchId: string;
  warehouseId: string;
  code: string;
  name: string;
  isActive: boolean;
  version: number;
  createdAt: string;
}

export interface PosCashMovement {
  id: string;
  kind: 'cash_in' | 'cash_out';
  amount: string;
  reason: string;
  createdBy: string;
  createdAt: string;
}

export interface PosShift {
  id: string;
  branchId: string;
  registerId: string;
  register: { id: string; code: string; name: string; branchId: string; warehouseId: string };
  shiftNo: string;
  cashierId: string;
  openedAt: string;
  closedAt: string | null;
  openingFloat: string;
  expectedCash: string | null;
  actualCash: string | null;
  variance: string | null;
  status: PosShiftStatus;
  notes: string | null;
  version: number;
  cashMovements: PosCashMovement[];
}

export interface PosSaleLine {
  id: string;
  variantId: string;
  qty: string;
  unitPrice: string;
  unitCost: string;
  discountPercent: string;
  taxRate: string;
  lineTotal: string;
}

export interface PosPayment {
  id: string;
  method: PosPaymentMethod;
  amount: string;
  reference: string | null;
  createdAt: string;
}

export interface PosSale {
  id: string;
  branchId: string;
  warehouseId: string;
  shiftId: string;
  receiptNo: string;
  customerId: string | null;
  deviceId: string | null;
  isOffline: boolean;
  syncStatus: PosSyncStatus;
  conflictDetails: unknown;
  currency: string;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  cogsAmount: string;
  loyaltyEarned: string;
  changeDue: string;
  status: PosSaleStatus;
  soldAt: string;
  createdBy: string;
  createdAt: string;
  lines: PosSaleLine[];
  payments: PosPayment[];
}

export interface PosReceiptPayload {
  saleId: string;
  receiptNo: string;
  reprint: boolean;
  reprintedAt: string;
  company: string;
  currency: string;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  changeDue: string;
  loyaltyEarned: string;
  renderedText: string;
}

export interface OfflineQueuedSale {
  id: string;
  shiftId: string;
  deviceId: string;
  soldAt: string;
  customerId?: string;
  currency: string;
  cartDiscountAmount?: string;
  cartDiscountPercent?: string;
  lines: {
    variantId: string;
    qty: string;
    unitPrice?: string;
    discountPercent?: string;
    taxRate?: string;
  }[];
  payments: {
    method: PosPaymentMethod;
    amount: string;
    reference?: string;
  }[];
  /** Local display summary only (stripped before POST /pos/sync). */
  previewTotal: string;
  itemCount: number;
}

export interface OfflineSyncResultItem {
  id: string;
  status: 'created' | 'duplicate' | 'conflict';
  receiptNo: string;
  syncStatus: string;
  conflictDetails: unknown;
}

export interface OfflineSyncResponse {
  processed: number;
  created: number;
  duplicates: number;
  conflicts: number;
  results: OfflineSyncResultItem[];
}

export interface PosRefund {
  id: string;
  branchId: string;
  refundNo: string;
  saleId: string;
  shiftId: string;
  reason: string;
  refundMethod: PosPaymentMethod;
  totalAmount: string;
  lines: {
    saleLineId: string;
    variantId: string;
    qty: string;
    unitPrice: string;
    lineTotal: string;
  }[];
  status: PosRefundStatus;
  requestedBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface SalesQuotationLine {
  id: string;
  variantId: string;
  description: string | null;
  qty: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
  lineTotal: string;
}

export interface SalesQuotation {
  id: string;
  branchId: string | null;
  quoteNo: string;
  customerId: string;
  quoteDate: string;
  validUntil: string;
  currency: string;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  status: QuotationStatus;
  workflowInstanceId: string | null;
  salesRepId: string | null;
  notes: string | null;
  version: number;
  createdAt: string;
  lines: SalesQuotationLine[];
}

export interface SalesOrderLine {
  id: string;
  variantId: string;
  description: string | null;
  qtyOrdered: string;
  qtyDelivered: string;
  reservationId: string | null;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
  lineTotal: string;
}

export interface SalesOrder {
  id: string;
  branchId: string | null;
  orderNo: string;
  quotationId: string | null;
  customerId: string;
  warehouseId: string;
  orderDate: string;
  currency: string;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  status: SalesOrderStatus;
  salesRepId: string | null;
  commissionRate: string;
  notes: string | null;
  version: number;
  createdAt: string;
  lines: SalesOrderLine[];
}

export interface SalesDelivery {
  id: string;
  branchId: string | null;
  deliveryNo: string;
  salesOrderId: string;
  warehouseId: string;
  deliveryDate: string;
  status: string;
  notes: string | null;
  createdAt: string;
  lines: {
    id: string;
    salesOrderLineId: string;
    variantId: string;
    qtyDelivered: string;
    unitCost: string;
  }[];
}

export interface SalesCreditNote {
  id: string;
  branchId: string | null;
  creditNo: string;
  invoiceId: string;
  customerId: string;
  creditDate: string;
  reason: string;
  totalAmount: string;
  restock: boolean;
  warehouseId: string | null;
  lines: unknown;
  createdAt: string;
}

export interface SalesInvoiceLine {
  id: string;
  variantId: string | null;
  description: string;
  qty: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
  lineTotal: string;
}

export interface SalesInvoice {
  id: string;
  branchId: string | null;
  invoiceNo: string;
  salesOrderId: string | null;
  customerId: string;
  invoiceDate: string;
  dueDate: string;
  currency: string;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  balanceDue?: string;
  overpaidAmount?: string;
  isOverpaid?: boolean;
  status: SalesInvoiceStatus;
  salesRepId: string | null;
  commissionAmt: string;
  issuedAt: string | null;
  version: number;
  createdAt: string;
  lines: SalesInvoiceLine[];
  creditNotes: SalesCreditNote[];
}

export interface SalesPayment {
  id: string;
  paymentNo: string;
  branchId: string | null;
  customerId: string;
  customer: { id: string; customerCode: string; name: string };
  salesInvoiceId: string;
  invoice: {
    id: string;
    invoiceNo: string;
    totalAmount: string;
    paidAmount: string;
    status: SalesInvoiceStatus;
  };
  paymentDate: string | null;
  amount: string;
  currency: string;
  method: SalesPaymentMethod;
  reference: string | null;
  bankAccountId: string | null;
  bankName: string | null;
  bankBranch: string | null;
  chequeNo: string | null;
  chequeDate: string | null;
  chequeStatus: SalesChequeStatus | null;
  endorsedToSupplierId?: string | null;
  endorsedToSupplierName?: string | null;
  notes: string | null;
  status: SalesPaymentStatus;
  voidedAt: string | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerBalanceRow {
  customerId: string;
  customerCode: string;
  name: string;
  phone: string | null;
  status: string;
  currency: string;
  creditLimit: string;
  invoiceCount: number;
  openInvoiceCount: number;
  totalInvoiced: string;
  creditNoteCount?: number;
  totalCreditNotes?: string;
  totalPaid: string;
  returnedChequeCount?: number;
  returnedChequeAmount?: string;
  openInvoicesBalance: string;
  overpaidAmount: string;
  netBalance: string;
}

export interface CustomerBalanceCurrencyTotal {
  currency: string;
  customerCount: number;
  customersWithBalance: number;
  invoiceCount: number;
  openInvoiceCount: number;
  totalInvoiced: string;
  creditNoteCount?: number;
  totalCreditNotes?: string;
  totalPaid: string;
  returnedChequeCount?: number;
  returnedChequeAmount?: string;
  openInvoicesBalance: string;
  overpaidAmount: string;
  netBalance: string;
}

export interface CustomerBalancesSummary {
  customers: CustomerBalanceRow[];
  totalsByCurrency: CustomerBalanceCurrencyTotal[];
}

export type CustomerStatementEntryType = 'invoice' | 'credit_note' | 'payment' | 'returned_cheque';

export interface CustomerStatementEntry {
  id: string;
  type: CustomerStatementEntryType;
  date: string;
  particulars: string;
  note: string | null;
  qty: string | null;
  rcptNo: string | null;
  debit: string;
  credit: string;
  balance: string;
  invoiceNo: string | null;
}

export interface CustomerStatementOrderRow {
  invoiceId: string;
  date: string;
  orderNo: string | null;
  invoiceNo: string;
  salesRepName: string | null;
  status: string;
  total: string;
  creditNotes: string;
  paid: string;
  balance: string;
}

export interface CustomerStatementChequeRow {
  paymentId: string;
  date: string;
  paymentNo: string;
  invoiceNo: string;
  chequeNo: string | null;
  bankName: string | null;
  bankBranch: string | null;
  chequeDate: string | null;
  amount: string;
  status: string;
}

export interface CustomerStatementReturnChequeRow {
  paymentId: string;
  date: string;
  refNo: string;
  invoiceNo: string;
  customerName: string;
  chequeNo: string | null;
  bankName: string | null;
  bankBranch: string | null;
  amount: string;
  status: string;
}

export interface CustomerStatement {
  customer: {
    id: string;
    customerCode: string;
    name: string;
    phone: string | null;
    email: string | null;
    status: string;
    currency: string;
    creditLimit: string;
  };
  period: {
    from: string | null;
    to: string | null;
  };
  openingBalance: string;
  totalDebit: string;
  totalCredit: string;
  closingBalance: string;
  entries: CustomerStatementEntry[];
  orders: CustomerStatementOrderRow[];
  ordersTotalBalance: string;
  cheques: CustomerStatementChequeRow[];
  chequesTotalAmount: string;
  returnedCheques: CustomerStatementReturnChequeRow[];
  returnedChequesTotalAmount: string;
}

export interface FlatVariantOption {
  variantId: string;
  sku: string;
  label: string;
  price: string;
  isStockTracked: boolean;
}
