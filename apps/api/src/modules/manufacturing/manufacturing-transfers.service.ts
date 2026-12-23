import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import {
  BranchTransferRef,
  publishBranchTransferDispatched,
  publishBranchTransferReceived,
} from '../inventory/branch-transfer.events';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import {
  CreateManufacturingTransferDto,
  ListManufacturingTransfersDto,
  VersionActionDto,
} from './dto/manufacturing.dto';
import { computeTransferValuation, D, fmtCost, fmtQty, ZERO } from './manufacturing.logic';
import {
  BranchMeta,
  invalid,
  isBranchInScope,
  loadActiveWarehouseInCompany,
  loadBranchMetaMap,
  loadVariantMetaMap,
  loadWarehouseMetaMap,
  MarginType,
  Tx,
  VariantMeta,
  WarehouseBranchMeta,
} from './manufacturing.shared';

const transferInclude = {
  workOrder: { select: { id: true, workOrderNo: true, status: true, branchId: true } },
} satisfies Prisma.ManufacturingTransferInclude;

type TransferRow = Prisma.ManufacturingTransferGetPayload<{ include: typeof transferInclude }>;

/** Value the destination receives the stock at: transfer price with margin, otherwise manufacturing cost. */
const receiveValue = (t: TransferRow) => (t.includeMargin ? t.totalTransferValue : t.totalCost);

const issuedTotal = (qty: Prisma.Decimal, unitCost: string) =>
  qty.mul(D(unitCost)).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);

