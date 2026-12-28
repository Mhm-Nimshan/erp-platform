import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RequestContext } from '../../common/auth/request-context';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { Prisma } from '../../generated/prisma/client';
import { notFound } from '../rbac/guards';

export type Tx = Prisma.TransactionClient;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DECIMAL_MONEY_RE = /^\d{1,15}(\.\d{1,4})?$/;
export const DECIMAL_QTY_RE = /^\d{1,15}(\.\d{1,4})?$/;
export const DECIMAL_RATE_RE = /^\d{1,3}(\.\d{1,6})?$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const CURRENCY_RE = /^[A-Z]{3}$/;

export const SALES_QUOTATION_ENTITY = 'sales_quotation';

export const QUOTATION_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'sent',
  'converted',
  'expired',
  'rejected',
  'cancelled',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const SALES_ORDER_STATUSES = [
  'draft',
  'confirmed',
  'partially_delivered',
  'delivered',
  'invoiced',
  'cancelled',
] as const;
export type SalesOrderStatus = (typeof SALES_ORDER_STATUSES)[number];

export const SALES_INVOICE_STATUSES = ['draft', 'issued', 'partially_paid', 'paid', 'voided'] as const;
export type SalesInvoiceStatus = (typeof SALES_INVOICE_STATUSES)[number];

export const SALES_PAYMENT_METHODS = ['cash', 'bank_transfer', 'cheque', 'card', 'other'] as const;
export type SalesPaymentMethod = (typeof SALES_PAYMENT_METHODS)[number];

export const SALES_PAYMENT_STATUSES = ['posted', 'voided'] as const;
export type SalesPaymentStatus = (typeof SALES_PAYMENT_STATUSES)[number];

export const CHEQUE_STATUSES = ['pending', 'deposited', 'cleared', 'bounced', 'cancelled', 'endorsed'] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

export const POS_SHIFT_STATUSES = ['open', 'closed', 'reconciled'] as const;
export type PosShiftStatus = (typeof POS_SHIFT_STATUSES)[number];

export const POS_CASH_MOVEMENT_KINDS = ['cash_in', 'cash_out'] as const;
export type PosCashMovementKind = (typeof POS_CASH_MOVEMENT_KINDS)[number];

export const POS_SALE_STATUSES = ['held', 'completed', 'refunded', 'partially_refunded', 'voided'] as const;
export type PosSaleStatus = (typeof POS_SALE_STATUSES)[number];

export const POS_SYNC_STATUSES = ['synced', 'conflict'] as const;
export type PosSyncStatus = (typeof POS_SYNC_STATUSES)[number];

export const POS_PAYMENT_METHODS = ['cash', 'card', 'bank_transfer', 'digital'] as const;
export type PosPaymentMethod = (typeof POS_PAYMENT_METHODS)[number];

export const POS_REFUND_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type PosRefundStatus = (typeof POS_REFUND_STATUSES)[number];

export const POS_RECEIPT_FORMATS = ['thermal_80mm', 'thermal_58mm', 'a4'] as const;
export type PosReceiptFormat = (typeof POS_RECEIPT_FORMATS)[number];

export const LOYALTY_KINDS = ['earn', 'redeem', 'reversal', 'adjustment'] as const;
export type LoyaltyKind = (typeof LOYALTY_KINDS)[number];

export const invalid = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

