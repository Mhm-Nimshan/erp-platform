import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { BranchTransferRef, publishBranchTransferDispatched, publishBranchTransferReceived } from './branch-transfer.events';
import { CreateTransferDto, ListTransfersDto, TransferActionDto, TransferLineDto, UpdateTransferDto } from './dto/transfer.dto';
import {
  D,
  fmtCost,
  fmtQty,
  isInterBranchTransfer,
  priceTransferLine,
  TransferMarginType,
  validateUnitDecimals,
  ZERO,
} from './inventory.logic';
import { invalid, isBranchInScope, loadVisibleWarehouse, Tx, warehouseBranchScope } from './inventory.shared';
import { StockLedgerService } from './stock-ledger.service';

interface MarginSettings {
  includeMargin: boolean;
  marginType: TransferMarginType;
  marginValue: Prisma.Decimal;
}

/**
 * Merges requested margin settings over the current ones and validates them. Margin is only allowed when the
 * two warehouses belong to different branches, and needs a positive value.
 */
function resolveMargin(
  dto: { includeMargin?: boolean; marginType?: TransferMarginType; marginValue?: string },
  current: MarginSettings,
  interBranch: boolean,
): MarginSettings {
  const includeMargin = dto.includeMargin ?? current.includeMargin;
  if (!includeMargin) return { includeMargin: false, marginType: 'percent', marginValue: ZERO };
  if (!interBranch) {
    throw new BusinessRuleException(
      'MARGIN_REQUIRES_INTER_BRANCH',
      'A margin can only be added when the source and destination warehouses belong to different branches',
      422,
    );
  }
  const marginType = dto.marginType ?? current.marginType;
  const marginValue = dto.marginValue !== undefined ? D(dto.marginValue) : current.marginValue;
  if (marginValue.lte(0)) throw invalid('marginValue', 'marginValue must be greater than 0 when a margin is included');
  return { includeMargin, marginType, marginValue };
}

function branchTransferRef(t: TransferRow): BranchTransferRef {
  return {
    companyId: t.companyId,
    docType: 'stock_transfer',
    transferId: t.id,
    transferNo: t.transferNo,
    fromBranchId: t.fromWarehouse.branchId,
    toBranchId: t.toWarehouse.branchId,
    fromWarehouseId: t.fromWarehouseId,
    toWarehouseId: t.toWarehouseId,
  };
}

const transferInclude = {
  fromWarehouse: { select: { id: true, code: true, name: true, branchId: true } },
  toWarehouse: { select: { id: true, code: true, name: true, branchId: true } },
  lines: {
    orderBy: { variantId: 'asc' as const },
    include: {
      variant: {
        select: {
          id: true,
          sku: true,
          name: true,
          product: { select: { id: true, code: true, name: true, unit: { select: { code: true, decimals: true } } } },
        },
      },
    },
  },
} satisfies Prisma.StockTransferInclude;

type TransferRow = Prisma.StockTransferGetPayload<{ include: typeof transferInclude }>;

function transferView(t: TransferRow) {
  return {
    id: t.id,
    transferNo: t.transferNo,
    status: t.status,
    fromWarehouse: { id: t.fromWarehouse.id, code: t.fromWarehouse.code, name: t.fromWarehouse.name, branchId: t.fromWarehouse.branchId },
    toWarehouse: { id: t.toWarehouse.id, code: t.toWarehouse.code, name: t.toWarehouse.name, branchId: t.toWarehouse.branchId },
    isInterBranch: isInterBranchTransfer(t.fromWarehouse.branchId, t.toWarehouse.branchId),
    includeMargin: t.includeMargin,
    marginType: t.marginType,
    marginValue: fmtCost(t.marginValue),
    totalCost: t.totalCost !== null ? fmtCost(t.totalCost) : null,
    totalMargin: t.totalMargin !== null ? fmtCost(t.totalMargin) : null,
    totalTransferValue: t.totalTransferValue !== null ? fmtCost(t.totalTransferValue) : null,
    note: t.note,
    dispatchedAt: t.dispatchedAt,
    dispatchedBy: t.dispatchedBy,
    receivedAt: t.receivedAt,
    receivedBy: t.receivedBy,
    cancelledAt: t.cancelledAt,
    version: t.version,
    createdBy: t.createdBy,
    createdAt: t.createdAt,
    lines: t.lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      sku: l.variant.sku,
      variantName: l.variant.name,
      product: { id: l.variant.product.id, code: l.variant.product.code, name: l.variant.product.name },
      unit: l.variant.product.unit.code,
      qty: fmtQty(l.qty),
      unitCost: l.unitCost !== null ? fmtCost(l.unitCost) : null,
      unitMargin: l.unitMargin !== null ? fmtCost(l.unitMargin) : null,
      unitTransferPrice: l.unitTransferPrice !== null ? fmtCost(l.unitTransferPrice) : null,
    })),
  };
}

