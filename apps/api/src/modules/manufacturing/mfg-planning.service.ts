import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { computeCostItemTotal, computeMargin, scaleComponentQty } from './manufacturing.logic';
import {
  branchScope,
  isoDate,
  loadActiveWarehouseInCompany,
  loadVariantMetaMap,
  parseDate,
  Tx,
} from './manufacturing.shared';
import { D, r4 } from './material-groups.logic';

const ZERO = new Prisma.Decimal(0);

export interface BranchSubmitOrderInput {
  bomId: string;
  originBranchId?: string;
  customerId?: string;
  salesOrderId?: string;
  salesOrderLineId?: string;
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  plannedQty: string;
  productConfiguration?: string;
  selectedMaterialsJson?: Record<string, unknown>;
  customDimensionsJson?: Record<string, unknown>;
  specialInstructions?: string;
  requiredDeliveryDate?: string;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  workflowTemplateId?: string;
  customFieldsJson?: Record<string, unknown>;
  notes?: string;
  submitImmediately?: boolean;
}

export interface ScheduleOrderInput {
  scheduledDate: string;
  scheduledEndDate?: string;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  comment?: string;
}

export interface TransitionOrderInput {
  toStatus: string;
  comment?: string;
}

export interface SplitOrderInput {
  splitQty: string;
  scheduledDate?: string;
  notes?: string;
}

export interface UpsertCapacityInput {
  departmentId?: string | null;
  date: string;
  maxSets: string;
  maxHours?: string;
  notes?: string;
}