/** Strictly parses YYYY-MM-DD into a UTC midnight Date, rejecting impossible dates like 2026-02-30. */
export function parseIsoDate(s: string): Date | null {
  if (!DATE_RE.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function parseDate(s: string, field: string): Date {
  const d = parseIsoDate(s);
  if (!d) throw invalid(field, 'must be a valid calendar date (YYYY-MM-DD)');
  return d;
}

export function isoDate(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export async function companyToday(tx: Tx, companyId: string): Promise<string> {
  const c = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } });
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: c.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Branch scope filter for documents whose branchId is nullable (null = company-wide). */
export function branchScope(
  ctx: RequestContext,
): { OR: [{ branchId: null }, { branchId: { in: string[] } }] } | Record<string, never> {
  return ctx.branchIds ? { OR: [{ branchId: null }, { branchId: { in: [...ctx.branchIds] } }] } : {};
}

/** Branch scope filter for entities that always belong to a specific branch (POS registers, shifts, sales). */
export function strictBranchScope(
  ctx: RequestContext,
): { branchId: { in: string[] } } | Record<string, never> {
  return ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {};
}

export function isBranchInScope(ctx: RequestContext, branchId: string | null | undefined): boolean {
  if (!branchId || !ctx.branchIds) return true;
  return ctx.branchIds.includes(branchId);
}

export function assertBranchAllowed(ctx: RequestContext, branchId: string | null | undefined): void {
  if (!isBranchInScope(ctx, branchId)) {
    throw new ForbiddenException({ code: 'FORBIDDEN', message: 'That branch is outside your access' });
  }
}

/** Confirms that a branch exists in the company, is active, and is inside the caller's branch scope. */
export async function assertBranch(tx: Tx, ctx: RequestContext, branchId: string | null | undefined): Promise<void> {
  if (!branchId) return;
  assertBranchAllowed(ctx, branchId);
  const b = await tx.branch.findFirst({
    where: { id: branchId, companyId: ctx.companyId, isActive: true },
    select: { id: true },
  });
  if (!b) throw new BusinessRuleException('BRANCH_NOT_FOUND', 'Branch not found or inactive', 422);
}

/** Confirms that a warehouse exists in the company, is active, and is visible within the caller's branch scope. */
export async function assertActiveWarehouse(tx: Tx, ctx: RequestContext, warehouseId: string) {
  const wh = await tx.warehouse.findFirst({
    where: { id: warehouseId, companyId: ctx.companyId, ...branchScope(ctx) },
    select: { id: true, code: true, name: true, branchId: true, isActive: true },
  });
  if (!wh) throw notFound('Warehouse');
  if (!wh.isActive) throw new BusinessRuleException('WAREHOUSE_INACTIVE', `Warehouse "${wh.code}" is inactive`, 422);
  return wh;
}

export interface LoadedVariant {
  id: string;
  sku: string;
  name: string;
  costPrice: Prisma.Decimal | null;
  sellingPrice: Prisma.Decimal | null;
  product: {
    id: string;
    code: string;
    name: string;
    isStockTracked: boolean;
    costPrice: Prisma.Decimal;
    sellingPrice: Prisma.Decimal;
    unit: { code: string; decimals: number };
  };
}

/** Loads and validates that all referenced product variants exist and are active in this company. */
export async function loadActiveVariants(
  tx: Tx,
  companyId: string,
  variantIds: readonly string[],
): Promise<Map<string, LoadedVariant>> {
  const unique = [...new Set(variantIds)];
  if (unique.length === 0) return new Map();
  const rows = await tx.productVariant.findMany({
    where: {
      companyId,
      id: { in: unique },
      deletedAt: null,
      isActive: true,
      product: { deletedAt: null, isActive: true },
    },
    select: {
      id: true,
      sku: true,
      name: true,
      costPrice: true,
      sellingPrice: true,
      product: {
        select: {
          id: true,
          code: true,
          name: true,
          isStockTracked: true,
          costPrice: true,
          sellingPrice: true,
          unit: { select: { code: true, decimals: true } },
        },
      },
    },
  });
  const map = new Map<string, LoadedVariant>(rows.map((v) => [v.id, v]));
  for (const id of unique) {
    if (!map.has(id)) {
      throw new BusinessRuleException('VARIANT_NOT_FOUND', `Product variant ${id} not found or inactive`, 422);
    }
  }
  return map;
}

export function effectiveVariantCost(v: LoadedVariant): Prisma.Decimal {
  return v.costPrice ?? v.product.costPrice;
}

export function effectiveVariantPrice(v: LoadedVariant): Prisma.Decimal {
  return v.sellingPrice ?? v.product.sellingPrice;
}
