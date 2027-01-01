import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import {
  AddWorkOrderCostDto,
  CompleteWorkOrderDto,
  CostingReportDto,
  CreateWorkOrderDto,
  ListWorkOrdersDto,
  UpdateWorkOrderMarginDto,
  UpdateWorkOrderMaterialsDto,
  VersionActionDto,
} from './dto/manufacturing.dto';
import {
  computeCostItemTotal,
  computeMargin,
  D,
  fmtCost,
  fmtPercent,
  fmtQty,
  HUNDRED,
  scaleComponentQty,
  ZERO,
} from './manufacturing.logic';
import {
  addDaysUtc,
  assertActiveVariants,
  assertBranch,
  BranchMeta,
  branchScope,
  CostBasis,
  invalid,
  isBranchInScope,
  isoDate,
  loadBranchMetaMap,
  loadVariantMetaMap,
  loadVisibleActiveWarehouse,
  loadWarehouseMetaMap,
  MarginType,
  parseDate,
  Tx,
  VariantMeta,
  WarehouseBranchMeta,
} from './manufacturing.shared';

const workOrderDetailInclude = {
  bom: {
    select: { id: true, code: true, name: true, outputQty: true, department: { select: { id: true, code: true, name: true } } },
  },
  materials: { orderBy: { id: 'asc' as const } },
  costs: { orderBy: { createdAt: 'asc' as const } },
  transfers: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.WorkOrderInclude;

type WorkOrderDetailRow = Prisma.WorkOrderGetPayload<{ include: typeof workOrderDetailInclude }>;

@Injectable()
export class WorkOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly stock: StockLedgerService,
    private readonly outbox: OutboxService,
  ) {}

  private formatWorkOrder(
    wo: WorkOrderDetailRow,
    variantMeta: ReadonlyMap<string, VariantMeta>,
    warehouseMeta: ReadonlyMap<string, WarehouseBranchMeta>,
    branchMeta: ReadonlyMap<string, BranchMeta>,
  ) {
    const finished = variantMeta.get(wo.finishedVariantId);
    const srcWh = warehouseMeta.get(wo.sourceWarehouseId);
    const dstWh = warehouseMeta.get(wo.destinationWarehouseId);
    const br = wo.branchId ? branchMeta.get(wo.branchId) : null;
    const margin = computeMargin(wo.unitManufacturingCost, wo.marginType as MarginType, wo.marginValue);

    return {
      id: wo.id,
      workOrderNo: wo.workOrderNo,
      branchId: wo.branchId,
      branch: br ? { id: br.id, code: br.code, name: br.name } : null,
      bomId: wo.bomId,
      bom: {
        id: wo.bom.id,
        code: wo.bom.code,
        name: wo.bom.name,
        outputQty: fmtQty(wo.bom.outputQty),
        department: wo.bom.department,
      },
      finishedVariantId: wo.finishedVariantId,
      finishedVariant: finished
        ? {
            id: finished.id,
            sku: finished.sku,
            name: finished.name,
            productId: finished.productId,
            productName: finished.productName,
            unitCode: finished.unitCode,
          }
        : null,
      sourceWarehouseId: wo.sourceWarehouseId,
      sourceWarehouse: srcWh
        ? {
            id: srcWh.id,
            code: srcWh.code,
            name: srcWh.name,
            branchId: srcWh.branchId,
            branchCode: srcWh.branchCode,
            branchName: srcWh.branchName,
          }
        : null,
      destinationWarehouseId: wo.destinationWarehouseId,
      destinationWarehouse: dstWh
        ? {
            id: dstWh.id,
            code: dstWh.code,
            name: dstWh.name,
            branchId: dstWh.branchId,
            branchCode: dstWh.branchCode,
            branchName: dstWh.branchName,
          }
        : null,
      plannedQty: fmtQty(wo.plannedQty),
      producedQty: fmtQty(wo.producedQty),
      scrapQty: fmtQty(wo.scrapQty),
      status: wo.status,
      materialsIssued: wo.materialsIssued,
      marginType: wo.marginType,
      marginValue: fmtCost(wo.marginValue),
      materialCost: fmtCost(wo.materialCost),
      additionalCost: fmtCost(wo.additionalCost),
      totalManufacturingCost: fmtCost(wo.totalManufacturingCost),
      unitManufacturingCost: fmtCost(wo.unitManufacturingCost),
      unitMargin: fmtCost(wo.unitMargin),
      unitSellingPrice: fmtCost(wo.unitSellingPrice),
      effectiveMarginPercent: fmtPercent(margin.effectiveMarginPercent),
      markupPercent: fmtPercent(margin.markupPercent),
      plannedStartDate: isoDate(wo.plannedStartDate),
      plannedEndDate: isoDate(wo.plannedEndDate),
      startedAt: wo.startedAt,
      completedAt: wo.completedAt,
      batchNo: wo.batchNo,
      expiryDate: isoDate(wo.expiryDate),
      notes: wo.notes,
      version: wo.version,
      createdBy: wo.createdBy,
      createdAt: wo.createdAt,
      updatedAt: wo.updatedAt,
      materials: wo.materials.map((m) => {
        const comp = variantMeta.get(m.componentVariantId);
        return {
          id: m.id,
          componentVariantId: m.componentVariantId,
          sku: comp?.sku ?? null,
          name: comp?.name ?? null,
          productName: comp?.productName ?? null,
          categoryName: comp?.categoryName ?? null,
          unitCode: comp?.unitCode ?? null,
          plannedQty: fmtQty(m.plannedQty),
          issuedQty: fmtQty(m.issuedQty),
          actualUnitCost: fmtCost(m.actualUnitCost),
          totalCost: fmtCost(m.totalCost),
        };
      }),
      costs: wo.costs.map((c) => ({
        id: c.id,
        costType: c.costType,
        description: c.description,
        amount: fmtCost(c.amount),
        basis: c.basis,
        computedTotal: fmtCost(c.computedTotal),
        createdBy: c.createdBy,
        createdAt: c.createdAt,
      })),
      transfers: wo.transfers.map((t) => {
        const toWh = warehouseMeta.get(t.toWarehouseId);
        const fromWh = warehouseMeta.get(t.fromWarehouseId);
        return {
          id: t.id,
          transferNo: t.transferNo,
          fromWarehouseId: t.fromWarehouseId,
          fromWarehouseName: fromWh?.name ?? null,
          fromBranchId: t.fromBranchId,
          fromBranchName: t.fromBranchId ? (branchMeta.get(t.fromBranchId)?.name ?? null) : null,
          toWarehouseId: t.toWarehouseId,
          toWarehouseName: toWh?.name ?? null,
          toBranchId: t.toBranchId,
          toBranchName: t.toBranchId ? (branchMeta.get(t.toBranchId)?.name ?? null) : null,
          qty: fmtQty(t.qty),
          unitManufacturingCost: fmtCost(t.unitManufacturingCost),
          includeMargin: t.includeMargin,
          unitMargin: fmtCost(t.unitMargin),
          unitTransferPrice: fmtCost(t.unitTransferPrice),
          totalCost: fmtCost(t.totalCost),
          totalMargin: fmtCost(t.totalMargin),
          totalTransferValue: fmtCost(t.totalTransferValue),
          status: t.status,
          dispatchedAt: t.dispatchedAt,
          receivedAt: t.receivedAt,
          version: t.version,
          createdAt: t.createdAt,
        };
      }),
    };
  }

  private async enrichWorkOrders(tx: Tx, companyId: string, rows: readonly WorkOrderDetailRow[]) {
    const variantIds: string[] = [];
    const warehouseIds: string[] = [];
    const branchIds: (string | null)[] = [];

    for (const wo of rows) {
      variantIds.push(wo.finishedVariantId);
      warehouseIds.push(wo.sourceWarehouseId, wo.destinationWarehouseId);
      branchIds.push(wo.branchId);
      for (const m of wo.materials) variantIds.push(m.componentVariantId);
      for (const t of wo.transfers) {
        warehouseIds.push(t.fromWarehouseId, t.toWarehouseId);
        branchIds.push(t.fromBranchId, t.toBranchId);
      }
    }

    const [variantMeta, warehouseMeta, branchMeta] = await Promise.all([
      loadVariantMetaMap(tx, companyId, variantIds),
      loadWarehouseMetaMap(tx, companyId, warehouseIds),
      loadBranchMetaMap(tx, companyId, branchIds),
    ]);

    return rows.map((r) => this.formatWorkOrder(r, variantMeta, warehouseMeta, branchMeta));
  }

  private async lockAndLoadWorkOrder(tx: Tx, ctx: RequestContext, id: string): Promise<WorkOrderDetailRow> {
    await tx.$queryRaw`SELECT id FROM work_orders WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
    const wo = await tx.workOrder.findFirst({
      where: { id, companyId: ctx.companyId },
      include: workOrderDetailInclude,
    });
    if (!wo || !isBranchInScope(ctx, wo.branchId)) throw notFound('Work order');
    return wo;
  }

  private async issueMaterialsInTx(tx: Tx, ctx: RequestContext, wo: WorkOrderDetailRow): Promise<Prisma.Decimal> {
    // Deterministic ordering by componentVariantId to avoid stock_balances deadlocks
    const sortedMaterials = [...wo.materials].sort((a, b) => a.componentVariantId.localeCompare(b.componentVariantId));
    let materialCost = ZERO;

    for (const m of sortedMaterials) {
      const res = await this.stock.issue(tx, {
        companyId: ctx.companyId,
        variantId: m.componentVariantId,
        warehouseId: wo.sourceWarehouseId,
        qty: m.plannedQty,
        movementType: 'issue',
        refType: 'work_order',
        refId: wo.id,
        refNo: wo.workOrderNo,
        lineRef: m.id,
        createdBy: ctx.userId,
      });

      const actualUnitCost = D(res.ledger.unitCost);
      const totalCost = m.plannedQty.mul(actualUnitCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
      materialCost = materialCost.plus(totalCost);

      await tx.workOrderMaterial.update({
        where: { id: m.id },
        data: {
          issuedQty: m.plannedQty,
          actualUnitCost,
          totalCost,
        },
      });
    }

    return materialCost.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  }

  private async recomputeCostsAndMarginInTx(
    tx: Tx,
    companyId: string,
    woId: string,
    qtyBasis: Prisma.Decimal,
    materialCost: Prisma.Decimal,
    marginType: MarginType,
    marginValue: Prisma.Decimal,
  ) {
    const costs = await tx.workOrderCost.findMany({ where: { workOrderId: woId, companyId } });
    let additionalCost = ZERO;

    for (const c of costs) {
      const computedTotal = computeCostItemTotal(c.amount, c.basis as CostBasis, qtyBasis);
      if (!computedTotal.eq(c.computedTotal)) {
        await tx.workOrderCost.update({ where: { id: c.id }, data: { computedTotal } });
      }
      additionalCost = additionalCost.plus(computedTotal);
    }

    additionalCost = additionalCost.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    const totalManufacturingCost = materialCost.plus(additionalCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    const unitManufacturingCost = qtyBasis.gt(0)
      ? totalManufacturingCost.div(qtyBasis).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
      : ZERO;
    const margin = computeMargin(unitManufacturingCost, marginType, marginValue);

    return {
      materialCost,
      additionalCost,
      totalManufacturingCost,
      unitManufacturingCost,
      unitMargin: margin.unitMargin,
      unitSellingPrice: margin.unitSellingPrice,
    };
  }

  async list(ctx: RequestContext, q: ListWorkOrdersDto) {
    const search = (q.search ?? q.q)?.trim();
    const where: Prisma.WorkOrderWhereInput = {
      companyId: ctx.companyId,
      AND: [branchScope(ctx)],
      ...(q.status ? { status: q.status } : {}),
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.bomId ? { bomId: q.bomId } : {}),
      ...(q.departmentId ? { bom: { departmentId: q.departmentId } } : {}),
      ...(search
        ? {
            OR: [
              { workOrderNo: { contains: search } },
              { batchNo: { contains: search } },
              { bom: { name: { contains: search } } },
              { bom: { code: { contains: search } } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(
      q.sort,
      ['workOrderNo', 'status', 'plannedQty', 'producedQty', 'plannedStartDate', 'completedAt', 'createdAt'],
      '-createdAt',
    );

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.workOrder.findMany({ where, include: workOrderDetailInclude, orderBy, ...pageArgs(q) }),
        tx.workOrder.count({ where }),
      ]);
      const items = await this.enrichWorkOrders(tx, ctx.companyId, rows);
      return toPage(items, total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await tx.workOrder.findFirst({
        where: { id, companyId: ctx.companyId, AND: [branchScope(ctx)] },
        include: workOrderDetailInclude,
      });
      if (!wo) throw notFound('Work order');
      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [wo]);
      return enriched!;
    });
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateWorkOrderDto) {
    const plannedQty = D(dto.plannedQty);
    if (plannedQty.lte(0)) throw invalid('plannedQty', 'plannedQty must be positive');
    if (dto.marginValue !== undefined && D(dto.marginValue).lt(0)) {
      throw invalid('marginValue', 'marginValue cannot be negative');
    }

    const plannedStartDate = dto.plannedStartDate ? parseDate(dto.plannedStartDate, 'plannedStartDate') : null;
    const plannedEndDate = dto.plannedEndDate ? parseDate(dto.plannedEndDate, 'plannedEndDate') : null;
    if (plannedStartDate && plannedEndDate && plannedEndDate < plannedStartDate) {
      throw invalid('plannedEndDate', 'plannedEndDate cannot be earlier than plannedStartDate');
    }
    const expiryDate = dto.expiryDate ? parseDate(dto.expiryDate, 'expiryDate') : null;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bom = await tx.billOfMaterial.findFirst({
        where: { id: dto.bomId, companyId: ctx.companyId },
        include: { lines: { orderBy: { id: 'asc' } }, costItems: { orderBy: { id: 'asc' } } },
      });
      if (!bom) throw notFound('Bill of materials');
      if (!bom.isActive) {
        throw new BusinessRuleException('BOM_INACTIVE', `BOM "${bom.code}" is inactive`, 422);
      }

      const sourceWh = await loadVisibleActiveWarehouse(tx, ctx, dto.sourceWarehouseId, 'Source warehouse');
      const destWh = await loadVisibleActiveWarehouse(tx, ctx, dto.destinationWarehouseId, 'Destination warehouse');

      const branchId = dto.branchId !== undefined ? dto.branchId : (destWh.branchId ?? sourceWh.branchId ?? null);
      await assertBranch(tx, ctx, branchId);

      const marginType: MarginType = dto.marginType ?? (bom.marginType as MarginType);
      const marginValue = dto.marginValue !== undefined ? D(dto.marginValue) : bom.marginValue;

      const scaledMaterials = bom.lines.map((l) => ({
        companyId: ctx.companyId,
        componentVariantId: l.componentVariantId,
        plannedQty: scaleComponentQty(l.qtyRequired, bom.outputQty, plannedQty, l.scrapPercent),
      }));

      const copiedCosts = bom.costItems.map((c) => {
        const basis = c.basis as CostBasis;
        if (basis === 'per_unit') {
          const computedTotal = computeCostItemTotal(c.amount, 'per_unit', plannedQty);
          return {
            companyId: ctx.companyId,
            costType: c.costType,
            description: c.description,
            amount: c.amount,
            basis,
            computedTotal,
            createdBy: ctx.userId,
          };
        }
        // Scale BOM per-batch cost by (plannedQty / bom.outputQty) into a flat WO batch amount
        const batchTotal = computeCostItemTotal(c.amount, 'per_batch', plannedQty, bom.outputQty);
        return {
          companyId: ctx.companyId,
          costType: c.costType,
          description: c.description,
          amount: batchTotal,
          basis,
          computedTotal: batchTotal,
          createdBy: ctx.userId,
        };
      });

      const additionalCost = copiedCosts
        .reduce((acc, c) => acc.plus(c.computedTotal), ZERO)
        .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
      const totalManufacturingCost = additionalCost;
      const unitManufacturingCost = totalManufacturingCost.div(plannedQty).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
      const margin = computeMargin(unitManufacturingCost, marginType, marginValue);

      const { formatted: workOrderNo } = await this.sequences.next(tx, ctx.companyId, 'work_order');

      const created = await tx.workOrder.create({
        data: {
          companyId: ctx.companyId,
          branchId,
          workOrderNo,
          bomId: bom.id,
          finishedVariantId: bom.finishedVariantId,
          sourceWarehouseId: sourceWh.id,
          destinationWarehouseId: destWh.id,
          plannedQty,
          status: 'draft',
          materialsIssued: false,
          marginType,
          marginValue,
          materialCost: ZERO,
          additionalCost,
          totalManufacturingCost,
          unitManufacturingCost,
          unitMargin: margin.unitMargin,
          unitSellingPrice: margin.unitSellingPrice,
          plannedStartDate,
          plannedEndDate,
          batchNo: dto.batchNo?.trim() || null,
          expiryDate,
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          materials: { create: scaledMaterials },
          costs: copiedCosts.length ? { create: copiedCosts } : undefined,
        },
        include: workOrderDetailInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'create_work_order',
          entityType: 'work_order',
          entityId: created.id,
          after: {
            workOrderNo: created.workOrderNo,
            bomCode: bom.code,
            branchId: created.branchId,
            plannedQty: fmtQty(created.plannedQty),
            sourceWarehouseId: created.sourceWarehouseId,
            destinationWarehouseId: created.destinationWarehouseId,
            marginType: created.marginType,
            marginValue: fmtCost(created.marginValue),
          },
        }),
      );

      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [created]);
      return enriched!;
    });
  }

  async release(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await this.lockAndLoadWorkOrder(tx, ctx, id);
      if (wo.version !== dto.version) throw versionMismatch();
      if (wo.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Only draft work orders can be released (current: ${wo.status})`, 409);
      }

      const updated = await tx.workOrder.update({
        where: { id },
        data: { status: 'released', version: { increment: 1 } },
        include: workOrderDetailInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'release_work_order',
          entityType: 'work_order',
          entityId: id,
          before: { status: 'draft' },
          after: { status: 'released', workOrderNo: wo.workOrderNo },
        }),
      );

      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async issueMaterials(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await this.lockAndLoadWorkOrder(tx, ctx, id);
      if (wo.version !== dto.version) throw versionMismatch();
      if (wo.status !== 'released' && wo.status !== 'in_progress') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Materials can only be issued for released or in-progress work orders (current: ${wo.status})`,
          409,
        );
      }
      if (wo.materialsIssued) {
        throw new BusinessRuleException('MATERIALS_ALREADY_ISSUED', 'Materials have already been issued for this work order', 409);
      }

      const materialCost = await this.issueMaterialsInTx(tx, ctx, wo);
      const calc = await this.recomputeCostsAndMarginInTx(
        tx,
        ctx.companyId,
        wo.id,
        wo.plannedQty,
        materialCost,
        wo.marginType as MarginType,
        wo.marginValue,
      );

      const now = new Date();
      const updated = await tx.workOrder.update({
        where: { id },
        data: {
          materialsIssued: true,
          status: 'in_progress',
          startedAt: wo.startedAt ?? now,
          materialCost: calc.materialCost,
          additionalCost: calc.additionalCost,
          totalManufacturingCost: calc.totalManufacturingCost,
          unitManufacturingCost: calc.unitManufacturingCost,
          unitMargin: calc.unitMargin,
          unitSellingPrice: calc.unitSellingPrice,
          version: { increment: 1 },
        },
        include: workOrderDetailInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'issue_work_order_materials',
          entityType: 'work_order',
          entityId: id,
          before: { status: wo.status, materialsIssued: false },
          after: {
            status: 'in_progress',
            workOrderNo: wo.workOrderNo,
            materialsIssued: true,
            materialCost: fmtCost(calc.materialCost),
            totalManufacturingCost: fmtCost(calc.totalManufacturingCost),
            unitManufacturingCost: fmtCost(calc.unitManufacturingCost),
          },
        }),
      );

      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async addCost(ctx: RequestContext, meta: RequestMetadata, id: string, dto: AddWorkOrderCostDto) {
    const amount = D(dto.amount);
    if (amount.lt(0)) throw invalid('amount', 'amount cannot be negative');
    const basis: CostBasis = dto.basis ?? 'per_unit';

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await this.lockAndLoadWorkOrder(tx, ctx, id);
      if (wo.status === 'completed' || wo.status === 'cancelled') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Cannot add costs to a ${wo.status} work order`,
          409,
        );
      }

      const computedTotal = computeCostItemTotal(amount, basis, wo.plannedQty);
      const costRow = await tx.workOrderCost.create({
        data: {
          companyId: ctx.companyId,
          workOrderId: id,
          costType: dto.costType,
          description: dto.description.trim(),
          amount,
          basis,
          computedTotal,
          createdBy: ctx.userId,
        },
      });

      const calc = await this.recomputeCostsAndMarginInTx(
        tx,
        ctx.companyId,
        wo.id,
        wo.plannedQty,
        wo.materialCost,
        wo.marginType as MarginType,
        wo.marginValue,
      );

      const updated = await tx.workOrder.update({
        where: { id },
        data: {
          additionalCost: calc.additionalCost,
          totalManufacturingCost: calc.totalManufacturingCost,
          unitManufacturingCost: calc.unitManufacturingCost,
          unitMargin: calc.unitMargin,
          unitSellingPrice: calc.unitSellingPrice,
          version: { increment: 1 },
        },
        include: workOrderDetailInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'add_work_order_cost',
          entityType: 'work_order',
          entityId: id,
          after: {
            workOrderNo: wo.workOrderNo,
            costId: costRow.id,
            costType: costRow.costType,
            description: costRow.description,
            amount: fmtCost(costRow.amount),
            basis: costRow.basis,
            computedTotal: fmtCost(costRow.computedTotal),
            additionalCost: fmtCost(calc.additionalCost),
            totalManufacturingCost: fmtCost(calc.totalManufacturingCost),
          },
        }),
      );

      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async removeCost(ctx: RequestContext, meta: RequestMetadata, id: string, costId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await this.lockAndLoadWorkOrder(tx, ctx, id);
      if (wo.status === 'completed' || wo.status === 'cancelled') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Cannot remove costs from a ${wo.status} work order`,
          409,
        );
      }

      const costRow = await tx.workOrderCost.findFirst({
        where: { id: costId, workOrderId: id, companyId: ctx.companyId },
      });
      if (!costRow) throw notFound('Work order cost item');

      await tx.workOrderCost.delete({ where: { id: costId } });

      const calc = await this.recomputeCostsAndMarginInTx(
        tx,
        ctx.companyId,
        wo.id,
        wo.plannedQty,
        wo.materialCost,
        wo.marginType as MarginType,
        wo.marginValue,
      );

      const updated = await tx.workOrder.update({
        where: { id },
        data: {
          additionalCost: calc.additionalCost,
          totalManufacturingCost: calc.totalManufacturingCost,
          unitManufacturingCost: calc.unitManufacturingCost,
          unitMargin: calc.unitMargin,
          unitSellingPrice: calc.unitSellingPrice,
          version: { increment: 1 },
        },
        include: workOrderDetailInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'remove_work_order_cost',
          entityType: 'work_order',
          entityId: id,
          before: {
            costId: costRow.id,
            costType: costRow.costType,
            description: costRow.description,
            amount: fmtCost(costRow.amount),
            computedTotal: fmtCost(costRow.computedTotal),
          },
          after: {
            workOrderNo: wo.workOrderNo,
            additionalCost: fmtCost(calc.additionalCost),
            totalManufacturingCost: fmtCost(calc.totalManufacturingCost),
          },
        }),
      );

      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async updateMargin(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateWorkOrderMarginDto) {
    const marginValue = D(dto.marginValue);
    if (marginValue.lt(0)) throw invalid('marginValue', 'marginValue cannot be negative');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await this.lockAndLoadWorkOrder(tx, ctx, id);
      if (wo.version !== dto.version) throw versionMismatch();
      if (wo.status === 'cancelled') {
        throw new BusinessRuleException('INVALID_STATE', 'Cannot update margin on a cancelled work order', 409);
      }

      const margin = computeMargin(wo.unitManufacturingCost, dto.marginType, marginValue);

      const updated = await tx.workOrder.update({
        where: { id },
        data: {
          marginType: dto.marginType,
          marginValue,
          unitMargin: margin.unitMargin,
          unitSellingPrice: margin.unitSellingPrice,
          version: { increment: 1 },
        },
        include: workOrderDetailInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'update_work_order_margin',
          entityType: 'work_order',
          entityId: id,
          before: {
            marginType: wo.marginType,
            marginValue: fmtCost(wo.marginValue),
            unitMargin: fmtCost(wo.unitMargin),
            unitSellingPrice: fmtCost(wo.unitSellingPrice),
          },
          after: {
            workOrderNo: wo.workOrderNo,
            marginType: updated.marginType,
            marginValue: fmtCost(updated.marginValue),
            unitMargin: fmtCost(updated.unitMargin),
            unitSellingPrice: fmtCost(updated.unitSellingPrice),
          },
        }),
      );

      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async updateMaterials(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateWorkOrderMaterialsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await this.lockAndLoadWorkOrder(tx, ctx, id);
      if (wo.version !== dto.version) throw versionMismatch();
      if (wo.materialsIssued) {
        throw new BusinessRuleException(
          'MATERIALS_ALREADY_ISSUED',
          'Cannot edit planned materials after raw materials have been issued',
          409,
        );
      }
      if (wo.status !== 'draft' && wo.status !== 'released') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Materials can only be edited for draft or released work orders (current: ${wo.status})`,
          409,
        );
      }

      const seen = new Set<string>();
      for (const [i, m] of dto.materials.entries()) {
        if (m.componentVariantId === wo.finishedVariantId) {
          throw new BusinessRuleException(
            'SELF_COMPONENT',
            'Finished product variant cannot be a raw material on its own work order',
            422,
          );
        }
        if (seen.has(m.componentVariantId)) {
          throw invalid(`materials.${i}.componentVariantId`, 'duplicate component variant in work order');
        }
        seen.add(m.componentVariantId);
        if (D(m.plannedQty).lte(0)) {
          throw invalid(`materials.${i}.plannedQty`, 'plannedQty must be positive');
        }
      }

      const variants = await assertActiveVariants(tx, ctx.companyId, [...seen]);
      for (const componentId of seen) {
        const comp = variants.get(componentId);
        if (comp && comp.productType === 'finished_good') {
          throw new BusinessRuleException(
            'INVALID_BOM_COMPONENT',
            `Component "${comp.sku}" is a complete product; only raw materials and semi-finished items can be added to a work order`,
            422,
          );
        }
      }

      await tx.workOrderMaterial.deleteMany({ where: { workOrderId: id, companyId: ctx.companyId } });
      await tx.workOrderMaterial.createMany({
        data: dto.materials.map((m) => ({
          companyId: ctx.companyId,
          workOrderId: id,
          componentVariantId: m.componentVariantId,
          plannedQty: D(m.plannedQty),
        })),
      });

      const updated = await tx.workOrder.update({
        where: { id },
        data: { version: { increment: 1 } },
        include: workOrderDetailInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'update_work_order_materials',
          entityType: 'work_order',
          entityId: id,
          before: { materialCount: wo.materials.length },
          after: { workOrderNo: wo.workOrderNo, materialCount: updated.materials.length },
        }),
      );

      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async complete(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CompleteWorkOrderDto) {
    const expiryDateOverride = dto.expiryDate ? parseDate(dto.expiryDate, 'expiryDate') : undefined;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await this.lockAndLoadWorkOrder(tx, ctx, id);
      if (wo.version !== dto.version) throw versionMismatch();
      if (wo.status !== 'released' && wo.status !== 'in_progress') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only released or in-progress work orders can be completed (current: ${wo.status})`,
          409,
        );
      }

      const producedQty = dto.producedQty !== undefined ? D(dto.producedQty) : wo.plannedQty;
      if (producedQty.lte(0)) {
        throw new BusinessRuleException('INVALID_QUANTITY', 'Produced quantity must be positive', 422);
      }
      const scrapQty = dto.scrapQty !== undefined ? D(dto.scrapQty) : ZERO;
      if (scrapQty.lt(0)) {
        throw new BusinessRuleException('INVALID_QUANTITY', 'Scrap quantity cannot be negative', 422);
      }

      const now = new Date();
      let materialCost = wo.materialCost;
      let startedAt = wo.startedAt;

      if (!wo.materialsIssued) {
        if (dto.autoIssueMaterials === true) {
          materialCost = await this.issueMaterialsInTx(tx, ctx, wo);
          startedAt = startedAt ?? now;
        } else {
          throw new BusinessRuleException(
            'MATERIALS_NOT_ISSUED',
            'Materials must be issued before completing the work order (or set autoIssueMaterials: true)',
            409,
          );
        }
      }

      const calc = await this.recomputeCostsAndMarginInTx(
        tx,
        ctx.companyId,
        wo.id,
        producedQty,
        materialCost,
        wo.marginType as MarginType,
        wo.marginValue,
      );

      const batchNo = dto.batchNo !== undefined ? (dto.batchNo.trim() || null) : wo.batchNo;
      const expiryDate = expiryDateOverride !== undefined ? expiryDateOverride : wo.expiryDate;

      await this.stock.receive(tx, {
        companyId: ctx.companyId,
        variantId: wo.finishedVariantId,
        warehouseId: wo.destinationWarehouseId,
        qty: producedQty,
        unitCost: calc.unitManufacturingCost,
        movementType: 'receipt',
        refType: 'work_order',
        refId: wo.id,
        refNo: wo.workOrderNo,
        lineRef: 'finished',
        note: batchNo ? `Batch ${batchNo}` : null,
        createdBy: ctx.userId,
      });

      if (dto.updateSellingPrice === true) {
        await tx.productVariant.update({
          where: { id: wo.finishedVariantId },
          data: {
            sellingPrice: calc.unitSellingPrice,
            costPrice: calc.unitManufacturingCost,
          },
        });
      }

      const updated = await tx.workOrder.update({
        where: { id },
        data: {
          status: 'completed',
          materialsIssued: true,
          producedQty,
          scrapQty,
          materialCost: calc.materialCost,
          additionalCost: calc.additionalCost,
          totalManufacturingCost: calc.totalManufacturingCost,
          unitManufacturingCost: calc.unitManufacturingCost,
          unitMargin: calc.unitMargin,
          unitSellingPrice: calc.unitSellingPrice,
          startedAt: startedAt ?? now,
          completedAt: now,
          batchNo,
          expiryDate,
          version: { increment: 1 },
        },
        include: workOrderDetailInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'complete_work_order',
          entityType: 'work_order',
          entityId: id,
          before: { status: wo.status, materialsIssued: wo.materialsIssued },
          after: {
            status: 'completed',
            workOrderNo: wo.workOrderNo,
            producedQty: fmtQty(producedQty),
            scrapQty: fmtQty(scrapQty),
            materialCost: fmtCost(calc.materialCost),
            additionalCost: fmtCost(calc.additionalCost),
            totalManufacturingCost: fmtCost(calc.totalManufacturingCost),
            unitManufacturingCost: fmtCost(calc.unitManufacturingCost),
            unitMargin: fmtCost(calc.unitMargin),
            unitSellingPrice: fmtCost(calc.unitSellingPrice),
            updateSellingPrice: dto.updateSellingPrice === true,
            batchNo,
          },
        }),
      );

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'manufacturing.work_order.completed',
        payload: {
          workOrderId: wo.id,
          workOrderNo: wo.workOrderNo,
          bomId: wo.bomId,
          branchId: wo.branchId,
          finishedVariantId: wo.finishedVariantId,
          destinationWarehouseId: wo.destinationWarehouseId,
          producedQty: fmtQty(producedQty),
          scrapQty: fmtQty(scrapQty),
          materialCost: fmtCost(calc.materialCost),
          additionalCost: fmtCost(calc.additionalCost),
          totalManufacturingCost: fmtCost(calc.totalManufacturingCost),
          unitManufacturingCost: fmtCost(calc.unitManufacturingCost),
          unitMargin: fmtCost(calc.unitMargin),
          unitSellingPrice: fmtCost(calc.unitSellingPrice),
          batchNo,
          completedAt: now.toISOString(),
        },
      });

      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await this.lockAndLoadWorkOrder(tx, ctx, id);
      if (wo.version !== dto.version) throw versionMismatch();
      if (wo.materialsIssued) {
        throw new BusinessRuleException(
          'MATERIALS_ALREADY_ISSUED',
          'Cannot cancel a work order after raw materials have been issued',
          409,
        );
      }
      if (wo.status !== 'draft' && wo.status !== 'released') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft or released work orders can be cancelled (current: ${wo.status})`,
          409,
        );
      }

      const updated = await tx.workOrder.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: workOrderDetailInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'cancel_work_order',
          entityType: 'work_order',
          entityId: id,
          before: { status: wo.status },
          after: { status: 'cancelled', workOrderNo: wo.workOrderNo },
        }),
      );

      const [enriched] = await this.enrichWorkOrders(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async costingReport(ctx: RequestContext, q: CostingReportDto) {
    const fromDate = q.from ? parseDate(q.from, 'from') : undefined;
    const toDate = q.to ? parseDate(q.to, 'to') : undefined;
    if (fromDate && toDate && toDate < fromDate) {
      throw invalid('to', 'to cannot be earlier than from');
    }

    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (fromDate) createdAtFilter.gte = fromDate;
    if (toDate) createdAtFilter.lt = addDaysUtc(toDate, 1);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const orders = await tx.workOrder.findMany({
        where: {
          companyId: ctx.companyId,
          AND: [branchScope(ctx)],
          ...(q.status ? { status: q.status } : {}),
          ...(fromDate || toDate ? { createdAt: createdAtFilter } : {}),
        },
        include: {
          bom: { select: { id: true, code: true, name: true } },
          transfers: { where: { status: { not: 'cancelled' } } },
        },
        orderBy: { createdAt: 'desc' },
      });

      const variantMeta = await loadVariantMetaMap(
        tx,
        ctx.companyId,
        orders.map((o) => o.finishedVariantId),
      );
      const branchMeta = await loadBranchMetaMap(
        tx,
        ctx.companyId,
        orders.map((o) => o.branchId),
      );

      let completedOrders = 0;
      let totalUnitsProduced = ZERO;
      let totalMaterialCost = ZERO;
      let totalAdditionalCost = ZERO;
      let totalManufacturingCost = ZERO;
      let totalMarginValue = ZERO;
      let totalSellingValue = ZERO;
      let totalTransfersCount = 0;
      let totalTransferredValue = ZERO;

      const rows = orders.map((wo) => {
        if (wo.status === 'completed') completedOrders += 1;
        totalUnitsProduced = totalUnitsProduced.plus(wo.producedQty);
        totalMaterialCost = totalMaterialCost.plus(wo.materialCost);
        totalAdditionalCost = totalAdditionalCost.plus(wo.additionalCost);
        totalManufacturingCost = totalManufacturingCost.plus(wo.totalManufacturingCost);

        const orderMarginValue = wo.unitMargin.mul(wo.producedQty).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
        const orderSellingValue = wo.unitSellingPrice.mul(wo.producedQty).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
        totalMarginValue = totalMarginValue.plus(orderMarginValue);
        totalSellingValue = totalSellingValue.plus(orderSellingValue);

        const transferCount = wo.transfers.length;
        const transferredQty = wo.transfers.reduce((acc, t) => acc.plus(t.qty), ZERO);
        const transferredValue = wo.transfers.reduce((acc, t) => acc.plus(t.totalTransferValue), ZERO);
        totalTransfersCount += transferCount;
        totalTransferredValue = totalTransferredValue.plus(transferredValue);

        const finished = variantMeta.get(wo.finishedVariantId);
        const br = wo.branchId ? branchMeta.get(wo.branchId) : null;
        const m = computeMargin(wo.unitManufacturingCost, wo.marginType as MarginType, wo.marginValue);

        return {
          id: wo.id,
          workOrderNo: wo.workOrderNo,
          status: wo.status,
          branchId: wo.branchId,
          branchName: br?.name ?? null,
          bomCode: wo.bom.code,
          bomName: wo.bom.name,
          finishedVariantId: wo.finishedVariantId,
          finishedSku: finished?.sku ?? null,
          finishedName: finished?.name ?? null,
          finishedProductName: finished?.productName ?? null,
          plannedQty: fmtQty(wo.plannedQty),
          producedQty: fmtQty(wo.producedQty),
          scrapQty: fmtQty(wo.scrapQty),
          materialCost: fmtCost(wo.materialCost),
          additionalCost: fmtCost(wo.additionalCost),
          totalManufacturingCost: fmtCost(wo.totalManufacturingCost),
          unitManufacturingCost: fmtCost(wo.unitManufacturingCost),
          marginType: wo.marginType,
          marginValue: fmtCost(wo.marginValue),
          unitMargin: fmtCost(wo.unitMargin),
          unitSellingPrice: fmtCost(wo.unitSellingPrice),
          effectiveMarginPercent: fmtPercent(m.effectiveMarginPercent),
          totalMarginValue: fmtCost(orderMarginValue),
          totalSellingValue: fmtCost(orderSellingValue),
          transfersCount: transferCount,
          transferredQty: fmtQty(transferredQty),
          transferredValue: fmtCost(transferredValue),
          completedAt: wo.completedAt,
          createdAt: wo.createdAt,
        };
      });

      const averageMarginPercent = totalSellingValue.gt(0)
        ? totalMarginValue.div(totalSellingValue).mul(HUNDRED).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
        : ZERO;

      return {
        summary: {
          totalOrders: orders.length,
          completedOrders,
          totalUnitsProduced: fmtQty(totalUnitsProduced),
          totalMaterialCost: fmtCost(totalMaterialCost),
          totalAdditionalCost: fmtCost(totalAdditionalCost),
          totalManufacturingCost: fmtCost(totalManufacturingCost),
          totalMarginValue: fmtCost(totalMarginValue),
          totalSellingValue: fmtCost(totalSellingValue),
          averageMarginPercent: fmtPercent(averageMarginPercent),
          totalTransfersCount,
          totalTransferredValue: fmtCost(totalTransferredValue),
        },
        orders: rows,
      };
    });
  }
}