@Injectable()
export class TransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly stock: StockLedgerService,
    private readonly outbox: OutboxService,
  ) {}

  private async validateLines(tx: Tx, companyId: string, lines: TransferLineDto[]): Promise<void> {
    const seen = new Set<string>();
    for (const [i, l] of lines.entries()) {
      if (seen.has(l.variantId)) throw invalid(`lines.${i}.variantId`, 'duplicate variant in transfer');
      seen.add(l.variantId);
      const qty = D(l.qty);
      if (qty.lte(0)) throw invalid(`lines.${i}.qty`, 'qty must be positive');
    }

    const variants = await tx.productVariant.findMany({
      where: { companyId, id: { in: [...seen] }, deletedAt: null, isActive: true, product: { deletedAt: null, isActive: true } },
      include: { product: { include: { unit: { select: { code: true, decimals: true } } } } },
    });
    const byId = new Map(variants.map((v) => [v.id, v]));

    for (const l of lines) {
      const v = byId.get(l.variantId);
      if (!v) throw new BusinessRuleException('VARIANT_NOT_FOUND', `Product variant ${l.variantId} not found or inactive`, 422);
      if (!v.product.isStockTracked) {
        throw new BusinessRuleException('PRODUCT_NOT_STOCK_TRACKED', `Product "${v.product.code}" is not stock-tracked`, 422);
      }
      if (!validateUnitDecimals(l.qty, v.product.unit.decimals)) {
        throw new BusinessRuleException(
          'INVALID_QUANTITY_PRECISION',
          `Quantity for "${v.sku}" allows at most ${v.product.unit.decimals} decimal place(s)`,
          422,
        );
      }
    }
  }

  private visibilityFilter(ctx: RequestContext): Prisma.StockTransferWhereInput {
    if (!ctx.branchIds) return { companyId: ctx.companyId };
    const scope = warehouseBranchScope(ctx);
    return {
      companyId: ctx.companyId,
      OR: [{ fromWarehouse: scope }, { toWarehouse: scope }],
    };
  }

  async list(ctx: RequestContext, q: ListTransfersDto) {
    const where: Prisma.StockTransferWhereInput = {
      AND: [this.visibilityFilter(ctx)],
      ...(q.fromWarehouseId ? { fromWarehouseId: q.fromWarehouseId } : {}),
      ...(q.toWarehouseId ? { toWarehouseId: q.toWarehouseId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { transferNo: { contains: q.q } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['transferNo', 'status', 'createdAt', 'dispatchedAt', 'receivedAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.stockTransfer.findMany({ where, include: transferInclude, orderBy, ...pageArgs(q) }),
        tx.stockTransfer.count({ where }),
      ]);
      return toPage(rows.map(transferView), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const t = await tx.stockTransfer.findFirst({
        where: { id, AND: [this.visibilityFilter(ctx)] },
        include: transferInclude,
      });
      if (!t) throw notFound('Stock transfer');
      return transferView(t);
    });
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateTransferDto) {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BusinessRuleException('SAME_WAREHOUSE', 'Source and destination warehouses must be different', 422);
    }
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const fromWh = await loadVisibleWarehouse(tx, ctx, dto.fromWarehouseId);
      if (!fromWh.isActive) throw new BusinessRuleException('WAREHOUSE_INACTIVE', 'Source warehouse is inactive', 422);
      const toWh = await tx.warehouse.findFirst({ where: { id: dto.toWarehouseId, companyId: ctx.companyId } });
      if (!toWh) throw new BusinessRuleException('WAREHOUSE_NOT_FOUND', 'Destination warehouse not found', 422);
      if (!toWh.isActive) throw new BusinessRuleException('WAREHOUSE_INACTIVE', 'Destination warehouse is inactive', 422);

      await this.validateLines(tx, ctx.companyId, dto.lines);
      const margin = resolveMargin(
        dto,
        { includeMargin: false, marginType: 'percent', marginValue: ZERO },
        isInterBranchTransfer(fromWh.branchId, toWh.branchId),
      );

      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'stock_transfer');
      const created = await tx.stockTransfer.create({
        data: {
          companyId: ctx.companyId,
          transferNo: formatted,
          fromWarehouseId: dto.fromWarehouseId,
          toWarehouseId: dto.toWarehouseId,
          status: 'draft',
          note: dto.note?.trim() || null,
          ...margin,
          createdBy: ctx.userId,
          lines: {
            create: dto.lines.map((l) => ({
              companyId: ctx.companyId,
              variantId: l.variantId,
              qty: D(l.qty),
            })),
          },
        },
        include: transferInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_transfer',
          entityType: 'stock_transfer',
          entityId: created.id,
          after: {
            transferNo: formatted,
            fromWarehouseId: dto.fromWarehouseId,
            toWarehouseId: dto.toWarehouseId,
            lineCount: dto.lines.length,
            includeMargin: margin.includeMargin,
            marginType: margin.marginType,
            marginValue: fmtCost(margin.marginValue),
          },
        }),
      );
      return transferView(created);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateTransferDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_transfers WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const existing = await tx.stockTransfer.findFirst({
        where: { id, companyId: ctx.companyId },
        include: transferInclude,
      });
      if (!existing || !isBranchInScope(ctx, existing.fromWarehouse.branchId)) throw notFound('Stock transfer');
      if (existing.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Only draft transfers can be edited (current: ${existing.status})`, 409);
      }
      if (existing.version !== dto.version) throw versionMismatch();

      const marginChanged = dto.includeMargin !== undefined || dto.marginType !== undefined || dto.marginValue !== undefined;
      const margin = marginChanged
        ? resolveMargin(
            dto,
            {
              includeMargin: existing.includeMargin,
              marginType: existing.marginType as TransferMarginType,
              marginValue: existing.marginValue,
            },
            isInterBranchTransfer(existing.fromWarehouse.branchId, existing.toWarehouse.branchId),
          )
        : null;

      if (dto.lines) {
        await this.validateLines(tx, ctx.companyId, dto.lines);
        await tx.stockTransferLine.deleteMany({ where: { transferId: id } });
        await tx.stockTransferLine.createMany({
          data: dto.lines.map((l) => ({
            companyId: ctx.companyId,
            transferId: id,
            variantId: l.variantId,
            qty: D(l.qty),
          })),
        });
      }

      const updated = await tx.stockTransfer.update({
        where: { id },
        data: {
          ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
          ...(margin ?? {}),
          version: { increment: 1 },
        },
        include: transferInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'update_transfer',
          entityType: 'stock_transfer',
          entityId: id,
          after: {
            transferNo: updated.transferNo,
            lineCount: updated.lines.length,
            includeMargin: updated.includeMargin,
            marginType: updated.marginType,
            marginValue: fmtCost(updated.marginValue),
          },
        }),
      );
      return transferView(updated);
    });
  }

  /** Step 1: Dispatch issues stock from source warehouse, locks in unitCost per line, marks `in_transit`. */
  async dispatch(ctx: RequestContext, meta: RequestMetadata, id: string, dto: TransferActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_transfers WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, companyId: ctx.companyId },
        include: transferInclude,
      });
      if (!transfer || !isBranchInScope(ctx, transfer.fromWarehouse.branchId)) throw notFound('Stock transfer');
      if (dto.version !== undefined && transfer.version !== dto.version) throw versionMismatch();
      if (transfer.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot dispatch a ${transfer.status} transfer`, 409);
      }

      // Deterministic lock ordering across lines by variantId
      const sortedLines = [...transfer.lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
      const dispatchedLines: { variantId: string; qty: string; unitCost: string; unitMargin: string; unitTransferPrice: string }[] = [];
      const marginType = transfer.marginType as TransferMarginType;
      let totalCost = ZERO;
      let totalTransferValue = ZERO;

      for (const line of sortedLines) {
        const res = await this.stock.issue(tx, {
          companyId: ctx.companyId,
          variantId: line.variantId,
          warehouseId: transfer.fromWarehouseId,
          qty: line.qty,
          movementType: 'transfer_out',
          refType: 'stock_transfer',
          refId: transfer.id,
          refNo: transfer.transferNo,
          lineRef: `out:${line.id}`,
          note: transfer.note ?? `Transfer to ${transfer.toWarehouse.code}`,
          createdBy: ctx.userId,
        });
        const pricing = priceTransferLine(line.qty, res.ledger.unitCost, transfer.includeMargin, marginType, transfer.marginValue);
        await tx.stockTransferLine.update({
          where: { id: line.id },
          data: { unitCost: D(res.ledger.unitCost), unitMargin: pricing.unitMargin, unitTransferPrice: pricing.unitTransferPrice },
        });
        totalCost = totalCost.plus(pricing.lineCost);
        totalTransferValue = totalTransferValue.plus(pricing.lineTransferValue);
        dispatchedLines.push({
          variantId: line.variantId,
          qty: fmtQty(line.qty),
          unitCost: res.ledger.unitCost,
          unitMargin: fmtCost(pricing.unitMargin),
          unitTransferPrice: fmtCost(pricing.unitTransferPrice),
        });
      }

      const now = new Date();
      const updated = await tx.stockTransfer.update({
        where: { id },
        data: {
          status: 'in_transit',
          dispatchedAt: now,
          dispatchedBy: ctx.userId,
          totalCost,
          totalMargin: totalTransferValue.minus(totalCost),
          totalTransferValue,
          version: { increment: 1 },
        },
        include: transferInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'dispatch_transfer',
          entityType: 'stock_transfer',
          entityId: id,
          before: { status: 'draft' },
          after: {
            status: 'in_transit',
            transferNo: transfer.transferNo,
            totalCost: fmtCost(totalCost),
            totalTransferValue: fmtCost(totalTransferValue),
            lines: dispatchedLines,
          },
        }),
      );
      await publishBranchTransferDispatched(tx, this.outbox, branchTransferRef(updated), { totalCost, totalTransferValue });
      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'inventory.transfer.dispatched',
        payload: {
          transferId: transfer.id,
          transferNo: transfer.transferNo,
          fromWarehouseId: transfer.fromWarehouseId,
          toWarehouseId: transfer.toWarehouseId,
          lines: dispatchedLines,
        },
      });
      return transferView(updated);
    });
  }

  /** Step 2: Receive posts stock into destination warehouse preserving the dispatched weighted-average cost. */
  async receive(ctx: RequestContext, meta: RequestMetadata, id: string, dto: TransferActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_transfers WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, companyId: ctx.companyId },
        include: transferInclude,
      });
      if (!transfer || !isBranchInScope(ctx, transfer.toWarehouse.branchId)) throw notFound('Stock transfer');
      if (dto.version !== undefined && transfer.version !== dto.version) throw versionMismatch();
      if (transfer.status !== 'in_transit') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot receive a ${transfer.status} transfer`, 409);
      }

      const sortedLines = [...transfer.lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
      const receivedLines: { variantId: string; qty: string; unitCost: string }[] = [];

      for (const line of sortedLines) {
        // Transfer price includes any margin; transfers dispatched before margin support only have unitCost.
        const cost = line.unitTransferPrice ?? line.unitCost ?? ZERO;
        const res = await this.stock.receive(tx, {
          companyId: ctx.companyId,
          variantId: line.variantId,
          warehouseId: transfer.toWarehouseId,
          qty: line.qty,
          unitCost: cost,
          movementType: 'transfer_in',
          refType: 'stock_transfer',
          refId: transfer.id,
          refNo: transfer.transferNo,
          lineRef: `in:${line.id}`,
          note: transfer.note ?? `Transfer from ${transfer.fromWarehouse.code}`,
          createdBy: ctx.userId,
        });
        receivedLines.push({ variantId: line.variantId, qty: fmtQty(line.qty), unitCost: res.ledger.unitCost });
      }

      const now = new Date();
      const updated = await tx.stockTransfer.update({
        where: { id },
        data: { status: 'received', receivedAt: now, receivedBy: ctx.userId, version: { increment: 1 } },
        include: transferInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'receive_transfer',
          entityType: 'stock_transfer',
          entityId: id,
          before: { status: 'in_transit' },
          after: { status: 'received', transferNo: transfer.transferNo, lines: receivedLines },
        }),
      );
      // Only transfers dispatched with finance support have a matching dispatch journal to balance against.
      if (transfer.totalTransferValue !== null) {
        await publishBranchTransferReceived(tx, this.outbox, branchTransferRef(updated), {
          totalTransferValue: transfer.totalTransferValue,
        });
      }
      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'inventory.transfer.received',
        payload: {
          transferId: transfer.id,
          transferNo: transfer.transferNo,
          fromWarehouseId: transfer.fromWarehouseId,
          toWarehouseId: transfer.toWarehouseId,
          lines: receivedLines,
        },
      });
      return transferView(updated);
    });
  }

  /** Cancels a draft transfer. Dispatched or received transfers cannot be cancelled. */
  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: TransferActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_transfers WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, companyId: ctx.companyId },
        include: transferInclude,
      });
      if (!transfer || !isBranchInScope(ctx, transfer.fromWarehouse.branchId)) throw notFound('Stock transfer');
      if (dto.version !== undefined && transfer.version !== dto.version) throw versionMismatch();
      if (transfer.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Only draft transfers can be cancelled (current: ${transfer.status})`, 409);
      }

      const now = new Date();
      const updated = await tx.stockTransfer.update({
        where: { id },
        data: { status: 'cancelled', cancelledAt: now, version: { increment: 1 } },
        include: transferInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'cancel_transfer',
          entityType: 'stock_transfer',
          entityId: id,
          before: { status: 'draft' },
          after: { status: 'cancelled', transferNo: transfer.transferNo },
        }),
      );
      return transferView(updated);
    });
  }
}
