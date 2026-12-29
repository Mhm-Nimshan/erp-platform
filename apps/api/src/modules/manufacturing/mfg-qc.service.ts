import { ConflictException, Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { D, r4 } from './material-groups.logic';

const ZERO = new Prisma.Decimal(0);

@Injectable()
export class MfgQcService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequences: SequencesService,
    private readonly stockLedger: StockLedgerService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // =========================================================================
  // QC Checklists (Section 11)
  // =========================================================================

  async listChecklists(ctx: RequestContext) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      return tx.qcChecklistTemplate.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { name: 'asc' },
      });
    });
  }

  async createChecklist(
    ctx: RequestContext,
    meta: RequestMetadata,
    dto: {
      code: string;
      name: string;
      productCategoryId?: string;
      stageId?: string;
      items: Array<{ criterion: string; isMandatory?: boolean; defectCategory?: string }>;
    },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      const dup = await tx.qcChecklistTemplate.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } });
      if (dup) throw new ConflictException({ code: 'CONFLICT', message: `QC checklist code "${code}" already exists` });

      const created = await tx.qcChecklistTemplate.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          productCategoryId: dto.productCategoryId || null,
          stageId: dto.stageId || null,
          itemsJson: dto.items as unknown as Prisma.InputJsonValue,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.qc.checklist_created',
          entityType: 'qc_checklist_template',
          entityId: created.id,
          after: { code: created.code, name: created.name },
        }),
      );

      return created;
    });
  }

  // =========================================================================
  // QC Inspections & Automatic Rework / Incentive Release (Section 11)
  // =========================================================================

  async listInspections(ctx: RequestContext, workOrderId?: string) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.qcInspection.findMany({
        where: { companyId: ctx.companyId, ...(workOrderId ? { workOrderId } : {}) },
        include: {
          workOrder: { select: { id: true, workOrderNo: true, productConfiguration: true } },
          reworkOrders: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 150,
      });
      return rows.map((r) => ({
        ...r,
        inspectedQty: r.inspectedQty.toFixed(4),
        acceptedQty: r.acceptedQty.toFixed(4),
        rejectedQty: r.rejectedQty.toFixed(4),
      }));
    });
  }

  async recordInspection(
    ctx: RequestContext,
    meta: RequestMetadata,
    dto: {
      workOrderId: string;
      workOrderStageId?: string;
      templateId?: string;
      inspectedQty: string;
      acceptedQty: string;
      rejectedQty: string;
      checklistResults?: Array<{ criterion: string; passed: boolean; note?: string }>;
      defectCategory?: string;
      defectNotes?: string;
      responsibleDepartmentId?: string;
      responsibleEmployeeId?: string;
    },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await tx.workOrder.findFirst({ where: { id: dto.workOrderId, companyId: ctx.companyId } });
      if (!wo) throw notFound('Work order');

      const inspQty = D(dto.inspectedQty);
      const accQty = D(dto.acceptedQty);
      const rejQty = D(dto.rejectedQty);
      if (inspQty.lte(ZERO) || accQty.lt(ZERO) || rejQty.lt(ZERO)) {
        throw new BusinessRuleException('INVALID_QC_QTY', 'QC quantities must be non-negative and inspectedQty > 0', 422);
      }

      const outcome = rejQty.lte(ZERO) ? 'passed' : accQty.gt(ZERO) ? 'partial' : 'failed';
      const { formatted: inspectionNo } = await this.sequences.next(tx, ctx.companyId, 'qc_inspection');
      const now = new Date();

      const inspection = await tx.qcInspection.create({
        data: {
          companyId: ctx.companyId,
          inspectionNo,
          workOrderId: wo.id,
          workOrderStageId: dto.workOrderStageId || null,
          templateId: dto.templateId || null,
          inspectorId: ctx.userId,
          inspectedQty: inspQty,
          acceptedQty: accQty,
          rejectedQty: rejQty,
          outcome,
          checklistResultsJson: (dto.checklistResults ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          defectCategory: dto.defectCategory?.trim() || null,
          defectNotes: dto.defectNotes?.trim() || null,
          approvedAt: outcome === 'passed' ? now : null,
        },
      });

      // Update stage approval / rejection counts
      if (dto.workOrderStageId) {
        await tx.workOrderStage.update({
          where: { id: dto.workOrderStageId },
          data: {
            approvedQty: { increment: accQty },
            rejectedQty: { increment: rejQty },
            status: outcome === 'passed' ? 'completed' : 'rework',
            ...(outcome === 'passed' ? { completedAt: now } : {}),
            version: { increment: 1 },
          },
        });
      }

      // Auto-create Rework Order when rejectedQty > 0
      let reworkOrder = null;
      if (rejQty.gt(ZERO)) {
        const { formatted: reworkNo } = await this.sequences.next(tx, ctx.companyId, 'rework_order');
        reworkOrder = await tx.reworkOrder.create({
          data: {
            companyId: ctx.companyId,
            reworkNo,
            qcInspectionId: inspection.id,
            workOrderId: wo.id,
            workOrderStageId: dto.workOrderStageId || null,
            responsibleDepartmentId: dto.responsibleDepartmentId || null,
            responsibleEmployeeId: dto.responsibleEmployeeId || null,
            qty: rejQty,
            status: 'open',
            notes: dto.defectNotes?.trim() || `QC rejection from ${inspectionNo}`,
          },
        });

        await tx.workOrder.update({
          where: { id: wo.id },
          data: { status: 'rework_required', version: { increment: 1 } },
        });
      } else if (outcome === 'passed') {
        // Release QC-gated pending incentive entries for this work order
        await tx.mfgIncentiveEntry.updateMany({
          where: { companyId: ctx.companyId, workOrderId: wo.id, status: 'pending_qc' },
          data: { qcApprovedQty: accQty, status: 'approved', approvedBy: ctx.userId, approvedAt: now },
        });
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.qc.inspection_recorded',
          entityType: 'qc_inspection',
          entityId: inspection.id,
          after: { inspectionNo, outcome, acceptedQty: accQty.toFixed(4), rejectedQty: rejQty.toFixed(4) },
        }),
      );

      return { inspection, reworkOrder };
    });
  }

  // =========================================================================
  // Rework Orders (Section 11)
  // =========================================================================

  async listReworkOrders(ctx: RequestContext, status?: string) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.reworkOrder.findMany({
        where: { companyId: ctx.companyId, ...(status ? { status } : {}) },
        include: {
          workOrder: { select: { id: true, workOrderNo: true } },
          qcInspection: { select: { id: true, inspectionNo: true, defectCategory: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 150,
      });
      return rows.map((r) => ({
        ...r,
        qty: r.qty.toFixed(4),
        additionalMaterialCost: r.additionalMaterialCost.toFixed(4),
        additionalLaborCost: r.additionalLaborCost.toFixed(4),
        totalReworkCost: r.totalReworkCost.toFixed(4),
      }));
    });
  }

  async completeRework(
    ctx: RequestContext,
    meta: RequestMetadata,
    id: string,
    dto: { additionalMaterialCost?: string; additionalLaborCost?: string; notes?: string },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const rwk = await tx.reworkOrder.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!rwk) throw notFound('Rework order');
      if (rwk.status === 'completed') return rwk;

      const matCost = D(dto.additionalMaterialCost ?? '0');
      const labCost = D(dto.additionalLaborCost ?? '0');
      const total = r4(matCost.add(labCost));

      const updated = await tx.reworkOrder.update({
        where: { id },
        data: {
          additionalMaterialCost: matCost,
          additionalLaborCost: labCost,
          totalReworkCost: total,
          status: 'completed',
          completedAt: new Date(),
          ...(dto.notes ? { notes: dto.notes.trim() } : {}),
          version: { increment: 1 },
        },
      });

      // Roll rework cost into WorkOrder.reworkCost and totalManufacturingCost
      await tx.workOrder.update({
        where: { id: rwk.workOrderId },
        data: {
          reworkCost: { increment: total },
          totalManufacturingCost: { increment: total },
          status: 'quality_inspection',
          version: { increment: 1 },
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.rework.completed',
          entityType: 'rework_order',
          entityId: id,
          after: { reworkNo: rwk.reworkNo, totalReworkCost: total.toFixed(4) },
        }),
      );

      return updated;
    });
  }

  // =========================================================================
  // Finished Goods Batches & Dispatch (Section 12)
  // =========================================================================

  async listFinishedGoods(ctx: RequestContext, dispatchStatus?: string) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const rows = await tx.finishedGoodsBatch.findMany({
        where: { companyId: ctx.companyId, ...(dispatchStatus ? { dispatchStatus } : {}) },
        include: { workOrder: { select: { id: true, workOrderNo: true, productConfiguration: true } } },
        orderBy: { createdAt: 'desc' },
        take: 150,
      });
      return rows.map((r) => ({
        ...r,
        qty: r.qty.toFixed(4),
        unitCost: r.unitCost.toFixed(4),
      }));
    });
  }

  async createFinishedGoodsBatch(
    ctx: RequestContext,
    meta: RequestMetadata,
    dto: {
      workOrderId: string;
      qcInspectionId?: string;
      serialOrBatchNo?: string;
      qty: string;
      deliveryType?: 'branch_transfer' | 'direct_customer';
      notes?: string;
    },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await tx.workOrder.findFirst({ where: { id: dto.workOrderId, companyId: ctx.companyId } });
      if (!wo) throw notFound('Work order');

      // Prevent duplicate FG creation for the same QC inspection
      if (dto.qcInspectionId) {
        const dup = await tx.finishedGoodsBatch.findFirst({
          where: { companyId: ctx.companyId, workOrderId: wo.id, qcInspectionId: dto.qcInspectionId },
          select: { id: true, serialOrBatchNo: true },
        });
        if (dup) {
          throw new ConflictException({
            code: 'DUPLICATE_FG_BATCH',
            message: `Finished goods batch ${dup.serialOrBatchNo} already exists for this QC inspection`,
          });
        }
      }

      const qty = D(dto.qty);
      if (qty.lte(ZERO)) throw new BusinessRuleException('INVALID_QTY', 'qty must be positive', 422);

      const { formatted: seqNo } = await this.sequences.next(tx, ctx.companyId, 'stock_lot');
      const serialOrBatchNo = dto.serialOrBatchNo?.trim() || `FG-${seqNo}`;

      const batch = await tx.finishedGoodsBatch.create({
        data: {
          companyId: ctx.companyId,
          serialOrBatchNo,
          workOrderId: wo.id,
          variantId: wo.finishedVariantId,
          warehouseId: wo.destinationWarehouseId,
          salesOrderId: wo.salesOrderId,
          qcInspectionId: dto.qcInspectionId || null,
          qty,
          unitCost: wo.unitManufacturingCost,
          dispatchStatus: 'in_stock',
          deliveryType: dto.deliveryType ?? 'branch_transfer',
          notes: dto.notes?.trim() || null,
        },
      });

      await this.stockLedger.receive(tx, {
        companyId: ctx.companyId,
        variantId: wo.finishedVariantId,
        warehouseId: wo.destinationWarehouseId,
        qty,
        unitCost: wo.unitManufacturingCost,
        movementType: 'receipt',
        refType: 'finished_goods_batch',
        refId: batch.id,
        refNo: serialOrBatchNo,
        note: `QC-approved finished goods from ${wo.workOrderNo}`,
        createdBy: ctx.userId,
      });

      await tx.workOrder.update({
        where: { id: wo.id },
        data: { status: 'ready_for_dispatch', version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.fg_batch.created',
          entityType: 'finished_goods_batch',
          entityId: batch.id,
          after: { serialOrBatchNo, workOrderNo: wo.workOrderNo, qty: qty.toFixed(4) },
        }),
      );

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'manufacturing.fg_batch.received',
        payload: { batchId: batch.id, serialOrBatchNo, workOrderId: wo.id, qty: qty.toFixed(4) },
      });

      return batch;
    });
  }

  async updateDispatchStatus(
    ctx: RequestContext,
    meta: RequestMetadata,
    id: string,
    dto: { dispatchStatus: 'in_stock' | 'reserved' | 'transferred' | 'dispatched' | 'delivered'; notes?: string },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.finishedGoodsBatch.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Finished goods batch');

      const now = new Date();
      const updated = await tx.finishedGoodsBatch.update({
        where: { id },
        data: {
          dispatchStatus: dto.dispatchStatus,
          ...(dto.dispatchStatus === 'dispatched' ? { dispatchedAt: now } : {}),
          ...(dto.dispatchStatus === 'delivered' ? { deliveredAt: now } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          version: { increment: 1 },
        },
      });

      if (dto.dispatchStatus === 'dispatched' || dto.dispatchStatus === 'delivered') {
        await tx.workOrder.updateMany({
          where: { id: existing.workOrderId, companyId: ctx.companyId },
          data: { status: 'dispatched' },
        });
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.fg_batch.dispatch_updated',
          entityType: 'finished_goods_batch',
          entityId: id,
          after: { dispatchStatus: dto.dispatchStatus },
        }),
      );

      return updated;
    });
  }
}
