import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RequestContext } from '../../common/auth/request-context';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { Prisma } from '../../generated/prisma/client';
import { notFound } from '../rbac/guards';

export type Tx = Prisma.TransactionClient;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DECIMAL_4 = /^\d{1,15}(\.\d{1,4})?$/;
export const SIGNED_DECIMAL_4 = /^-?\d{1,15}(\.\d{1,4})?$/;
export const DECIMAL_6 = /^\d{1,3}(\.\d{1,6})?$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const CURRENCY_RE = /^[A-Z]{3}$/;

export const REQUISITION_ENTITY = 'purchase_requisition';
export const PURCHASE_ORDER_ENTITY = 'purchase_order';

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

export function addDaysUtc(date: Date, days: number): Date {
  const out = new Date(date.getTime());
  out.setUTCDate(out.getUTCDate() + days);
  return out;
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

/** Branch scope filter: records with branchId=null are company-wide; others are limited to caller's branches. */
export function branchScope(
  ctx: RequestContext,
): { OR: [{ branchId: null }, { branchId: { in: string[] } }] } | Record<string, never> {
  return ctx.branchIds ? { OR: [{ branchId: null }, { branchId: { in: [...ctx.branchIds] } }] } : {};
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

/** Loads an active warehouse inside the tenant tx and checks branch scope. */
export async function loadActiveWarehouse(tx: Tx, ctx: RequestContext, warehouseId: string) {
  const wh = await tx.warehouse.findFirst({
    where: { id: warehouseId, companyId: ctx.companyId },
    select: { id: true, code: true, name: true, branchId: true, isActive: true },
  });
  if (!wh || !isBranchInScope(ctx, wh.branchId)) throw notFound('Warehouse');
  if (!wh.isActive) throw new BusinessRuleException('WAREHOUSE_INACTIVE', `Warehouse "${wh.code}" is inactive`, 422);
  return wh;
}

/** Loads an active, non-deleted supplier inside the tenant tx. */
export async function loadActiveSupplier(tx: Tx, companyId: string, supplierId: string) {
  const supplier = await tx.supplier.findFirst({
    where: { id: supplierId, companyId, deletedAt: null },
  });
  if (!supplier) throw new BusinessRuleException('SUPPLIER_NOT_FOUND', 'Supplier not found', 422);
  if (supplier.status !== 'active') {
    throw new BusinessRuleException('SUPPLIER_INACTIVE', `Supplier "${supplier.supplierNo}" is inactive`, 422);
  }
  return supplier;
}

/** Confirms that every supplied variantId exists and is active in the company. */
export async function validateActiveVariants(tx: Tx, companyId: string, variantIds: readonly string[]) {
  const unique = [...new Set(variantIds)];
  if (unique.length === 0) return new Map<string, { id: string; sku: string; name: string }>();
  const rows = await tx.productVariant.findMany({
    where: {
      companyId,
      id: { in: unique },
      deletedAt: null,
      isActive: true,
      product: { deletedAt: null, isActive: true },
    },
    select: { id: true, sku: true, name: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const id of unique) {
    if (!byId.has(id)) {
      throw new BusinessRuleException('VARIANT_NOT_FOUND', `Product variant ${id} not found or inactive`, 422);
    }
  }
  return byId;
}
