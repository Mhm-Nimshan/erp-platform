import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RequestContext } from '../../common/auth/request-context';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { Prisma } from '../../generated/prisma/client';
import { notFound } from '../rbac/guards';

export type Tx = Prisma.TransactionClient;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const DECIMAL_4 = /^\d{1,15}(\.\d{1,4})?$/;
export const SIGNED_DECIMAL_4 = /^-?\d{1,15}(\.\d{1,4})?$/;
export const DECIMAL_6 = /^\d{1,13}(\.\d{1,6})?$/;

export const STOCK_ADJUSTMENT_ENTITY = 'stock_adjustment';

export const PRODUCT_TYPES = ['raw_material', 'semi_finished', 'finished_good'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const INBOUND_MOVEMENTS = ['opening', 'receipt', 'return_in', 'transfer_in'] as const;
export type InboundMovementType = (typeof INBOUND_MOVEMENTS)[number];

export const OUTBOUND_MOVEMENTS = ['issue', 'return_out', 'transfer_out'] as const;
export type OutboundMovementType = (typeof OUTBOUND_MOVEMENTS)[number];

export const ALL_MOVEMENTS = [...INBOUND_MOVEMENTS, ...OUTBOUND_MOVEMENTS, 'adjustment'] as const;
export type MovementType = (typeof ALL_MOVEMENTS)[number];

export const ADJUSTMENT_REASONS = ['count', 'damage', 'loss', 'found', 'expiry', 'other'] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export const ADJUSTMENT_STATUSES = ['draft', 'pending_approval', 'posted', 'rejected', 'cancelled'] as const;
export const TRANSFER_STATUSES = ['draft', 'in_transit', 'received', 'cancelled'] as const;
export const RESERVATION_STATUSES = ['active', 'released', 'fulfilled'] as const;

export const invalid = (field: string, message: string) =>
  new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: [{ field, message }] });

/** Branch rule: warehouses with branchId=null are company-wide; others are limited to the caller's branches. */
export function warehouseBranchScope(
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
  const b = await tx.branch.findFirst({ where: { id: branchId, companyId: ctx.companyId, isActive: true }, select: { id: true } });
  if (!b) throw new BusinessRuleException('BRANCH_NOT_FOUND', 'Branch not found or inactive', 422);
}

/** Loads a warehouse inside the tenant tx and enforces branch visibility (404 when out of scope or missing). */
export async function loadVisibleWarehouse(tx: Tx, ctx: RequestContext, warehouseId: string) {
  const wh = await tx.warehouse.findFirst({
    where: { id: warehouseId, companyId: ctx.companyId, ...warehouseBranchScope(ctx) },
  });
  if (!wh) throw notFound('Warehouse');
  return wh;
}