@Injectable()
export class ManufacturingTransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly stock: StockLedgerService,
    private readonly outbox: OutboxService,
  ) {}

  private visibilityFilter(ctx: RequestContext): Prisma.ManufacturingTransferWhereInput {
    if (!ctx.branchIds) return { companyId: ctx.companyId };
    const allowed = [...ctx.branchIds];
    return {
      companyId: ctx.companyId,
      OR: [
        { fromBranchId: null },
        { fromBranchId: { in: allowed } },
        { toBranchId: null },
        { toBranchId: { in: allowed } },
      ],
    };
  }

  private formatTransfer(
    t: TransferRow,
    variantMeta: ReadonlyMap<string, VariantMeta>,
    warehouseMeta: ReadonlyMap<string, WarehouseBranchMeta>,
    branchMeta: ReadonlyMap<string, BranchMeta>,
  ) {
    const v = variantMeta.get(t.finishedVariantId);
    const fromWh = warehouseMeta.get(t.fromWarehouseId);
    const toWh = warehouseMeta.get(t.toWarehouseId);
    const fromBr = t.fromBranchId ? branchMeta.get(t.fromBranchId) : null;
    const toBr = t.toBranchId ? branchMeta.get(t.toBranchId) : null;

    return {
      id: t.id,
      transferNo: t.transferNo,
      workOrderId: t.workOrderId,
      workOrderNo: t.workOrder.workOrderNo,
      finishedVariantId: t.finishedVariantId,
      finishedVariant: v
        ? {
            id: v.id,
            sku: v.sku,
            name: v.name,
            productId: v.productId,
            productName: v.productName,
            unitCode: v.unitCode,
          }
        : null,
      fromWarehouseId: t.fromWarehouseId,
      fromWarehouse: fromWh ? { id: fromWh.id, code: fromWh.code, name: fromWh.name } : null,
      fromBranchId: t.fromBranchId,
      fromBranch: fromBr ? { id: fromBr.id, code: fromBr.code, name: fromBr.name } : null,
      toWarehouseId: t.toWarehouseId,
      toWarehouse: toWh ? { id: toWh.id, code: toWh.code, name: toWh.name } : null,
      toBranchId: t.toBranchId,
      toBranch: toBr ? { id: toBr.id, code: toBr.code, name: toBr.name } : null,
      qty: fmtQty(t.qty),
      unitManufacturingCost: fmtCost(t.unitManufacturingCost),
      includeMargin: t.includeMargin,
      marginType: t.marginType,
      marginValue: fmtCost(t.marginValue),
      unitMargin: fmtCost(t.unitMargin),
      unitTransferPrice: fmtCost(t.unitTransferPrice),
      totalCost: fmtCost(t.totalCost),
      totalMargin: fmtCost(t.totalMargin),
      totalTransferValue: fmtCost(t.totalTransferValue),
      status: t.status,
      dispatchedAt: t.dispatchedAt,
      receivedAt: t.receivedAt,
      notes: t.notes,
      version: t.version,
      createdBy: t.createdBy,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    };
  }

  private async enrichTransfers(tx: Tx, companyId: string, rows: readonly TransferRow[]) {
    const variantIds = rows.map((r) => r.finishedVariantId);
    const warehouseIds = rows.flatMap((r) => [r.fromWarehouseId, r.toWarehouseId]);
    const branchIds = rows.flatMap((r) => [r.fromBranchId, r.toBranchId]);

    const [variantMeta, warehouseMeta, branchMeta] = await Promise.all([
      loadVariantMetaMap(tx, companyId, variantIds),
      loadWarehouseMetaMap(tx, companyId, warehouseIds),
      loadBranchMetaMap(tx, companyId, branchIds),
    ]);

    return rows.map((r) => this.formatTransfer(r, variantMeta, warehouseMeta, branchMeta));
  }

  private async publishReceivedEvent(tx: Tx, t: TransferRow, receivedAt: Date) {
    await this.outbox.publishInTx(tx, {
      companyId: t.companyId,
      type: 'manufacturing.transfer.received',
      payload: {
        transferId: t.id,
        transferNo: t.transferNo,
        workOrderId: t.workOrderId,
        workOrderNo: t.workOrder.workOrderNo,
        finishedVariantId: t.finishedVariantId,
        fromWarehouseId: t.fromWarehouseId,
        fromBranchId: t.fromBranchId,
        toWarehouseId: t.toWarehouseId,
        toBranchId: t.toBranchId,
        qty: fmtQty(t.qty),
        unitManufacturingCost: fmtCost(t.unitManufacturingCost),
        includeMargin: t.includeMargin,
        unitMargin: fmtCost(t.unitMargin),
        unitTransferPrice: fmtCost(t.unitTransferPrice),
        totalCost: fmtCost(t.totalCost),
        totalMargin: fmtCost(t.totalMargin),
        totalTransferValue: fmtCost(t.totalTransferValue),
        receivedAt: receivedAt.toISOString(),
      },
    });
  }

  async list(ctx: RequestContext, q: ListManufacturingTransfersDto) {
    const search = (q.search ?? q.q)?.trim();
    const where: Prisma.ManufacturingTransferWhereInput = {
      AND: [this.visibilityFilter(ctx)],
      ...(q.status ? { status: q.status } : {}),
      ...(q.workOrderId ? { workOrderId: q.workOrderId } : {}),
      ...(q.fromWarehouseId ? { fromWarehouseId: q.fromWarehouseId } : {}),
      ...(q.toWarehouseId ? { toWarehouseId: q.toWarehouseId } : {}),
      ...(q.toBranchId ? { toBranchId: q.toBranchId } : {}),
      ...(search
        ? {
            OR: [
              { transferNo: { contains: search } },
              { workOrder: { workOrderNo: { contains: search } } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(
      q.sort,
      ['transferNo', 'status', 'qty', 'totalTransferValue', 'dispatchedAt', 'receivedAt', 'createdAt'],
      '-createdAt',
    );

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.manufacturingTransfer.findMany({ where, include: transferInclude, orderBy, ...pageArgs(q) }),
        tx.manufacturingTransfer.count({ where }),
      ]);
      const items = await this.enrichTransfers(tx, ctx.companyId, rows);
      return toPage(items, total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const t = await tx.manufacturingTransfer.findFirst({
        where: { id, AND: [this.visibilityFilter(ctx)] },
        include: transferInclude,
      });
      if (!t) throw notFound('Manufacturing transfer');
      const [enriched] = await this.enrichTransfers(tx, ctx.companyId, [t]);
      return enriched!;
    });
  }

  private financeRef(t: TransferRow): BranchTransferRef {
    return {
      companyId: t.companyId,
      docType: 'manufacturing_transfer',
      transferId: t.id,
      transferNo: t.transferNo,
      fromBranchId: t.fromBranchId,
      toBranchId: t.toBranchId,
      fromWarehouseId: t.fromWarehouseId,
      toWarehouseId: t.toWarehouseId,
    };
  }

  /** Source branch side: stock left at its actual issued cost and was "sold" to the destination at the receive value. */
  private async publishFinanceDispatched(tx: Tx, t: TransferRow) {
    if (t.dispatchCost === null) return;
    await publishBranchTransferDispatched(tx, this.outbox, this.financeRef(t), {
      totalCost: t.dispatchCost,
      totalTransferValue: receiveValue(t),
    });
  }

  /** Destination branch side. Skipped for transfers dispatched before finance support (no dispatch journal to balance). */
  private async publishFinanceReceived(tx: Tx, t: TransferRow) {
    if (t.dispatchCost === null) return;
    await publishBranchTransferReceived(tx, this.outbox, this.financeRef(t), { totalTransferValue: receiveValue(t) });
  }

  async createFromWorkOrder(
    ctx: RequestContext,
    meta: RequestMetadata,
    workOrderId: string,
    dto: CreateManufacturingTransferDto,
  ) {
    const qty = D(dto.qty);
    if (qty.lte(0)) throw invalid('qty', 'qty must be positive');
    if (dto.marginValue !== undefined && D(dto.marginValue).lt(0)) {
      throw invalid('marginValue', 'marginValue cannot be negative');
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      // Lock work order row to serialize concurrent transfer creations against producedQty
      await tx.$queryRaw`SELECT id FROM work_orders WHERE id = ${workOrderId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const wo = await tx.workOrder.findFirst({
        where: { id: workOrderId, companyId: ctx.companyId },
      });
      if (!wo || !isBranchInScope(ctx, wo.branchId)) throw notFound('Work order');
      if (wo.status !== 'completed') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Finished goods can only be transferred from completed work orders (current: ${wo.status})`,
          409,
        );
      }
      if (dto.toWarehouseId === wo.destinationWarehouseId) {
        throw new BusinessRuleException(
          'SAME_WAREHOUSE',
          'Destination warehouse must be different from the work order production warehouse',
          422,
        );
      }

      const fromWh = await loadActiveWarehouseInCompany(tx, ctx.companyId, wo.destinationWarehouseId, 'Source warehouse');
      const toWh = await loadActiveWarehouseInCompany(tx, ctx.companyId, dto.toWarehouseId, 'Destination warehouse');

      const existingTransfers = await tx.manufacturingTransfer.findMany({
        where: { companyId: ctx.companyId, workOrderId: wo.id, status: { not: 'cancelled' } },
        select: { qty: true },
      });
      const alreadyTransferred = existingTransfers.reduce((acc, r) => acc.plus(r.qty), ZERO);
      if (alreadyTransferred.plus(qty).gt(wo.producedQty)) {
        const remaining = wo.producedQty.minus(alreadyTransferred);
        throw new BusinessRuleException(
          'EXCEEDS_PRODUCED_QTY',
          `Transfer quantity ${fmtQty(qty)} exceeds remaining produced quantity (${fmtQty(remaining)} of ${fmtQty(wo.producedQty)})`,
          409,
        );
      }

      const includeMargin = dto.includeMargin ?? false;
      const marginType: MarginType = dto.marginType ?? (includeMargin ? (wo.marginType as MarginType) : 'percent');
      const marginValue =
        dto.marginValue !== undefined ? D(dto.marginValue) : includeMargin ? wo.marginValue : ZERO;

      const valuation = computeTransferValuation(
        qty,
        wo.unitManufacturingCost,
        includeMargin,
        marginType,
        marginValue,
      );

      const { formatted: transferNo } = await this.sequences.next(tx, ctx.companyId, 'manufacturing_transfer');
      const noteText = dto.notes?.trim() || null;

      let record = await tx.manufacturingTransfer.create({
        data: {
          companyId: ctx.companyId,
          transferNo,
          workOrderId: wo.id,
          finishedVariantId: wo.finishedVariantId,
          fromWarehouseId: fromWh.id,
          fromBranchId: fromWh.branchId,
          toWarehouseId: toWh.id,
          toBranchId: toWh.branchId,
          qty,
          unitManufacturingCost: wo.unitManufacturingCost,
          includeMargin,
          marginType,
          marginValue,
          unitMargin: valuation.unitMargin,
          unitTransferPrice: valuation.unitTransferPrice,
          totalCost: valuation.totalCost,
          totalMargin: valuation.totalMargin,
          totalTransferValue: valuation.totalTransferValue,
          status: 'draft',
          notes: noteText,
          createdBy: ctx.userId,
        },
        include: transferInclude,
      });

      const now = new Date();
      if (dto.instantTransfer === true) {
        const issued = await this.stock.issue(tx, {
          companyId: ctx.companyId,
          variantId: wo.finishedVariantId,
          warehouseId: fromWh.id,
          qty,
          movementType: 'transfer_out',
          refType: 'manufacturing_transfer',
          refId: record.id,
          refNo: transferNo,
          lineRef: `out:${record.id}`,
          note: noteText ?? `Transfer ${transferNo} to ${toWh.code}`,
          createdBy: ctx.userId,
        });

        await this.stock.receive(tx, {
          companyId: ctx.companyId,
          variantId: wo.finishedVariantId,
          warehouseId: toWh.id,
          qty,
          unitCost: includeMargin ? valuation.unitTransferPrice : wo.unitManufacturingCost,
          movementType: 'transfer_in',
          refType: 'manufacturing_transfer',
          refId: record.id,
          refNo: transferNo,
          lineRef: `in:${record.id}`,
          note: noteText ?? `Transfer ${transferNo} from ${fromWh.code}`,
          createdBy: ctx.userId,
        });

        record = await tx.manufacturingTransfer.update({
          where: { id: record.id },
          data: { status: 'received', dispatchedAt: now, receivedAt: now, dispatchCost: issuedTotal(qty, issued.ledger.unitCost) },
          include: transferInclude,
        });

        await this.publishReceivedEvent(tx, record, now);
        await this.publishFinanceDispatched(tx, record);
        await this.publishFinanceReceived(tx, record);
      } else if (dto.autoDispatch === true) {
        const issued = await this.stock.issue(tx, {
          companyId: ctx.companyId,
          variantId: wo.finishedVariantId,
          warehouseId: fromWh.id,
          qty,
          movementType: 'transfer_out',
          refType: 'manufacturing_transfer',
          refId: record.id,
          refNo: transferNo,
          lineRef: `out:${record.id}`,
          note: noteText ?? `Transfer ${transferNo} to ${toWh.code}`,
          createdBy: ctx.userId,
        });

        record = await tx.manufacturingTransfer.update({
          where: { id: record.id },
          data: { status: 'in_transit', dispatchedAt: now, dispatchCost: issuedTotal(qty, issued.ledger.unitCost) },
          include: transferInclude,
        });
        await this.publishFinanceDispatched(tx, record);
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'create_manufacturing_transfer',
          entityType: 'manufacturing_transfer',
          entityId: record.id,
          after: {
            transferNo: record.transferNo,
            workOrderNo: wo.workOrderNo,
            fromWarehouseId: record.fromWarehouseId,
            toWarehouseId: record.toWarehouseId,
            toBranchId: record.toBranchId,
            qty: fmtQty(record.qty),
            includeMargin: record.includeMargin,
            unitTransferPrice: fmtCost(record.unitTransferPrice),
            totalTransferValue: fmtCost(record.totalTransferValue),
            status: record.status,
          },
        }),
      );

      const [enriched] = await this.enrichTransfers(tx, ctx.companyId, [record]);
      return enriched!;
    });
  }

  async dispatch(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM manufacturing_transfers WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const transfer = await tx.manufacturingTransfer.findFirst({
        where: { id, companyId: ctx.companyId },
        include: transferInclude,
      });
      if (!transfer || !isBranchInScope(ctx, transfer.fromBranchId)) throw notFound('Manufacturing transfer');
      if (transfer.version !== dto.version) throw versionMismatch();
      if (transfer.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot dispatch a ${transfer.status} transfer`, 409);
      }

      const issued = await this.stock.issue(tx, {
        companyId: ctx.companyId,
        variantId: transfer.finishedVariantId,
        warehouseId: transfer.fromWarehouseId,
        qty: transfer.qty,
        movementType: 'transfer_out',
        refType: 'manufacturing_transfer',
        refId: transfer.id,
        refNo: transfer.transferNo,
        lineRef: `out:${transfer.id}`,
        note: transfer.notes ?? `Dispatch ${transfer.transferNo}`,
        createdBy: ctx.userId,
      });

      const now = new Date();
      const updated = await tx.manufacturingTransfer.update({
        where: { id },
        data: {
          status: 'in_transit',
          dispatchedAt: now,
          dispatchCost: issuedTotal(transfer.qty, issued.ledger.unitCost),
          version: { increment: 1 },
        },
        include: transferInclude,
      });
      await this.publishFinanceDispatched(tx, updated);

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'dispatch_manufacturing_transfer',
          entityType: 'manufacturing_transfer',
          entityId: id,
          before: { status: 'draft' },
          after: { status: 'in_transit', transferNo: transfer.transferNo, qty: fmtQty(transfer.qty) },
        }),
      );

      const [enriched] = await this.enrichTransfers(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async receive(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM manufacturing_transfers WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const transfer = await tx.manufacturingTransfer.findFirst({
        where: { id, companyId: ctx.companyId },
        include: transferInclude,
      });
      if (!transfer || !isBranchInScope(ctx, transfer.toBranchId)) throw notFound('Manufacturing transfer');
      if (transfer.version !== dto.version) throw versionMismatch();
      if (transfer.status !== 'in_transit') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot receive a ${transfer.status} transfer`, 409);
      }

      const receiveUnitCost = transfer.includeMargin ? transfer.unitTransferPrice : transfer.unitManufacturingCost;
      await this.stock.receive(tx, {
        companyId: ctx.companyId,
        variantId: transfer.finishedVariantId,
        warehouseId: transfer.toWarehouseId,
        qty: transfer.qty,
        unitCost: receiveUnitCost,
        movementType: 'transfer_in',
        refType: 'manufacturing_transfer',
        refId: transfer.id,
        refNo: transfer.transferNo,
        lineRef: `in:${transfer.id}`,
        note: transfer.notes ?? `Receive ${transfer.transferNo}`,
        createdBy: ctx.userId,
      });

      const now = new Date();
      const updated = await tx.manufacturingTransfer.update({
        where: { id },
        data: { status: 'received', receivedAt: now, version: { increment: 1 } },
        include: transferInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'receive_manufacturing_transfer',
          entityType: 'manufacturing_transfer',
          entityId: id,
          before: { status: 'in_transit' },
          after: {
            status: 'received',
            transferNo: transfer.transferNo,
            qty: fmtQty(transfer.qty),
            unitCost: fmtCost(receiveUnitCost),
            totalTransferValue: fmtCost(transfer.totalTransferValue),
          },
        }),
      );

      await this.publishReceivedEvent(tx, updated, now);
      await this.publishFinanceReceived(tx, updated);

      const [enriched] = await this.enrichTransfers(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM manufacturing_transfers WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const transfer = await tx.manufacturingTransfer.findFirst({
        where: { id, companyId: ctx.companyId },
        include: transferInclude,
      });
      if (!transfer || !isBranchInScope(ctx, transfer.fromBranchId)) throw notFound('Manufacturing transfer');
      if (transfer.version !== dto.version) throw versionMismatch();
      if (transfer.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft transfers can be cancelled (current: ${transfer.status})`,
          409,
        );
      }

      const updated = await tx.manufacturingTransfer.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: transferInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'cancel_manufacturing_transfer',
          entityType: 'manufacturing_transfer',
          entityId: id,
          before: { status: 'draft' },
          after: { status: 'cancelled', transferNo: transfer.transferNo },
        }),
      );

      const [enriched] = await this.enrichTransfers(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }
}
