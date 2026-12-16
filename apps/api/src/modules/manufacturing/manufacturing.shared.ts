import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RequestContext } from '../../common/auth/request-context';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { Prisma } from '../../generated/prisma/client';
import { notFound } from '../rbac/guards';

export type Tx = Prisma.TransactionClient;

export const DECIMAL_4 = /^\d{1,15}(\.\d{1,4})?$/;
export const DECIMAL_6 = /^\d{1,3}(\.\d{1,6})?$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const MARGIN_TYPES = ['percent', 'fixed'] as const;
export type MarginType = (typeof MARGIN_TYPES)[number];

export const COST_TYPES = ['labour', 'overhead', 'packaging', 'utility', 'machine', 'other'] as const;
export type CostType = (typeof COST_TYPES)[number];

export const COST_BASES = ['per_unit', 'per_batch'] as const;
export type CostBasis = (typeof COST_BASES)[number];

export const WORK_ORDER_STATUSES = ['draft', 'released', 'in_progress', 'completed', 'cancelled'] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const TRANSFER_STATUSES = ['draft', 'in_transit', 'received', 'cancelled'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

export const invalid = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

/** Strictly parses YYYY-MM-DD into a UTC midnight Date, rejecting impossible calendar dates like 2026-02-30. */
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

/** Loads an active warehouse inside the tenant tx (without branch filter — used for cross-branch transfer destinations). */
export async function loadActiveWarehouseInCompany(tx: Tx, companyId: string, warehouseId: string, label = 'Warehouse') {
  const wh = await tx.warehouse.findFirst({
    where: { id: warehouseId, companyId },
    select: { id: true, code: true, name: true, branchId: true, isActive: true },
  });
  if (!wh) throw new BusinessRuleException('WAREHOUSE_NOT_FOUND', `${label} not found`, 422);
  if (!wh.isActive) throw new BusinessRuleException('WAREHOUSE_INACTIVE', `${label} "${wh.code}" is inactive`, 422);
  return wh;
}

/** Loads an active warehouse inside the tenant tx and enforces caller's branch visibility. */
export async function loadVisibleActiveWarehouse(tx: Tx, ctx: RequestContext, warehouseId: string, label = 'Warehouse') {
  const wh = await tx.warehouse.findFirst({
    where: { id: warehouseId, companyId: ctx.companyId },
    select: { id: true, code: true, name: true, branchId: true, isActive: true },
  });
  if (!wh || !isBranchInScope(ctx, wh.branchId)) throw notFound(label);
  if (!wh.isActive) throw new BusinessRuleException('WAREHOUSE_INACTIVE', `${label} "${wh.code}" is inactive`, 422);
  return wh;
}

export interface VariantMeta {
  id: string;
  sku: string;
  name: string;
  productId: string;
  productName: string;
  productType: string;
  categoryId: string | null;
  categoryName: string | null;
  unitCode: string;
  costPrice: Prisma.Decimal;
  sellingPrice: Prisma.Decimal;
}

/** Loads metadata for a set of product variants (including soft-deleted for historical read views). */
export async function loadVariantMetaMap(
  tx: Tx,
  companyId: string,
  variantIds: readonly string[],
): Promise<Map<string, VariantMeta>> {
  const unique = [...new Set(variantIds)];
  if (unique.length === 0) return new Map();
  const rows = await tx.productVariant.findMany({
    where: { companyId, id: { in: unique } },
    select: {
      id: true,
      sku: true,
      name: true,
      costPrice: true,
      sellingPrice: true,
      product: {
        select: {
          id: true,
          name: true,
          productType: true,
          costPrice: true,
          sellingPrice: true,
          category: { select: { id: true, name: true } },
          unit: { select: { code: true } },
        },
      },
    },
  });
  return new Map(
    rows.map((v) => [
      v.id,
      {
        id: v.id,
        sku: v.sku,
        name: v.name,
        productId: v.product.id,
        productName: v.product.name,
        productType: v.product.productType,
        categoryId: v.product.category?.id ?? null,
        categoryName: v.product.category?.name ?? null,
        unitCode: v.product.unit.code,
        costPrice: v.costPrice ?? v.product.costPrice,
        sellingPrice: v.sellingPrice ?? v.product.sellingPrice,
      },
    ]),
  );
}

/** Validates that every supplied variantId exists and is active (non-deleted) in the company. */
export async function assertActiveVariants(tx: Tx, companyId: string, variantIds: readonly string[]) {
  const unique = [...new Set(variantIds)];
  if (unique.length === 0) {
    return new Map<string, { id: string; sku: string; name: string; isStockTracked: boolean; productType: string }>();
  }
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
      product: { select: { isStockTracked: true, productType: true } },
    },
  });
  const byId = new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        sku: r.sku,
        name: r.name,
        isStockTracked: r.product.isStockTracked,
        productType: r.product.productType,
      },
    ]),
  );
  for (const id of unique) {
    if (!byId.has(id)) {
      throw new BusinessRuleException('VARIANT_NOT_FOUND', `Product variant ${id} not found or inactive`, 422);
    }
  }
  return byId;
}

export interface WarehouseBranchMeta {
  id: string;
  code: string;
  name: string;
  branchId: string | null;
  branchCode: string | null;
  branchName: string | null;
}

/** Loads warehouse + branch names for a set of warehouse ids. */
export async function loadWarehouseMetaMap(
  tx: Tx,
  companyId: string,
  warehouseIds: readonly string[],
): Promise<Map<string, WarehouseBranchMeta>> {
  const unique = [...new Set(warehouseIds)];
  if (unique.length === 0) return new Map();
  const rows = await tx.warehouse.findMany({
    where: { companyId, id: { in: unique } },
    select: {
      id: true,
      code: true,
      name: true,
      branchId: true,
      branch: { select: { id: true, code: true, name: true } },
    },
  });
  return new Map(
    rows.map((w) => [
      w.id,
      {
        id: w.id,
        code: w.code,
        name: w.name,
        branchId: w.branchId,
        branchCode: w.branch?.code ?? null,
        branchName: w.branch?.name ?? null,
      },
    ]),
  );
}

export interface BranchMeta {
  id: string;
  code: string;
  name: string;
}

export async function loadBranchMetaMap(
  tx: Tx,
  companyId: string,
  branchIds: readonly (string | null | undefined)[],
): Promise<Map<string, BranchMeta>> {
  const unique = [...new Set(branchIds.filter((b): b is string => !!b))];
  if (unique.length === 0) return new Map();
  const rows = await tx.branch.findMany({
    where: { companyId, id: { in: unique } },
    select: { id: true, code: true, name: true },
  });
  return new Map(rows.map((b) => [b.id, b]));
}