@Injectable()
export class MfgPlanningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequences: SequencesService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // =========================================================================
  // Dynamic BOM Versioning & Approval (Section 2)
  // =========================================================================

  async createBomVersion(
    ctx: RequestContext,
    meta: RequestMetadata,
    bomId: string,
    patch: {
      configurationCode?: string;
      setEquivalent?: string;
      workflowTemplateId?: string;
      effectiveFrom?: string;
      notes?: string;
    },
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const src = await tx.billOfMaterial.findFirst({
        where: { id: bomId, companyId: ctx.companyId },
        include: { lines: true, costItems: true },
      });
      if (!src) throw notFound('Bill of material');

      const nextVer = src.versionNumber + 1;
      const { formatted: code } = await this.sequences.next(tx, ctx.companyId, 'bom');

      const created = await tx.billOfMaterial.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: `${src.name} (v${nextVer})`,
          finishedVariantId: src.finishedVariantId,
          outputQty: src.outputQty,
          marginType: src.marginType,
          marginValue: src.marginValue,
          versionNumber: nextVer,
          parentBomId: src.id,
          approvalStatus: 'draft',
          configurationCode: patch.configurationCode ?? src.configurationCode,
          setEquivalent: patch.setEquivalent ? D(patch.setEquivalent) : src.setEquivalent,
          workflowTemplateId: patch.workflowTemplateId ?? src.workflowTemplateId,
          departmentId: src.departmentId,
          effectiveFrom: patch.effectiveFrom ? parseDate(patch.effectiveFrom, 'effectiveFrom') : src.effectiveFrom,
          notes: patch.notes ?? src.notes,
          createdBy: ctx.userId,
          lines: {
            create: src.lines.map((l) => ({
              companyId: ctx.companyId,
              componentVariantId: l.componentVariantId,
              materialGroupId: l.materialGroupId,
              categoryTag: l.categoryTag,
              isCustomerSelectable: l.isCustomerSelectable,
              allowOverride: l.allowOverride,
              qtyRequired: l.qtyRequired,
              scrapPercent: l.scrapPercent,
              notes: l.notes,
            })),
          },
          costItems: {
            create: src.costItems.map((c) => ({
              companyId: ctx.companyId,
              costType: c.costType,
              description: c.description,
              amount: c.amount,
              basis: c.basis,
            })),
          },
        },
        include: { lines: true, costItems: true },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.bom.version_created',
          entityType: 'bill_of_material',
          entityId: created.id,
          after: { code: created.code, versionNumber: nextVer, parentBomId: src.id },
        }),
      );

      return created;
    });
  }

  async approveBom(ctx: RequestContext, meta: RequestMetadata, bomId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bom = await tx.billOfMaterial.findFirst({ where: { id: bomId, companyId: ctx.companyId } });
      if (!bom) throw notFound('Bill of material');
      if (bom.approvalStatus === 'approved') return bom;

      if (bom.parentBomId) {
        await tx.billOfMaterial.updateMany({
          where: { companyId: ctx.companyId, id: bom.parentBomId },
          data: { approvalStatus: 'superseded', isActive: false },
        });
      }

      const updated = await tx.billOfMaterial.update({
        where: { id: bomId },
        data: { approvalStatus: 'approved', isActive: true, version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.bom.approved',
          entityType: 'bill_of_material',
          entityId: bomId,
          after: { code: updated.code, versionNumber: updated.versionNumber, approvalStatus: 'approved' },
        }),
      );

      return updated;
    });
  }

  // =========================================================================
  // Multi-Branch Manufacturing Orders & Workflow Instantiation (Sections 3 & 9)
  // =========================================================================

  async submitBranchOrder(ctx: RequestContext, meta: RequestMetadata, dto: BranchSubmitOrderInput) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bom = await tx.billOfMaterial.findFirst({
        where: { id: dto.bomId, companyId: ctx.companyId, isActive: true },
        include: { lines: true, costItems: true },
      });
      if (!bom) throw new BusinessRuleException('BOM_NOT_FOUND', 'Active Bill of Materials not found', 422);

      const plannedQty = D(dto.plannedQty);
      if (plannedQty.lte(ZERO)) {
        throw new BusinessRuleException('INVALID_QTY', 'plannedQty must be greater than zero', 422);
      }

      const srcWh = await loadActiveWarehouseInCompany(tx, ctx.companyId, dto.sourceWarehouseId, 'Source warehouse');
      const dstWh = await loadActiveWarehouseInCompany(tx, ctx.companyId, dto.destinationWarehouseId, 'Destination warehouse');

      const { formatted: workOrderNo } = await this.sequences.next(tx, ctx.companyId, 'work_order');
      const qrCode = `MO:${workOrderNo}`;

      // Estimate material + additional cost from BOM
      const compIds = bom.lines.map((l) => l.componentVariantId);
      const balances = compIds.length
        ? await tx.stockBalance.findMany({
            where: { companyId: ctx.companyId, warehouseId: srcWh.id, variantId: { in: compIds } },
          })
        : [];
      const balMap = new Map(balances.map((b) => [b.variantId, b.avgCost]));
      const vMap = await loadVariantMetaMap(tx, ctx.companyId, compIds);

      let estMatCost = ZERO;
      const matCreates = bom.lines.map((l) => {
        const reqQty = scaleComponentQty(l.qtyRequired, bom.outputQty, plannedQty, l.scrapPercent);
        const unitCost = balMap.get(l.componentVariantId) ?? vMap.get(l.componentVariantId)?.costPrice ?? ZERO;
        const lineTotal = r4(reqQty.mul(unitCost));
        estMatCost = r4(estMatCost.add(lineTotal));
        return {
          companyId: ctx.companyId,
          componentVariantId: l.componentVariantId,
          materialGroupId: l.materialGroupId,
          plannedQty: reqQty,
          actualUnitCost: unitCost,
          totalCost: lineTotal,
        };
      });

      // As in WorkOrdersService.create: a BOM per-batch cost becomes a flat amount for the number of batches ordered
      const costCreates = bom.costItems.map((c) => {
        const basis = c.basis as 'per_unit' | 'per_batch';
        const computedTotal = computeCostItemTotal(c.amount, basis, plannedQty, bom.outputQty);
        return {
          companyId: ctx.companyId,
          costType: c.costType,
          description: c.description,
          amount: basis === 'per_batch' ? computedTotal : c.amount,
          basis,
          computedTotal,
          createdBy: ctx.userId,
        };
      });
      const addTotal = costCreates.reduce((sum, c) => r4(sum.add(c.computedTotal)), ZERO);
      const totalEst = r4(estMatCost.add(addTotal));
      const unitCost = r4(totalEst.div(plannedQty));
      const marginCalc = computeMargin(unitCost, bom.marginType as 'percent' | 'fixed', bom.marginValue);

      const initialStatus = dto.submitImmediately !== false ? 'submitted' : 'draft';
      const templateId = dto.workflowTemplateId ?? bom.workflowTemplateId ?? null;

      const wo = await tx.workOrder.create({
        data: {
          companyId: ctx.companyId,
          branchId: dto.originBranchId ?? dstWh.branchId ?? srcWh.branchId ?? null,
          originBranchId: dto.originBranchId ?? dstWh.branchId ?? null,
          customerId: dto.customerId ?? null,
          salesOrderId: dto.salesOrderId ?? null,
          salesOrderLineId: dto.salesOrderLineId ?? null,
          workOrderNo,
          bomId: bom.id,
          finishedVariantId: bom.finishedVariantId,
          sourceWarehouseId: srcWh.id,
          destinationWarehouseId: dstWh.id,
          productConfiguration: dto.productConfiguration ?? bom.configurationCode ?? null,
          selectedMaterialsJson: (dto.selectedMaterialsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          customDimensionsJson: (dto.customDimensionsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          specialInstructions: dto.specialInstructions?.trim() || null,
          requiredDeliveryDate: dto.requiredDeliveryDate ? parseDate(dto.requiredDeliveryDate, 'requiredDeliveryDate') : null,
          priority: dto.priority ?? 'normal',
          workflowTemplateId: templateId,
          approvalStatus: initialStatus === 'submitted' ? 'pending_approval' : 'draft',
          qrCode,
          plannedQty,
          status: initialStatus,
          marginType: bom.marginType,
          marginValue: bom.marginValue,
          materialCost: estMatCost,
          additionalCost: addTotal,
          totalManufacturingCost: totalEst,
          unitManufacturingCost: unitCost,
          unitMargin: marginCalc.unitMargin,
          unitSellingPrice: marginCalc.unitSellingPrice,
          customFieldsJson: (dto.customFieldsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          materials: { create: matCreates },
          costs: { create: costCreates },
          statusHistory: {
            create: {
              companyId: ctx.companyId,
              fromStatus: null,
              toStatus: initialStatus,
              changedBy: ctx.userId,
              comment: 'Branch manufacturing order created',
            },
          },
        },
      });

      // Instantiate configurable production stages from workflow template (or company default template)
      await this.instantiateStagesInTx(tx, ctx.companyId, wo.id, plannedQty, templateId);

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.order.branch_submitted',
          entityType: 'work_order',
          entityId: wo.id,
          after: { workOrderNo, originBranchId: wo.originBranchId, priority: wo.priority, status: wo.status },
        }),
      );

      return tx.workOrder.findFirst({
        where: { id: wo.id },
        include: { stages: { orderBy: { sequenceOrder: 'asc' } }, statusHistory: { orderBy: { createdAt: 'desc' } } },
      });
    });
  }

  async transitionStatus(ctx: RequestContext, meta: RequestMetadata, workOrderId: string, dto: TransitionOrderInput) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await tx.workOrder.findFirst({ where: { id: workOrderId, companyId: ctx.companyId } });
      if (!wo) throw notFound('Work order');

      const toStatus = dto.toStatus.trim().toLowerCase();
      // Validate against company status config if configured
      const statusCfg = await tx.mfgStatusConfig.findFirst({
        where: { companyId: ctx.companyId, code: wo.status, isActive: true },
      });
      if (statusCfg && Array.isArray(statusCfg.allowedNextCodesJson) && (statusCfg.allowedNextCodesJson as string[]).length > 0) {
        const allowed = statusCfg.allowedNextCodesJson as string[];
        if (!allowed.includes(toStatus)) {
          throw new BusinessRuleException(
            'INVALID_TRANSITION',
            `Transition from "${wo.status}" to "${toStatus}" is not allowed (allowed: ${allowed.join(', ')})`,
            422,
          );
        }
      }

      const approvalStatus =
        toStatus === 'approved' ? 'approved' : toStatus === 'cancelled' && wo.approvalStatus === 'pending_approval' ? 'rejected' : wo.approvalStatus;

      const updated = await tx.workOrder.update({
        where: { id: wo.id },
        data: {
          status: toStatus,
          approvalStatus,
          ...(toStatus === 'in_progress' && !wo.startedAt ? { startedAt: new Date() } : {}),
          version: { increment: 1 },
        },
      });

      await tx.workOrderStatusHistory.create({
        data: {
          companyId: ctx.companyId,
          workOrderId: wo.id,
          fromStatus: wo.status,
          toStatus,
          changedBy: ctx.userId,
          comment: dto.comment?.trim() || null,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.order.status_changed',
          entityType: 'work_order',
          entityId: wo.id,
          before: { status: wo.status },
          after: { status: toStatus, comment: dto.comment ?? null },
        }),
      );

      return updated;
    });
  }

  // =========================================================================
  // Central Production Planning, Scheduling & Splitting (Section 4)
  // =========================================================================

  async scheduleOrder(ctx: RequestContext, meta: RequestMetadata, workOrderId: string, dto: ScheduleOrderInput) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wo = await tx.workOrder.findFirst({ where: { id: workOrderId, companyId: ctx.companyId } });
      if (!wo) throw notFound('Work order');

      const schedDate = parseDate(dto.scheduledDate, 'scheduledDate');
      const schedEnd = dto.scheduledEndDate ? parseDate(dto.scheduledEndDate, 'scheduledEndDate') : schedDate;
      const nextStatus = ['draft', 'submitted', 'approved'].includes(wo.status) ? 'scheduled' : wo.status;

      const updated = await tx.workOrder.update({
        where: { id: wo.id },
        data: {
          scheduledDate: schedDate,
          scheduledEndDate: schedEnd,
          plannedStartDate: schedDate,
          plannedEndDate: schedEnd,
          ...(dto.priority ? { priority: dto.priority } : {}),
          status: nextStatus,
          approvalStatus: 'approved',
          version: { increment: 1 },
        },
      });

      if (nextStatus !== wo.status || dto.comment) {
        await tx.workOrderStatusHistory.create({
          data: {
            companyId: ctx.companyId,
            workOrderId: wo.id,
            fromStatus: wo.status,
            toStatus: nextStatus,
            changedBy: ctx.userId,
            comment: dto.comment?.trim() || `Scheduled for ${dto.scheduledDate}`,
          },
        });
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.order.scheduled',
          entityType: 'work_order',
          entityId: wo.id,
          after: { scheduledDate: dto.scheduledDate, priority: updated.priority, status: updated.status },
        }),
      );

      return updated;
    });
  }

  async splitOrder(ctx: RequestContext, meta: RequestMetadata, workOrderId: string, dto: SplitOrderInput) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const parent = await tx.workOrder.findFirst({
        where: { id: workOrderId, companyId: ctx.companyId },
        include: { materials: true, costs: true },
      });
      if (!parent) throw notFound('Work order');
      if (parent.materialsIssued || ['completed', 'cancelled', 'dispatched'].includes(parent.status)) {
        throw new BusinessRuleException('CANNOT_SPLIT', 'Cannot split an order after materials are issued or completion', 422);
      }

      const splitQty = D(dto.splitQty);
      if (splitQty.lte(ZERO) || splitQty.gte(parent.plannedQty)) {
        throw new BusinessRuleException('INVALID_SPLIT_QTY', 'splitQty must be greater than 0 and less than plannedQty', 422);
      }

      const remainQty = r4(parent.plannedQty.sub(splitQty));
      const ratio = splitQty.div(parent.plannedQty);
      const { formatted: childNo } = await this.sequences.next(tx, ctx.companyId, 'work_order');

      await tx.workOrder.update({
        where: { id: parent.id },
        data: { plannedQty: remainQty, version: { increment: 1 } },
      });
      for (const m of parent.materials) {
        const childMatQty = r4(m.plannedQty.mul(ratio));
        await tx.workOrderMaterial.update({
          where: { id: m.id },
          data: { plannedQty: r4(m.plannedQty.sub(childMatQty)) },
        });
      }

      const child = await tx.workOrder.create({
        data: {
          companyId: ctx.companyId,
          branchId: parent.branchId,
          originBranchId: parent.originBranchId,
          customerId: parent.customerId,
          salesOrderId: parent.salesOrderId,
          workOrderNo: childNo,
          bomId: parent.bomId,
          finishedVariantId: parent.finishedVariantId,
          sourceWarehouseId: parent.sourceWarehouseId,
          destinationWarehouseId: parent.destinationWarehouseId,
          productConfiguration: parent.productConfiguration,
          selectedMaterialsJson: (parent.selectedMaterialsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          customDimensionsJson: (parent.customDimensionsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          specialInstructions: parent.specialInstructions,
          requiredDeliveryDate: parent.requiredDeliveryDate,
          priority: parent.priority,
          scheduledDate: dto.scheduledDate ? parseDate(dto.scheduledDate, 'scheduledDate') : parent.scheduledDate,
          parentWorkOrderId: parent.id,
          workflowTemplateId: parent.workflowTemplateId,
          approvalStatus: parent.approvalStatus,
          qrCode: `MO:${childNo}`,
          plannedQty: splitQty,
          status: parent.status,
          marginType: parent.marginType,
          marginValue: parent.marginValue,
          notes: dto.notes?.trim() || `Split from ${parent.workOrderNo}`,
          createdBy: ctx.userId,
          materials: {
            create: parent.materials.map((m) => ({
              companyId: ctx.companyId,
              componentVariantId: m.componentVariantId,
              materialGroupId: m.materialGroupId,
              plannedQty: r4(m.plannedQty.mul(ratio)),
            })),
          },
          statusHistory: {
            create: {
              companyId: ctx.companyId,
              fromStatus: null,
              toStatus: parent.status,
              changedBy: ctx.userId,
              comment: `Split (${splitQty.toFixed(2)}) from ${parent.workOrderNo}`,
            },
          },
        },
      });

      await this.instantiateStagesInTx(tx, ctx.companyId, child.id, splitQty, parent.workflowTemplateId);

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.order.split',
          entityType: 'work_order',
          entityId: parent.id,
          after: { parentNo: parent.workOrderNo, remainingQty: remainQty.toFixed(4), childNo, splitQty: splitQty.toFixed(4) },
        }),
      );

      return { parentId: parent.id, remainingQty: remainQty.toFixed(4), child };
    });
  }

  async getPlanningBoard(
    ctx: RequestContext,
    q: { from?: string; to?: string; branchId?: string; priority?: string; status?: string },
  ) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const today = new Date().toISOString().slice(0, 10);
      const where: Prisma.WorkOrderWhereInput = {
        companyId: ctx.companyId,
        ...branchScope(ctx),
        ...(q.branchId ? { OR: [{ originBranchId: q.branchId }, { branchId: q.branchId }] } : {}),
        ...(q.priority ? { priority: q.priority } : {}),
        ...(q.status ? { status: q.status } : { status: { notIn: ['cancelled'] } }),
        ...(q.from || q.to
          ? {
              scheduledDate: {
                ...(q.from ? { gte: parseDate(q.from, 'from') } : {}),
                ...(q.to ? { lte: parseDate(q.to, 'to') } : {}),
              },
            }
          : {}),
      };

      const [orders, capacities, branches, customers] = await Promise.all([
        tx.workOrder.findMany({
          where,
          include: {
            bom: { select: { id: true, code: true, name: true, setEquivalent: true } },
            materials: true,
            stages: { orderBy: { sequenceOrder: 'asc' } },
            assignments: true,
          },
          orderBy: [{ scheduledDate: 'asc' }, { requiredDeliveryDate: 'asc' }, { createdAt: 'desc' }],
          take: 250,
        }),
        tx.mfgCapacityCalendar.findMany({
          where: {
            companyId: ctx.companyId,
            ...(q.from ? { date: { gte: parseDate(q.from, 'from') } } : {}),
          },
          orderBy: { date: 'asc' },
        }),
        tx.branch.findMany({ where: { companyId: ctx.companyId }, select: { id: true, code: true, name: true } }),
        tx.crmCustomer.findMany({ where: { companyId: ctx.companyId }, select: { id: true, customerCode: true, name: true } }),
      ]);

      const branchMap = new Map(branches.map((b) => [b.id, b]));
      const customerMap = new Map(customers.map((c) => [c.id, c]));
      const variantIds = [
        ...new Set([
          ...orders.map((o) => o.finishedVariantId),
          ...orders.flatMap((o) => o.materials.map((m) => m.componentVariantId)),
        ]),
      ];
      const [vMap, stockBalances] = await Promise.all([
        loadVariantMetaMap(tx, ctx.companyId, variantIds),
        variantIds.length > 0
          ? tx.stockBalance.findMany({ where: { companyId: ctx.companyId, variantId: { in: variantIds } } })
          : [],
      ]);

      const availMap = new Map<string, Prisma.Decimal>();
      for (const sb of stockBalances) {
        const key = `${sb.warehouseId}:${sb.variantId}`;
        const avail = sb.qtyOnHand.sub(sb.qtyReserved);
        availMap.set(key, avail.lt(ZERO) ? ZERO : avail);
      }

      const items = orders.map((o) => {
        const fin = vMap.get(o.finishedVariantId);
        const brId = o.originBranchId ?? o.branchId;
        const br = brId ? branchMap.get(brId) ?? null : null;
        const cust = o.customerId ? customerMap.get(o.customerId) ?? null : null;

        let materialShortages = 0;
        if (!o.materialsIssued) {
          for (const m of o.materials) {
            const avail = availMap.get(`${o.sourceWarehouseId}:${m.componentVariantId}`) ?? ZERO;
            if (avail.lt(m.plannedQty)) materialShortages++;
          }
        }

        const dueStr = isoDate(o.requiredDeliveryDate);
        const isDelayed = Boolean(
          dueStr && dueStr < today && !['completed', 'ready_for_dispatch', 'dispatched', 'cancelled'].includes(o.status),
        );
        const completedStages = o.stages.filter((s) => s.status === 'completed').length;

        return {
          id: o.id,
          workOrderNo: o.workOrderNo,
          status: o.status,
          approvalStatus: o.approvalStatus,
          priority: o.priority,
          qrCode: o.qrCode ?? `MO:${o.workOrderNo}`,
          branch: br,
          customer: cust,
          salesOrderId: o.salesOrderId,
          productName: fin?.productName ?? '',
          sku: fin?.sku ?? '',
          productConfiguration: o.productConfiguration,
          bomCode: o.bom.code,
          setEquivalent: o.bom.setEquivalent.toFixed(4),
          plannedQty: o.plannedQty.toFixed(4),
          producedQty: o.producedQty.toFixed(4),
          scheduledDate: isoDate(o.scheduledDate),
          scheduledEndDate: isoDate(o.scheduledEndDate),
          requiredDeliveryDate: dueStr,
          isDelayed,
          materialShortages,
          materialsReady: o.materialsIssued || materialShortages === 0,
          totalStages: o.stages.length,
          completedStages,
          assignmentsCount: o.assignments.length,
          estimatedCost: o.totalManufacturingCost.toFixed(4),
          specialInstructions: o.specialInstructions,
        };
      });

      return {
        summary: {
          totalOrders: items.length,
          delayedCount: items.filter((i) => i.isDelayed).length,
          materialShortageCount: items.filter((i) => !i.materialsReady).length,
          unscheduledCount: items.filter((i) => !i.scheduledDate && !['completed', 'dispatched', 'cancelled'].includes(i.status)).length,
          inProgressCount: items.filter((i) => i.status === 'in_progress').length,
        },
        orders: items,
        capacities: capacities.map((c) => ({
          id: c.id,
          departmentId: c.departmentId,
          date: isoDate(c.date),
          maxSets: c.maxSets.toFixed(4),
          maxHours: c.maxHours.toFixed(4),
          notes: c.notes,
        })),
      };
    });
  }

  async upsertCapacity(ctx: RequestContext, meta: RequestMetadata, dto: UpsertCapacityInput) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const date = parseDate(dto.date, 'date');
      const existing = await tx.mfgCapacityCalendar.findFirst({
        where: { companyId: ctx.companyId, date, departmentId: dto.departmentId ?? null },
      });

      const saved = existing
        ? await tx.mfgCapacityCalendar.update({
            where: { id: existing.id },
            data: {
              maxSets: D(dto.maxSets),
              ...(dto.maxHours ? { maxHours: D(dto.maxHours) } : {}),
              notes: dto.notes?.trim() || null,
            },
          })
        : await tx.mfgCapacityCalendar.create({
            data: {
              companyId: ctx.companyId,
              departmentId: dto.departmentId ?? null,
              date,
              maxSets: D(dto.maxSets),
              maxHours: D(dto.maxHours ?? '80'),
              notes: dto.notes?.trim() || null,
            },
          });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.planning.capacity_updated',
          entityType: 'mfg_capacity_calendar',
          entityId: saved.id,
          after: { date: dto.date, maxSets: dto.maxSets },
        }),
      );

      return saved;
    });
  }

  // =========================================================================
  // Helper: Instantiate WorkOrderStage DAG from Workflow Template
  // =========================================================================

  async instantiateStagesInTx(
    tx: Tx,
    companyId: string,
    workOrderId: string,
    plannedQty: Prisma.Decimal,
    templateId?: string | null,
  ) {
    const tpl = templateId
      ? await tx.mfgWorkflowTemplate.findFirst({
          where: { id: templateId, companyId },
          include: { stages: { include: { stage: true }, orderBy: { sequenceOrder: 'asc' } } },
        })
      : await tx.mfgWorkflowTemplate.findFirst({
          where: { companyId, isDefault: true, isActive: true },
          include: { stages: { include: { stage: true }, orderBy: { sequenceOrder: 'asc' } } },
        });

    if (!tpl || tpl.stages.length === 0) return;

    for (const ts of tpl.stages) {
      const deps = Array.isArray(ts.dependsOnStageIdsJson) ? (ts.dependsOnStageIdsJson as string[]) : [];
      await tx.workOrderStage.create({
        data: {
          companyId,
          workOrderId,
          stageId: ts.stageId,
          departmentId: ts.stage.departmentId,
          sequenceOrder: ts.sequenceOrder,
          dependsOnIdsJson: deps as Prisma.InputJsonValue,
          status: deps.length === 0 ? 'ready' : 'pending',
          targetQty: r4(plannedQty.mul(ts.targetQtyMultiplier)),
        },
      });
    }
  }
}
