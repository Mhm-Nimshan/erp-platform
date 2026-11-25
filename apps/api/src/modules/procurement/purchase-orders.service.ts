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
  CreatePurchaseOrderDto,
  ListPurchaseOrdersDto,
  PurchaseOrderActionDto,
  PurchaseOrderLineDto,
  RevisePurchaseOrderDto,
  UpdatePurchaseOrderDto,
} from './dto/purchase-order.dto';
import { computeDocumentTotals, D, fmtMoney, fmtQty, fmtRate } from './procurement.logic';
import {
  assertBranch,
  branchScope,
  companyToday,
  invalid,
  isBranchInScope,
  isoDate,
  loadActiveSupplier,
  loadActiveWarehouse,
  parseDate,
  PURCHASE_ORDER_ENTITY,
  Tx,
  validateActiveVariants,
} from './procurement.shared';

const poInclude = {
  supplier: { select: { id: true, supplierNo: true, name: true, currency: true } },
  lines: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.PurchaseOrderInclude;

type PoRow = Prisma.PurchaseOrderGetPayload<{ include: typeof poInclude }>;

interface StoredQuotationLine {
  variantId?: string;
  description?: string | null;
  qty?: string;
  unitCost?: string;
}

function poView(po: PoRow) {
  return {
    id: po.id,
    poNo: po.poNo,
    revision: po.revision,
    branchId: po.branchId,
    supplierId: po.supplierId,
    supplier: po.supplier,
    warehouseId: po.warehouseId,
    requisitionId: po.requisitionId,
    orderDate: isoDate(po.orderDate),
    expectedDate: isoDate(po.expectedDate),
    currency: po.currency,
    subtotal: fmtMoney(po.subtotal),
    taxAmount: fmtMoney(po.taxAmount),
    totalAmount: fmtMoney(po.totalAmount),
    status: po.status,
    workflowInstanceId: po.workflowInstanceId,
    notes: po.notes,
    version: po.version,
    createdBy: po.createdBy,
    createdAt: po.createdAt,
    updatedAt: po.updatedAt,
    lines: po.lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      description: l.description,
      qtyOrdered: fmtQty(l.qtyOrdered),
      qtyReceived: fmtQty(l.qtyReceived),
      qtyInvoiced: fmtQty(l.qtyInvoiced),
      unitCost: fmtMoney(l.unitCost),
      taxRate: fmtRate(l.taxRate),
      lineTotal: fmtMoney(l.lineTotal),
    })),
  };
}

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly workflows: WorkflowsService,
  ) {}

  /** Exported in-tx lookup helper for other modules. */
  async findByIdInTx(tx: Tx, companyId: string, id: string) {
    const po = await tx.purchaseOrder.findFirst({ where: { id, companyId }, include: poInclude });
    return po ? poView(po) : null;
  }

  private async validateAndComputeLines(tx: Tx, companyId: string, lines: PurchaseOrderLineDto[]) {
    for (const [i, l] of lines.entries()) {
      if (D(l.qtyOrdered).lte(0)) throw invalid(`lines.${i}.qtyOrdered`, 'qtyOrdered must be positive');
      if (D(l.unitCost).lt(0)) throw invalid(`lines.${i}.unitCost`, 'unitCost cannot be negative');
      if (l.taxRate !== undefined && (D(l.taxRate).lt(0) || D(l.taxRate).gt(100))) {
        throw invalid(`lines.${i}.taxRate`, 'taxRate must be between 0 and 100');
      }
    }
    await validateActiveVariants(
      tx,
      companyId,
      lines.map((l) => l.variantId),
    );
    return computeDocumentTotals(
      lines.map((l) => ({ qty: l.qtyOrdered, unitCost: l.unitCost, taxRate: l.taxRate })),
    );
  }

  async list(ctx: RequestContext, q: ListPurchaseOrdersDto) {
    const where: Prisma.PurchaseOrderWhereInput = {
      companyId: ctx.companyId,
      ...branchScope(ctx),
      ...(q.status ? { status: q.status } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.requisitionId ? { requisitionId: q.requisitionId } : {}),
      ...(q.q
        ? {
            OR: [
              { poNo: { contains: q.q, mode: 'insensitive' } },
              { notes: { contains: q.q, mode: 'insensitive' } },
              { supplier: { name: { contains: q.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['poNo', 'orderDate', 'expectedDate', 'status', 'totalAmount', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.purchaseOrder.findMany({ where, include: poInclude, orderBy, ...pageArgs(q) }),
        tx.purchaseOrder.count({ where }),
      ]);
      return toPage(rows.map(poView), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const po = await tx.purchaseOrder.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: poInclude,
      });
      if (!po) throw notFound('Purchase order');
      return poView(po);
    });
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreatePurchaseOrderDto) {
    const expectedDate = dto.expectedDate ? parseDate(dto.expectedDate, 'expectedDate') : null;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wh = await loadActiveWarehouse(tx, ctx, dto.warehouseId);
      const effectiveBranchId = dto.branchId ?? wh.branchId ?? null;
      await assertBranch(tx, ctx, effectiveBranchId);

      let supplierId = dto.supplierId;
      let requisitionId = dto.requisitionId ?? null;
      let currency = dto.currency;
      let lineInputs: PurchaseOrderLineDto[] = dto.lines ? [...dto.lines] : [];

      // Optional: populate from awarded RFQ
      if (dto.rfqId) {
        const rfq = await tx.rfq.findFirst({
          where: { id: dto.rfqId, companyId: ctx.companyId },
          include: { quotations: { where: { isSelected: true } } },
        });
        if (!rfq) throw new BusinessRuleException('RFQ_NOT_FOUND', 'RFQ not found', 422);
        if (rfq.status !== 'awarded' || rfq.quotations.length === 0) {
          throw new BusinessRuleException('RFQ_NOT_AWARDED', `RFQ "${rfq.rfqNo}" has not been awarded`, 409);
        }
        const winner = rfq.quotations[0]!;
        if (!supplierId) supplierId = winner.supplierId;
        if (!currency) currency = winner.currency;
        if (!requisitionId && rfq.requisitionId) requisitionId = rfq.requisitionId;
        if (lineInputs.length === 0 && Array.isArray(winner.lines)) {
          const rawLines = winner.lines as unknown as StoredQuotationLine[];
          lineInputs = rawLines
            .filter((l): l is Required<Pick<StoredQuotationLine, 'variantId' | 'qty' | 'unitCost'>> & StoredQuotationLine =>
              Boolean(l.variantId && l.qty && l.unitCost !== undefined),
            )
            .map((l) => ({
              variantId: l.variantId,
              description: l.description ?? undefined,
              qtyOrdered: l.qty,
              unitCost: l.unitCost,
            }));
        }
      }

      // Optional: validate & link approved requisition
      if (requisitionId) {
        const req = await tx.purchaseRequisition.findFirst({
          where: { id: requisitionId, companyId: ctx.companyId },
          include: { lines: true },
        });
        if (!req || !isBranchInScope(ctx, req.branchId)) {
          throw new BusinessRuleException('REQUISITION_NOT_FOUND', 'Purchase requisition not found', 422);
        }
        if (req.status !== 'approved') {
          throw new BusinessRuleException(
            'REQUISITION_NOT_APPROVED',
            `Purchase requisition "${req.reqNo}" must be approved before creating a PO (current: ${req.status})`,
            409,
          );
        }
        if (lineInputs.length === 0) {
          lineInputs = req.lines.map((l) => ({
            variantId: l.variantId,
            description: l.description ?? undefined,
            qtyOrdered: fmtQty(l.qty),
            unitCost: fmtMoney(l.estimatedUnitCost),
          }));
        }
      }

      if (!supplierId) throw invalid('supplierId', 'supplierId is required when not derived from an awarded RFQ');
      if (lineInputs.length === 0) throw invalid('lines', 'at least one PO line is required');

      const supplier = await loadActiveSupplier(tx, ctx.companyId, supplierId);
      const effectiveCurrency = currency ?? supplier.currency;
      const orderDate = dto.orderDate
        ? parseDate(dto.orderDate, 'orderDate')
        : parseDate(await companyToday(tx, ctx.companyId), 'orderDate');

      if (expectedDate && expectedDate < orderDate) {
        throw invalid('expectedDate', 'expectedDate cannot be earlier than orderDate');
      }

      const totals = await this.validateAndComputeLines(tx, ctx.companyId, lineInputs);
      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'purchase_order');

      const created = await tx.purchaseOrder.create({
        data: {
          companyId: ctx.companyId,
          branchId: effectiveBranchId,
          poNo: formatted,
          revision: 1,
          supplierId: supplier.id,
          warehouseId: wh.id,
          requisitionId,
          orderDate,
          expectedDate,
          currency: effectiveCurrency,
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          status: 'draft',
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          lines: {
            create: lineInputs.map((l, idx) => {
              const calc = totals.lines[idx]!;
              return {
                companyId: ctx.companyId,
                variantId: l.variantId,
                description: l.description?.trim() || null,
                qtyOrdered: calc.qty,
                unitCost: calc.unitCost,
                taxRate: calc.taxRate,
                lineTotal: calc.lineTotal,
              };
            }),
          },
        },
        include: poInclude,
      });

      if (requisitionId) {
        await tx.purchaseRequisition.update({
          where: { id: requisitionId },
          data: { status: 'ordered', version: { increment: 1 } },
        });
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'create_po',
          entityType: 'purchase_order',
          entityId: created.id,
          after: {
            poNo: created.poNo,
            supplierId: supplier.id,
            warehouseId: wh.id,
            requisitionId,
            totalAmount: fmtMoney(totals.totalAmount),
            lineCount: lineInputs.length,
          },
        }),
      );
      return poView(created);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdatePurchaseOrderDto) {
    const orderDate = dto.orderDate ? parseDate(dto.orderDate, 'orderDate') : undefined;
    const expectedDate =
      dto.expectedDate === undefined
        ? undefined
        : dto.expectedDate === null
          ? null
          : parseDate(dto.expectedDate, 'expectedDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const existing = await tx.purchaseOrder.findFirst({ where: { id, companyId: ctx.companyId }, include: poInclude });
      if (!existing || !isBranchInScope(ctx, existing.branchId)) throw notFound('Purchase order');
      if (existing.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft purchase orders can be edited (current: ${existing.status})`,
          409,
        );
      }
      if (existing.version !== dto.version) throw versionMismatch();

      const nextOrderDate = orderDate ?? existing.orderDate;
      const nextExpectedDate = expectedDate === undefined ? existing.expectedDate : expectedDate;
      if (nextExpectedDate && nextExpectedDate < nextOrderDate) {
        throw invalid('expectedDate', 'expectedDate cannot be earlier than orderDate');
      }

      let subtotal = existing.subtotal;
      let taxAmount = existing.taxAmount;
      let totalAmount = existing.totalAmount;

      if (dto.lines) {
        const totals = await this.validateAndComputeLines(tx, ctx.companyId, dto.lines);
        subtotal = totals.subtotal;
        taxAmount = totals.taxAmount;
        totalAmount = totals.totalAmount;

        await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: id } });
        await tx.purchaseOrderLine.createMany({
          data: dto.lines.map((l, idx) => {
            const calc = totals.lines[idx]!;
            return {
              companyId: ctx.companyId,
              purchaseOrderId: id,
              variantId: l.variantId,
              description: l.description?.trim() || null,
              qtyOrdered: calc.qty,
              unitCost: calc.unitCost,
              taxRate: calc.taxRate,
              lineTotal: calc.lineTotal,
            };
          }),
        });
      }

      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: {
          ...(orderDate !== undefined ? { orderDate } : {}),
          ...(expectedDate !== undefined ? { expectedDate } : {}),
          ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          subtotal,
          taxAmount,
          totalAmount,
          version: { increment: 1 },
        },
        include: poInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'update_po',
          entityType: 'purchase_order',
          entityId: id,
          after: { poNo: updated.poNo, totalAmount: fmtMoney(updated.totalAmount), lineCount: updated.lines.length },
        }),
      );
      return poView(updated);
    });
  }

  /**
   * Revises a Purchase Order (increments `revision`) while `draft` or `approved` before any goods are received.
   * If the PO was `approved` and an active PO workflow exists, resets status to `draft` for re-approval.
   */
  async revise(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RevisePurchaseOrderDto) {
    const expectedDate =
      dto.expectedDate === undefined
        ? undefined
        : dto.expectedDate === null
          ? null
          : parseDate(dto.expectedDate, 'expectedDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const existing = await tx.purchaseOrder.findFirst({ where: { id, companyId: ctx.companyId }, include: poInclude });
      if (!existing || !isBranchInScope(ctx, existing.branchId)) throw notFound('Purchase order');
      if (existing.version !== dto.version) throw versionMismatch();
      if (existing.status !== 'draft' && existing.status !== 'approved') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft or approved purchase orders before receipt can be revised (current: ${existing.status})`,
          409,
        );
      }

      const anyReceived = existing.lines.some((l) => l.qtyReceived.gt(0));
      const grnCount = await tx.goodsReceivedNote.count({
        where: { companyId: ctx.companyId, purchaseOrderId: id, status: { in: ['draft', 'posted'] } },
      });
      if (anyReceived || grnCount > 0) {
        throw new BusinessRuleException(
          'PO_ALREADY_RECEIVED',
          `Purchase order "${existing.poNo}" cannot be revised once goods receipts exist`,
          409,
        );
      }

      const nextExpectedDate = expectedDate === undefined ? existing.expectedDate : expectedDate;
      if (nextExpectedDate && nextExpectedDate < existing.orderDate) {
        throw invalid('expectedDate', 'expectedDate cannot be earlier than orderDate');
      }

      const totals = await this.validateAndComputeLines(tx, ctx.companyId, dto.lines);

      await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: id } });
      await tx.purchaseOrderLine.createMany({
        data: dto.lines.map((l, idx) => {
          const calc = totals.lines[idx]!;
          return {
            companyId: ctx.companyId,
            purchaseOrderId: id,
            variantId: l.variantId,
            description: l.description?.trim() || null,
            qtyOrdered: calc.qty,
            unitCost: calc.unitCost,
            taxRate: calc.taxRate,
            lineTotal: calc.lineTotal,
          };
        }),
      });

      const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, PURCHASE_ORDER_ENTITY);
      const resetToDraft =
        existing.status === 'approved' && (hasWorkflow || !ctx.permissions.has('procurement.po.approve'));

      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: {
          revision: { increment: 1 },
          version: { increment: 1 },
          ...(expectedDate !== undefined ? { expectedDate } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          ...(resetToDraft ? { status: 'draft', workflowInstanceId: null } : {}),
        },
        include: poInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'revise_po',
          entityType: 'purchase_order',
          entityId: id,
          before: {
            revision: existing.revision,
            status: existing.status,
            totalAmount: fmtMoney(existing.totalAmount),
          },
          after: {
            revision: updated.revision,
            status: updated.status,
            totalAmount: fmtMoney(updated.totalAmount),
            reason: dto.reason?.trim() || null,
          },
        }),
      );
      return poView(updated);
    });
  }

  /**
   * Submits a draft PO for approval via the workflow engine (`purchase_order`), or approves directly if
   * no workflow is configured and the caller holds `procurement.po.approve`.
   */
  async submit(ctx: RequestContext, meta: RequestMetadata, id: string, dto: PurchaseOrderActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const po = await tx.purchaseOrder.findFirst({ where: { id, companyId: ctx.companyId }, include: poInclude });
      if (!po || !isBranchInScope(ctx, po.branchId)) throw notFound('Purchase order');
      if (dto.version !== undefined && po.version !== dto.version) throw versionMismatch();
      if (po.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft purchase orders can be submitted (current: ${po.status})`,
          409,
        );
      }

      const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, PURCHASE_ORDER_ENTITY);
      if (hasWorkflow) {
        await tx.purchaseOrder.update({
          where: { id },
          data: { status: 'pending_approval', version: { increment: 1 } },
        });
        const inst = await this.workflows.submit(
          tx,
          { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId },
          {
            companyId: ctx.companyId,
            entityType: PURCHASE_ORDER_ENTITY,
            entityId: po.id,
            entityLabel: `Purchase order ${po.poNo} rev ${po.revision} (${po.currency} ${fmtMoney(po.totalAmount)})`,
            context: {
              poNo: po.poNo,
              revision: po.revision,
              supplierId: po.supplierId,
              supplierName: po.supplier.name,
              branchId: po.branchId,
              currency: po.currency,
              totalAmount: fmtMoney(po.totalAmount),
              amount: fmtMoney(po.totalAmount),
              lineCount: po.lines.length,
            },
          },
        );
        await tx.purchaseOrder.update({ where: { id }, data: { workflowInstanceId: inst.id } });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'procurement',
            action: 'submit_po',
            entityType: 'purchase_order',
            entityId: id,
            before: { status: 'draft' },
            after: { status: 'pending_approval', workflowInstanceId: inst.id },
          }),
        );
      } else if (ctx.permissions.has('procurement.po.approve')) {
        await tx.purchaseOrder.update({
          where: { id },
          data: { status: 'approved', version: { increment: 1 } },
        });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'procurement',
            action: 'approve_po',
            entityType: 'purchase_order',
            entityId: id,
            before: { status: 'draft' },
            after: { status: 'approved', direct: true },
          }),
        );
      } else {
        await tx.purchaseOrder.update({
          where: { id },
          data: { status: 'pending_approval', version: { increment: 1 } },
        });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'procurement',
            action: 'submit_po',
            entityType: 'purchase_order',
            entityId: id,
            before: { status: 'draft' },
            after: { status: 'pending_approval' },
          }),
        );
      }

      const fresh = await tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: poInclude });
      return poView(fresh);
    });
  }

  /** Direct approval when no workflow is attached (requires `procurement.po.approve`). */
  async approve(ctx: RequestContext, meta: RequestMetadata, id: string, dto: PurchaseOrderActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const po = await tx.purchaseOrder.findFirst({ where: { id, companyId: ctx.companyId }, include: poInclude });
      if (!po || !isBranchInScope(ctx, po.branchId)) throw notFound('Purchase order');
      if (dto.version !== undefined && po.version !== dto.version) throw versionMismatch();
      if (po.workflowInstanceId) {
        throw new BusinessRuleException(
          'WORKFLOW_REQUIRED',
          'This purchase order is governed by a workflow; approve it from the workflow inbox',
          409,
        );
      }
      if (po.status === 'draft' && (await this.workflows.hasActiveDefinition(tx, ctx.companyId, PURCHASE_ORDER_ENTITY))) {
        throw new BusinessRuleException(
          'WORKFLOW_REQUIRED',
          'An approval workflow is active; submit this purchase order for approval',
          409,
        );
      }
      if (po.status !== 'draft' && po.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot approve a ${po.status} purchase order`, 409);
      }

      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'approved', version: { increment: 1 } },
        include: poInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'approve_po',
          entityType: 'purchase_order',
          entityId: id,
          before: { status: po.status },
          after: { status: 'approved', comment: dto.comment ?? null },
        }),
      );
      return poView(updated);
    });
  }

  /** Direct rejection returns a pending PO back to `draft` for revision. */
  async reject(ctx: RequestContext, meta: RequestMetadata, id: string, dto: PurchaseOrderActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const po = await tx.purchaseOrder.findFirst({ where: { id, companyId: ctx.companyId }, include: poInclude });
      if (!po || !isBranchInScope(ctx, po.branchId)) throw notFound('Purchase order');
      if (dto.version !== undefined && po.version !== dto.version) throw versionMismatch();
      if (po.workflowInstanceId) {
        throw new BusinessRuleException(
          'WORKFLOW_REQUIRED',
          'This purchase order is governed by a workflow; reject it from the workflow inbox',
          409,
        );
      }
      if (po.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Only pending_approval purchase orders can be rejected`, 409);
      }

      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'draft', version: { increment: 1 } },
        include: poInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'reject_po',
          entityType: 'purchase_order',
          entityId: id,
          before: { status: po.status },
          after: { status: 'draft', comment: dto.comment ?? null },
        }),
      );
      return poView(updated);
    });
  }

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: PurchaseOrderActionDto) {
    const found = await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const po = await tx.purchaseOrder.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, branchId: true, status: true, workflowInstanceId: true, version: true },
      });
      if (!po || !isBranchInScope(ctx, po.branchId)) throw notFound('Purchase order');
      return po;
    });

    if (dto.version !== undefined && found.version !== dto.version) throw versionMismatch();

    if (found.status === 'pending_approval' && found.workflowInstanceId) {
      await this.workflows.cancel(ctx, meta, found.workflowInstanceId, { comment: dto.comment });
      return this.get(ctx, id);
    }

    if (!['draft', 'pending_approval', 'approved'].includes(found.status)) {
      throw new BusinessRuleException('INVALID_STATE', `Cannot cancel a ${found.status} purchase order`, 409);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const po = await tx.purchaseOrder.findFirstOrThrow({ where: { id, companyId: ctx.companyId }, include: poInclude });
      if (!['draft', 'pending_approval', 'approved'].includes(po.status)) {
        throw new BusinessRuleException('INVALID_STATE', `Cannot cancel a ${po.status} purchase order`, 409);
      }
      if (po.lines.some((l) => l.qtyReceived.gt(0))) {
        throw new BusinessRuleException('PO_ALREADY_RECEIVED', 'Cannot cancel a PO that has received goods', 409);
      }

      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: poInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'cancel_po',
          entityType: 'purchase_order',
          entityId: id,
          before: { status: po.status },
          after: { status: 'cancelled', comment: dto.comment ?? null },
        }),
      );
      return poView(updated);
    });
  }

  async close(ctx: RequestContext, meta: RequestMetadata, id: string, dto: PurchaseOrderActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const po = await tx.purchaseOrder.findFirst({ where: { id, companyId: ctx.companyId }, include: poInclude });
      if (!po || !isBranchInScope(ctx, po.branchId)) throw notFound('Purchase order');
      if (dto.version !== undefined && po.version !== dto.version) throw versionMismatch();
      if (!['approved', 'partially_received', 'received'].includes(po.status)) {
        throw new BusinessRuleException('INVALID_STATE', `Cannot close a ${po.status} purchase order`, 409);
      }

      const draftGrns = await tx.goodsReceivedNote.count({
        where: { companyId: ctx.companyId, purchaseOrderId: id, status: 'draft' },
      });
      if (draftGrns > 0) {
        throw new BusinessRuleException(
          'OPEN_DRAFT_GRNS',
          `Post or cancel ${draftGrns} draft GRN(s) before closing PO "${po.poNo}"`,
          409,
        );
      }

      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'closed', version: { increment: 1 } },
        include: poInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'close_po',
          entityType: 'purchase_order',
          entityId: id,
          before: { status: po.status },
          after: { status: 'closed', comment: dto.comment ?? null },
        }),
      );
      return poView(updated);
    });
  }

  // Workflow hooks for `purchase_order`

  onPoWorkflowApproved = async (tx: Tx, o: WorkflowOutcome) => {
    const res = await tx.purchaseOrder.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'approved', version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: o.requesterId,
        module: 'procurement',
        action: 'workflow_approve_po',
        entityType: 'purchase_order',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'approved', workflowInstanceId: o.instanceId },
      });
    }
  };

  /** PO schema CHECK allows draft|pending_approval|approved|partially_received|received|closed|cancelled; rejected returns to draft. */
  onPoWorkflowRejected = async (tx: Tx, o: WorkflowOutcome) => {
    const res = await tx.purchaseOrder.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'draft', workflowInstanceId: null, version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: o.requesterId,
        module: 'procurement',
        action: 'workflow_reject_po',
        entityType: 'purchase_order',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'draft', workflowInstanceId: o.instanceId },
      });
    }
  };

  onPoWorkflowCancelled = async (tx: Tx, o: WorkflowOutcome) => {
    const res = await tx.purchaseOrder.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'cancelled', version: { increment: 1 } },
    });
    if (res.count > 0) {
      await this.audit.recordInTx(tx, {
        companyId: o.companyId,
        userId: o.requesterId,
        module: 'procurement',
        action: 'workflow_cancel_po',
        entityType: 'purchase_order',
        entityId: o.entityId,
        before: { status: 'pending_approval' },
        after: { status: 'cancelled', workflowInstanceId: o.instanceId },
      });
    }
  };
}
