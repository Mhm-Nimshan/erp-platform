import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { WorkflowOutcome } from '../workflows/workflow.registry';
import { WorkflowsService } from '../workflows/workflows.service';
import {
  AwardRfqDto,
  CreateRequisitionDto,
  CreateRfqDto,
  ListRequisitionsDto,
  ListRfqsDto,
  RecordQuotationDto,
  RequisitionActionDto,
  RequisitionLineDto,
  RfqActionDto,
  UpdateRequisitionDto,
  UpdateRfqDto,
} from './dto/requisition.dto';
import { computeRequisitionTotal, D, fmtMoney, fmtQty, rankQuotations, ZERO } from './procurement.logic';
import {
  assertBranch,
  branchScope,
  invalid,
  isBranchInScope,
  isoDate,
  loadActiveSupplier,
  parseDate,
  REQUISITION_ENTITY,
  Tx,
  validateActiveVariants,
} from './procurement.shared';

const reqInclude = {
  lines: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.PurchaseRequisitionInclude;

type RequisitionRow = Prisma.PurchaseRequisitionGetPayload<{ include: typeof reqInclude }>;

function requisitionView(r: RequisitionRow) {
  return {
    id: r.id,
    reqNo: r.reqNo,
    branchId: r.branchId,
    requestedBy: r.requestedBy,
    neededBy: isoDate(r.neededBy),
    justification: r.justification,
    status: r.status,
    workflowInstanceId: r.workflowInstanceId,
    estimatedTotal: fmtMoney(r.estimatedTotal),
    version: r.version,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    lines: r.lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      description: l.description,
      qty: fmtQty(l.qty),
      estimatedUnitCost: fmtMoney(l.estimatedUnitCost),
    })),
  };
}

const rfqInclude = {
  quotations: {
    orderBy: { createdAt: 'asc' as const },
    include: { supplier: { select: { id: true, supplierNo: true, name: true } } },
  },
} satisfies Prisma.RfqInclude;

type RfqRow = Prisma.RfqGetPayload<{ include: typeof rfqInclude }>;
type QuotationRow = RfqRow['quotations'][number];

function quotationView(q: QuotationRow) {
  return {
    id: q.id,
    rfqId: q.rfqId,
    supplierId: q.supplierId,
    supplier: q.supplier,
    quoteRef: q.quoteRef,
    currency: q.currency,
    totalAmount: fmtMoney(q.totalAmount),
    leadTimeDays: q.leadTimeDays,
    validUntil: isoDate(q.validUntil),
    lines: q.lines,
    isSelected: q.isSelected,
    createdAt: q.createdAt,
  };
}

function rfqView(r: RfqRow) {
  return {
    id: r.id,
    rfqNo: r.rfqNo,
    requisitionId: r.requisitionId,
    title: r.title,
    dueDate: isoDate(r.dueDate),
    status: r.status,
    items: r.items,
    version: r.version,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    quotations: r.quotations.map(quotationView),
  };
}

@Injectable()
export class RequisitionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly workflows: WorkflowsService,
  ) {}

  // ================================================================ Purchase Requisitions

  private async validateReqLines(tx: Tx, companyId: string, lines: RequisitionLineDto[]): Promise<Prisma.Decimal> {
    for (const [i, l] of lines.entries()) {
      if (D(l.qty).lte(0)) throw invalid(`lines.${i}.qty`, 'qty must be positive');
      if (l.estimatedUnitCost !== undefined && D(l.estimatedUnitCost).lt(0)) {
        throw invalid(`lines.${i}.estimatedUnitCost`, 'estimatedUnitCost cannot be negative');
      }
    }
    await validateActiveVariants(
      tx,
      companyId,
      lines.map((l) => l.variantId),
    );
    return computeRequisitionTotal(lines);
  }

  async listRequisitions(ctx: RequestContext, q: ListRequisitionsDto) {
    const where: Prisma.PurchaseRequisitionWhereInput = {
      companyId: ctx.companyId,
      ...branchScope(ctx),
      ...(q.status ? { status: q.status } : {}),
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.requestedBy ? { requestedBy: q.requestedBy } : {}),
      ...(q.q
        ? {
            OR: [
              { reqNo: { contains: q.q, mode: 'insensitive' } },
              { justification: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['reqNo', 'status', 'neededBy', 'estimatedTotal', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.purchaseRequisition.findMany({ where, include: reqInclude, orderBy, ...pageArgs(q) }),
        tx.purchaseRequisition.count({ where }),
      ]);
      return toPage(rows.map(requisitionView), total, q);
    });
  }

  async getRequisition(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const r = await tx.purchaseRequisition.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: reqInclude,
      });
      if (!r) throw notFound('Purchase requisition');
      return requisitionView(r);
    });
  }

  async createRequisition(ctx: RequestContext, meta: RequestMetadata, dto: CreateRequisitionDto) {
    const neededBy = dto.neededBy ? parseDate(dto.neededBy, 'neededBy') : null;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await assertBranch(tx, ctx, dto.branchId);
      const estimatedTotal = await this.validateReqLines(tx, ctx.companyId, dto.lines);
      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'purchase_requisition');

      const created = await tx.purchaseRequisition.create({
        data: {
          companyId: ctx.companyId,
          branchId: dto.branchId ?? null,
          reqNo: formatted,
          requestedBy: ctx.userId,
          neededBy,
          justification: dto.justification?.trim() || null,
          status: 'draft',
          estimatedTotal,
          lines: {
            create: dto.lines.map((l) => ({
              companyId: ctx.companyId,
              variantId: l.variantId,
              description: l.description?.trim() || null,
              qty: D(l.qty),
              estimatedUnitCost: l.estimatedUnitCost !== undefined ? D(l.estimatedUnitCost) : ZERO,
            })),
          },
        },
        include: reqInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'create_requisition',
          entityType: 'purchase_requisition',
          entityId: created.id,
          after: {
            reqNo: created.reqNo,
            branchId: created.branchId,
            estimatedTotal: fmtMoney(estimatedTotal),
            lineCount: dto.lines.length,
          },
        }),
      );
      return requisitionView(created);
    });
  }

  async updateRequisition(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateRequisitionDto) {
    const neededBy =
      dto.neededBy === undefined ? undefined : dto.neededBy === null ? null : parseDate(dto.neededBy, 'neededBy');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_requisitions WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const existing = await tx.purchaseRequisition.findFirst({
        where: { id, companyId: ctx.companyId },
        include: reqInclude,
      });
      if (!existing || !isBranchInScope(ctx, existing.branchId)) throw notFound('Purchase requisition');
      if (existing.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft requisitions can be edited (current: ${existing.status})`,
          409,
        );
      }
      if (existing.version !== dto.version) throw versionMismatch();

      let estimatedTotal = existing.estimatedTotal;
      if (dto.lines) {
        estimatedTotal = await this.validateReqLines(tx, ctx.companyId, dto.lines);
        await tx.purchaseRequisitionLine.deleteMany({ where: { requisitionId: id } });
        await tx.purchaseRequisitionLine.createMany({
          data: dto.lines.map((l) => ({
            companyId: ctx.companyId,
            requisitionId: id,
            variantId: l.variantId,
            description: l.description?.trim() || null,
            qty: D(l.qty),
            estimatedUnitCost: l.estimatedUnitCost !== undefined ? D(l.estimatedUnitCost) : ZERO,
          })),
        });
      }

      const updated = await tx.purchaseRequisition.update({
        where: { id },
        data: {
          ...(neededBy !== undefined ? { neededBy } : {}),
          ...(dto.justification !== undefined ? { justification: dto.justification?.trim() || null } : {}),
          estimatedTotal,
          version: { increment: 1 },
        },
        include: reqInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'update_requisition',
          entityType: 'purchase_requisition',
          entityId: id,
          after: {
            reqNo: updated.reqNo,
            estimatedTotal: fmtMoney(updated.estimatedTotal),
            lineCount: updated.lines.length,
          },
        }),
      );
      return requisitionView(updated);
    });
  }

  /**
   * Submits a draft requisition for approval (Integration I12).
   * - If an active workflow definition exists for `purchase_requisition`, submits into the workflow engine.
   * - Otherwise, if caller has `procurement.requisitions.approve`, approves immediately; else sets `pending_approval`.
   */
  async submitRequisition(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RequisitionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_requisitions WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const req = await tx.purchaseRequisition.findFirst({
        where: { id, companyId: ctx.companyId },
        include: reqInclude,
      });
      if (!req || !isBranchInScope(ctx, req.branchId)) throw notFound('Purchase requisition');
      if (dto.version !== undefined && req.version !== dto.version) throw versionMismatch();
      if (req.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft requisitions can be submitted (current: ${req.status})`,
          409,
        );
      }

      const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, REQUISITION_ENTITY);
      if (hasWorkflow) {
        await tx.purchaseRequisition.update({
          where: { id },
          data: { status: 'pending_approval', version: { increment: 1 } },
        });
        const inst = await this.workflows.submit(
          tx,
          { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId },
          {
            companyId: ctx.companyId,
            entityType: REQUISITION_ENTITY,
            entityId: req.id,
            entityLabel: `Purchase requisition ${req.reqNo} (${fmtMoney(req.estimatedTotal)})`,
            context: {
              reqNo: req.reqNo,
              branchId: req.branchId,
              estimatedTotal: fmtMoney(req.estimatedTotal),
              amount: fmtMoney(req.estimatedTotal),
              lineCount: req.lines.length,
            },
          },
        );
        // Save workflowInstanceId without overwriting status in case all steps were skipped and auto-approved
        await tx.purchaseRequisition.update({ where: { id }, data: { workflowInstanceId: inst.id } });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'procurement',
            action: 'submit_requisition',
            entityType: 'purchase_requisition',
            entityId: id,
            before: { status: 'draft' },
            after: { status: 'pending_approval', workflowInstanceId: inst.id },
          }),
        );
      } else if (ctx.permissions.has('procurement.requisitions.approve')) {
        await tx.purchaseRequisition.update({
          where: { id },
          data: { status: 'approved', version: { increment: 1 } },
        });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'procurement',
            action: 'approve_requisition',
            entityType: 'purchase_requisition',
            entityId: id,
            before: { status: 'draft' },
            after: { status: 'approved', direct: true },
          }),
        );
      } else {
        await tx.purchaseRequisition.update({
          where: { id },
          data: { status: 'pending_approval', version: { increment: 1 } },
        });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'procurement',
            action: 'submit_requisition',
            entityType: 'purchase_requisition',
            entityId: id,
            before: { status: 'draft' },
            after: { status: 'pending_approval' },
          }),
        );
      }

      const fresh = await tx.purchaseRequisition.findUniqueOrThrow({ where: { id }, include: reqInclude });
      return requisitionView(fresh);
    });
  }

  /** Direct approval when no workflow is attached (requires `procurement.requisitions.approve`). */
  async approveRequisition(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RequisitionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_requisitions WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const req = await tx.purchaseRequisition.findFirst({
        where: { id, companyId: ctx.companyId },
        include: reqInclude,
      });
      if (!req || !isBranchInScope(ctx, req.branchId)) throw notFound('Purchase requisition');
      if (dto.version !== undefined && req.version !== dto.version) throw versionMismatch();
      if (req.workflowInstanceId) {
        throw new BusinessRuleException(
          'WORKFLOW_REQUIRED',
          'This requisition is governed by a workflow; approve it from the workflow inbox',
          409,
        );
      }
      if (req.status === 'draft' && (await this.workflows.hasActiveDefinition(tx, ctx.companyId, REQUISITION_ENTITY))) {
        throw new BusinessRuleException(
          'WORKFLOW_REQUIRED',
          'An approval workflow is active; submit this requisition for approval',
          409,
        );
      }
      if (req.status !== 'draft' && req.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot approve a ${req.status} requisition`, 409);
      }

      const updated = await tx.purchaseRequisition.update({
        where: { id },
        data: { status: 'approved', version: { increment: 1 } },
        include: reqInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'approve_requisition',
          entityType: 'purchase_requisition',
          entityId: id,
          before: { status: req.status },
          after: { status: 'approved', comment: dto.comment ?? null },
        }),
      );
      return requisitionView(updated);
    });
  }

  async rejectRequisition(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RequisitionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_requisitions WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const req = await tx.purchaseRequisition.findFirst({
        where: { id, companyId: ctx.companyId },
        include: reqInclude,
      });
      if (!req || !isBranchInScope(ctx, req.branchId)) throw notFound('Purchase requisition');
      if (dto.version !== undefined && req.version !== dto.version) throw versionMismatch();
      if (req.workflowInstanceId) {
        throw new BusinessRuleException(
          'WORKFLOW_REQUIRED',
          'This requisition is governed by a workflow; reject it from the workflow inbox',
          409,
        );
      }
      if (req.status !== 'draft' && req.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot reject a ${req.status} requisition`, 409);
      }

      const updated = await tx.purchaseRequisition.update({
        where: { id },
        data: { status: 'rejected', version: { increment: 1 } },
        include: reqInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'reject_requisition',
          entityType: 'purchase_requisition',
          entityId: id,
          before: { status: req.status },
          after: { status: 'rejected', comment: dto.comment ?? null },
        }),
      );
      return requisitionView(updated);
    });
  }

  async cancelRequisition(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RequisitionActionDto) {
    const found = await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const req = await tx.purchaseRequisition.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, branchId: true, status: true, workflowInstanceId: true, version: true },
      });
      if (!req || !isBranchInScope(ctx, req.branchId)) throw notFound('Purchase requisition');
      return req;
    });

    if (dto.version !== undefined && found.version !== dto.version) throw versionMismatch();

    if (found.status === 'pending_approval' && found.workflowInstanceId) {
      await this.workflows.cancel(ctx, meta, found.workflowInstanceId, { comment: dto.comment });
      return this.getRequisition(ctx, id);
    }

    if (found.status !== 'draft' && found.status !== 'pending_approval') {
      throw new BusinessRuleException('INVALID_STATE', `Cannot cancel a ${found.status} requisition`, 409);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_requisitions WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const req = await tx.purchaseRequisition.findFirstOrThrow({ where: { id, companyId: ctx.companyId } });
      if (req.status !== 'draft' && req.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot cancel a ${req.status} requisition`, 409);
      }
      const updated = await tx.purchaseRequisition.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: reqInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'cancel_requisition',
          entityType: 'purchase_requisition',
          entityId: id,
          before: { status: req.status },
          after: { status: 'cancelled', comment: dto.comment ?? null },
        }),
      );
      return requisitionView(updated);
    });
  }

  // Workflow hooks for `purchase_requisition`

  onRequisitionWorkflowApproved = async (tx: Tx, o: WorkflowOutcome) => {
    const res = await tx.purchaseRequisition.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'approved', version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: o.requesterId,
        module: 'procurement',
        action: 'workflow_approve_requisition',
        entityType: 'purchase_requisition',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'approved', workflowInstanceId: o.instanceId },
      });
    }
  };

  onRequisitionWorkflowRejected = async (tx: Tx, o: WorkflowOutcome) => {
    const res = await tx.purchaseRequisition.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'rejected', version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: o.requesterId,
        module: 'procurement',
        action: 'workflow_reject_requisition',
        entityType: 'purchase_requisition',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'rejected', workflowInstanceId: o.instanceId },
      });
    }
  };

  onRequisitionWorkflowCancelled = async (tx: Tx, o: WorkflowOutcome) => {
    const res = await tx.purchaseRequisition.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'cancelled', version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: o.requesterId,
        module: 'procurement',
        action: 'workflow_cancel_requisition',
        entityType: 'purchase_requisition',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'cancelled', workflowInstanceId: o.instanceId },
      });
    }
  };

  // ================================================================ RFQs & Supplier Quotations

  async listRfqs(ctx: RequestContext, q: ListRfqsDto) {
    const where: Prisma.RfqWhereInput = {
      companyId: ctx.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.requisitionId ? { requisitionId: q.requisitionId } : {}),
      ...(q.q
        ? {
            OR: [
              { rfqNo: { contains: q.q, mode: 'insensitive' } },
              { title: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['rfqNo', 'title', 'status', 'dueDate', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.rfq.findMany({ where, include: rfqInclude, orderBy, ...pageArgs(q) }),
        tx.rfq.count({ where }),
      ]);
      return toPage(rows.map(rfqView), total, q);
    });
  }

  async getRfq(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const r = await tx.rfq.findFirst({ where: { id, companyId: ctx.companyId }, include: rfqInclude });
      if (!r) throw notFound('RFQ');
      return rfqView(r);
    });
  }

  async createRfq(ctx: RequestContext, meta: RequestMetadata, dto: CreateRfqDto) {
    const dueDate = dto.dueDate ? parseDate(dto.dueDate, 'dueDate') : null;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      let items: { variantId: string; description: string | null; qty: string }[] = [];

      if (dto.requisitionId) {
        const req = await tx.purchaseRequisition.findFirst({
          where: { id: dto.requisitionId, companyId: ctx.companyId },
          include: reqInclude,
        });
        if (!req || !isBranchInScope(ctx, req.branchId)) {
          throw new BusinessRuleException('REQUISITION_NOT_FOUND', 'Purchase requisition not found', 422);
        }
        if (req.status !== 'approved') {
          throw new BusinessRuleException(
            'REQUISITION_NOT_APPROVED',
            `Purchase requisition "${req.reqNo}" must be approved before creating an RFQ (current: ${req.status})`,
            409,
          );
        }
        if (!dto.items || dto.items.length === 0) {
          items = req.lines.map((l) => ({
            variantId: l.variantId,
            description: l.description,
            qty: fmtQty(l.qty),
          }));
        }
      }

      if (dto.items && dto.items.length > 0) {
        for (const [i, item] of dto.items.entries()) {
          if (D(item.qty).lte(0)) throw invalid(`items.${i}.qty`, 'qty must be positive');
        }
        await validateActiveVariants(
          tx,
          ctx.companyId,
          dto.items.map((i) => i.variantId),
        );
        items = dto.items.map((i) => ({
          variantId: i.variantId,
          description: i.description?.trim() || null,
          qty: fmtQty(i.qty),
        }));
      }

      if (items.length === 0) {
        throw invalid('items', 'items are required when requisitionId is not supplied');
      }

      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'rfq');
      const created = await tx.rfq.create({
        data: {
          companyId: ctx.companyId,
          rfqNo: formatted,
          requisitionId: dto.requisitionId ?? null,
          title: dto.title.trim(),
          dueDate,
          status: 'open',
          items: items as unknown as Prisma.InputJsonValue,
          createdBy: ctx.userId,
        },
        include: rfqInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'create_rfq',
          entityType: 'rfq',
          entityId: created.id,
          after: { rfqNo: created.rfqNo, title: created.title, itemCount: items.length },
        }),
      );
      return rfqView(created);
    });
  }

  async updateRfq(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateRfqDto) {
    const dueDate =
      dto.dueDate === undefined ? undefined : dto.dueDate === null ? null : parseDate(dto.dueDate, 'dueDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM rfqs WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const existing = await tx.rfq.findFirst({ where: { id, companyId: ctx.companyId }, include: rfqInclude });
      if (!existing) throw notFound('RFQ');
      if (existing.status !== 'open') {
        throw new BusinessRuleException('INVALID_STATE', `Only open RFQs can be edited (current: ${existing.status})`, 409);
      }
      if (existing.version !== dto.version) throw versionMismatch();

      let nextItems: Prisma.InputJsonValue | undefined;
      if (dto.items) {
        for (const [i, item] of dto.items.entries()) {
          if (D(item.qty).lte(0)) throw invalid(`items.${i}.qty`, 'qty must be positive');
        }
        await validateActiveVariants(
          tx,
          ctx.companyId,
          dto.items.map((i) => i.variantId),
        );
        nextItems = dto.items.map((i) => ({
          variantId: i.variantId,
          description: i.description?.trim() || null,
          qty: fmtQty(i.qty),
        })) as unknown as Prisma.InputJsonValue;
      }

      const updated = await tx.rfq.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dueDate !== undefined ? { dueDate } : {}),
          ...(nextItems !== undefined ? { items: nextItems } : {}),
          version: { increment: 1 },
        },
        include: rfqInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'update_rfq',
          entityType: 'rfq',
          entityId: id,
          after: { rfqNo: updated.rfqNo, title: updated.title },
        }),
      );
      return rfqView(updated);
    });
  }

  async closeRfq(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RfqActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM rfqs WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const existing = await tx.rfq.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('RFQ');
      if (dto.version !== undefined && existing.version !== dto.version) throw versionMismatch();
      if (existing.status !== 'open') {
        throw new BusinessRuleException('INVALID_STATE', `Only open RFQs can be closed (current: ${existing.status})`, 409);
      }
      const updated = await tx.rfq.update({
        where: { id },
        data: { status: 'closed', version: { increment: 1 } },
        include: rfqInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'close_rfq',
          entityType: 'rfq',
          entityId: id,
          before: { status: 'open' },
          after: { status: 'closed' },
        }),
      );
      return rfqView(updated);
    });
  }

  async cancelRfq(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RfqActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM rfqs WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const existing = await tx.rfq.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('RFQ');
      if (dto.version !== undefined && existing.version !== dto.version) throw versionMismatch();
      if (existing.status === 'awarded' || existing.status === 'cancelled') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot cancel a ${existing.status} RFQ`, 409);
      }
      const updated = await tx.rfq.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: rfqInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'cancel_rfq',
          entityType: 'rfq',
          entityId: id,
          before: { status: existing.status },
          after: { status: 'cancelled', comment: dto.comment ?? null },
        }),
      );
      return rfqView(updated);
    });
  }

  async recordQuotation(ctx: RequestContext, meta: RequestMetadata, rfqId: string, dto: RecordQuotationDto) {
    const validUntil = dto.validUntil ? parseDate(dto.validUntil, 'validUntil') : null;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM rfqs WHERE id = ${rfqId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const rfq = await tx.rfq.findFirst({ where: { id: rfqId, companyId: ctx.companyId } });
      if (!rfq) throw notFound('RFQ');
      if (rfq.status !== 'open') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Quotations can only be recorded on open RFQs (current: ${rfq.status})`,
          409,
        );
      }

      await loadActiveSupplier(tx, ctx.companyId, dto.supplierId);

      const dup = await tx.supplierQuotation.findFirst({
        where: { rfqId, supplierId: dto.supplierId, companyId: ctx.companyId },
        select: { id: true },
      });
      if (dup) {
        throw new BusinessRuleException(
          'DUPLICATE_QUOTATION',
          'A quotation from this supplier already exists for this RFQ',
          409,
        );
      }

      let computedTotal = ZERO;
      for (const [i, l] of dto.lines.entries()) {
        const qty = D(l.qty);
        const unitCost = D(l.unitCost);
        if (qty.lte(0)) throw invalid(`lines.${i}.qty`, 'qty must be positive');
        if (unitCost.lt(0)) throw invalid(`lines.${i}.unitCost`, 'unitCost cannot be negative');
        computedTotal = computedTotal.plus(qty.mul(unitCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP));
      }
      await validateActiveVariants(
        tx,
        ctx.companyId,
        dto.lines.map((l) => l.variantId),
      );

      const totalAmount = dto.totalAmount !== undefined ? D(dto.totalAmount) : computedTotal;
      if (totalAmount.lt(0)) throw invalid('totalAmount', 'totalAmount cannot be negative');

      const serializedLines = dto.lines.map((l) => ({
        variantId: l.variantId,
        description: l.description?.trim() || null,
        qty: fmtQty(l.qty),
        unitCost: fmtMoney(l.unitCost),
        lineTotal: fmtMoney(D(l.qty).mul(D(l.unitCost))),
      }));

      const created = await tx.supplierQuotation.create({
        data: {
          companyId: ctx.companyId,
          rfqId,
          supplierId: dto.supplierId,
          quoteRef: dto.quoteRef?.trim() || null,
          currency: dto.currency,
          totalAmount,
          leadTimeDays: dto.leadTimeDays ?? null,
          validUntil,
          lines: serializedLines as unknown as Prisma.InputJsonValue,
          isSelected: false,
        },
        include: { supplier: { select: { id: true, supplierNo: true, name: true } } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'record_quotation',
          entityType: 'rfq',
          entityId: rfqId,
          after: {
            quotationId: created.id,
            supplierId: dto.supplierId,
            currency: dto.currency,
            totalAmount: fmtMoney(totalAmount),
            leadTimeDays: dto.leadTimeDays ?? null,
          },
        }),
      );
      return quotationView(created);
    });
  }

  async compareQuotations(ctx: RequestContext, rfqId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const rfq = await tx.rfq.findFirst({ where: { id: rfqId, companyId: ctx.companyId }, include: rfqInclude });
      if (!rfq) throw notFound('RFQ');

      const comparison = rankQuotations(
        rfq.quotations.map((q) => ({
          id: q.id,
          supplierId: q.supplierId,
          supplierName: q.supplier.name,
          quoteRef: q.quoteRef,
          currency: q.currency,
          totalAmount: q.totalAmount,
          leadTimeDays: q.leadTimeDays,
          validUntil: isoDate(q.validUntil),
          isSelected: q.isSelected,
        })),
      );

      return {
        rfqId: rfq.id,
        rfqNo: rfq.rfqNo,
        title: rfq.title,
        status: rfq.status,
        ...comparison,
      };
    });
  }

  async awardRfq(ctx: RequestContext, meta: RequestMetadata, rfqId: string, dto: AwardRfqDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM rfqs WHERE id = ${rfqId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const rfq = await tx.rfq.findFirst({ where: { id: rfqId, companyId: ctx.companyId }, include: rfqInclude });
      if (!rfq) throw notFound('RFQ');
      if (dto.version !== undefined && rfq.version !== dto.version) throw versionMismatch();
      if (rfq.status !== 'open' && rfq.status !== 'closed') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only open or closed RFQs can be awarded (current: ${rfq.status})`,
          409,
        );
      }

      const winner = rfq.quotations.find((q) => q.id === dto.quotationId);
      if (!winner) {
        throw new BusinessRuleException('QUOTATION_NOT_FOUND', 'Quotation does not belong to this RFQ', 422);
      }

      await tx.supplierQuotation.updateMany({
        where: { rfqId, companyId: ctx.companyId },
        data: { isSelected: false },
      });
      await tx.supplierQuotation.update({
        where: { id: winner.id },
        data: { isSelected: true },
      });
      const updated = await tx.rfq.update({
        where: { id: rfqId },
        data: { status: 'awarded', version: { increment: 1 } },
        include: rfqInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'award_rfq',
          entityType: 'rfq',
          entityId: rfqId,
          before: { status: rfq.status },
          after: {
            status: 'awarded',
            quotationId: winner.id,
            supplierId: winner.supplierId,
            totalAmount: fmtMoney(winner.totalAmount),
          },
        }),
      );
      return rfqView(updated);
    });
  }
}
