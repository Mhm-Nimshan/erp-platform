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
import { WorkflowOutcome } from '../workflows/workflow.registry';
import { WorkflowsService } from '../workflows/workflows.service';
import {
  AdjustmentActionDto,
  AdjustmentLineDto,
  CreateAdjustmentDto,
  ListAdjustmentsDto,
  UpdateAdjustmentDto,
} from './dto/adjustment.dto';
import { D, fmtCost, fmtQty, validateUnitDecimals, ZERO } from './inventory.logic';
import {
  invalid,
  isBranchInScope,
  loadVisibleWarehouse,
  STOCK_ADJUSTMENT_ENTITY,
  Tx,
  warehouseBranchScope,
} from './inventory.shared';
import { StockLedgerService } from './stock-ledger.service';

const adjustmentInclude = {
  warehouse: { select: { id: true, code: true, name: true, branchId: true } },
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
} satisfies Prisma.StockAdjustmentInclude;

type AdjustmentRow = Prisma.StockAdjustmentGetPayload<{ include: typeof adjustmentInclude }>;

function adjustmentView(a: AdjustmentRow) {
  return {
    id: a.id,
    adjustmentNo: a.adjustmentNo,
    warehouse: { id: a.warehouse.id, code: a.warehouse.code, name: a.warehouse.name },
    reason: a.reason,
    status: a.status,
    note: a.note,
    workflowInstanceId: a.workflowInstanceId,
    postedAt: a.postedAt,
    version: a.version,
    createdBy: a.createdBy,
    createdAt: a.createdAt,
    lines: a.lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      sku: l.variant.sku,
      variantName: l.variant.name,
      product: { id: l.variant.product.id, code: l.variant.product.code, name: l.variant.product.name },
      unit: l.variant.product.unit.code,
      qtyChange: fmtQty(l.qtyChange),
      unitCost: l.unitCost !== null ? fmtCost(l.unitCost) : null,
    })),
  };
}

@Injectable()
export class AdjustmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly stock: StockLedgerService,
    private readonly workflows: WorkflowsService,
    private readonly outbox: OutboxService,
  ) {}

  private async validateLines(tx: Tx, companyId: string, lines: AdjustmentLineDto[]): Promise<void> {
    const seen = new Set<string>();
    for (const [i, l] of lines.entries()) {
      if (seen.has(l.variantId)) throw invalid(`lines.${i}.variantId`, 'duplicate variant in adjustment');
      seen.add(l.variantId);
      const q = D(l.qtyChange);
      if (q.eq(0)) throw invalid(`lines.${i}.qtyChange`, 'qtyChange cannot be zero');
      if (l.unitCost !== undefined && D(l.unitCost).lt(0)) {
        throw invalid(`lines.${i}.unitCost`, 'unitCost cannot be negative');
      }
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
      if (!validateUnitDecimals(D(l.qtyChange).abs(), v.product.unit.decimals)) {
        throw new BusinessRuleException(
          'INVALID_QUANTITY_PRECISION',
          `Quantity for "${v.sku}" allows at most ${v.product.unit.decimals} decimal place(s)`,
          422,
        );
      }
    }
  }

  async list(ctx: RequestContext, q: ListAdjustmentsDto) {
    const where: Prisma.StockAdjustmentWhereInput = {
      companyId: ctx.companyId,
      warehouse: warehouseBranchScope(ctx),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.reason ? { reason: q.reason } : {}),
      ...(q.q ? { adjustmentNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['adjustmentNo', 'status', 'reason', 'createdAt', 'postedAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.stockAdjustment.findMany({ where, include: adjustmentInclude, orderBy, ...pageArgs(q) }),
        tx.stockAdjustment.count({ where }),
      ]);
      return toPage(rows.map(adjustmentView), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const a = await tx.stockAdjustment.findFirst({
        where: { id, companyId: ctx.companyId, warehouse: warehouseBranchScope(ctx) },
        include: adjustmentInclude,
      });
      if (!a) throw notFound('Stock adjustment');
      return adjustmentView(a);
    });
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateAdjustmentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const wh = await loadVisibleWarehouse(tx, ctx, dto.warehouseId);
      if (!wh.isActive) throw new BusinessRuleException('WAREHOUSE_INACTIVE', 'Warehouse is inactive', 422);

      await this.validateLines(tx, ctx.companyId, dto.lines);

      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'stock_adjustment');
      const created = await tx.stockAdjustment.create({
        data: {
          companyId: ctx.companyId,
          adjustmentNo: formatted,
          warehouseId: dto.warehouseId,
          reason: dto.reason,
          status: 'draft',
          note: dto.note?.trim() || null,
          createdBy: ctx.userId,
          lines: {
            create: dto.lines.map((l) => ({
              companyId: ctx.companyId,
              variantId: l.variantId,
              qtyChange: D(l.qtyChange),
              unitCost: l.unitCost !== undefined ? D(l.unitCost) : null,
            })),
          },
        },
        include: adjustmentInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_adjustment',
          entityType: 'stock_adjustment',
          entityId: created.id,
          after: { adjustmentNo: formatted, warehouseId: dto.warehouseId, reason: dto.reason, lineCount: dto.lines.length },
        }),
      );
      return adjustmentView(created);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateAdjustmentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_adjustments WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const existing = await tx.stockAdjustment.findFirst({
        where: { id, companyId: ctx.companyId },
        include: adjustmentInclude,
      });
      if (!existing || !isBranchInScope(ctx, existing.warehouse.branchId)) throw notFound('Stock adjustment');
      if (existing.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Only draft adjustments can be edited (current: ${existing.status})`, 409);
      }
      if (existing.version !== dto.version) throw versionMismatch();

      if (dto.lines) {
        await this.validateLines(tx, ctx.companyId, dto.lines);
        await tx.stockAdjustmentLine.deleteMany({ where: { adjustmentId: id } });
        await tx.stockAdjustmentLine.createMany({
          data: dto.lines.map((l) => ({
            companyId: ctx.companyId,
            adjustmentId: id,
            variantId: l.variantId,
            qtyChange: D(l.qtyChange),
            unitCost: l.unitCost !== undefined ? D(l.unitCost) : null,
          })),
        });
      }

      const updated = await tx.stockAdjustment.update({
        where: { id },
        data: {
          ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
          ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
          version: { increment: 1 },
        },
        include: adjustmentInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'update_adjustment',
          entityType: 'stock_adjustment',
          entityId: id,
          after: { adjustmentNo: updated.adjustmentNo, reason: updated.reason, lineCount: updated.lines.length },
        }),
      );
      return adjustmentView(updated);
    });
  }

  /**
   * Submits a draft adjustment for approval.
   * - If an active workflow definition exists for `stock_adjustment`, submits into the workflow engine.
   * - Otherwise, if the caller holds `inventory.adjust.approve`, posts immediately; else moves to `pending_approval`
   *   awaiting a direct `/approve` call by a user with `inventory.adjust.approve`.
   */
  async submit(ctx: RequestContext, meta: RequestMetadata, id: string, dto: AdjustmentActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_adjustments WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const adj = await tx.stockAdjustment.findFirst({
        where: { id, companyId: ctx.companyId },
        include: adjustmentInclude,
      });
      if (!adj || !isBranchInScope(ctx, adj.warehouse.branchId)) throw notFound('Stock adjustment');
      if (dto.version !== undefined && adj.version !== dto.version) throw versionMismatch();
      if (adj.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Only draft adjustments can be submitted (current: ${adj.status})`, 409);
      }

      const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, STOCK_ADJUSTMENT_ENTITY);
      if (hasWorkflow) {
        const totalAbsQty = adj.lines.reduce((acc, l) => acc.plus(l.qtyChange.abs()), ZERO);
        await tx.stockAdjustment.update({
          where: { id },
          data: { status: 'pending_approval', version: { increment: 1 } },
        });
        const inst = await this.workflows.submit(
          tx,
          { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId },
          {
            companyId: ctx.companyId,
            entityType: STOCK_ADJUSTMENT_ENTITY,
            entityId: adj.id,
            entityLabel: `Stock adjustment ${adj.adjustmentNo} (${adj.warehouse.code}, ${adj.reason})`,
            context: {
              adjustmentNo: adj.adjustmentNo,
              reason: adj.reason,
              warehouseId: adj.warehouseId,
              warehouseCode: adj.warehouse.code,
              lineCount: adj.lines.length,
              totalAbsQty: fmtQty(totalAbsQty),
            },
          },
        );
        // Set workflowInstanceId without overwriting status (in case all steps were skipped and it auto-posted).
        await tx.stockAdjustment.update({ where: { id }, data: { workflowInstanceId: inst.id } });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'inventory',
            action: 'submit_adjustment',
            entityType: 'stock_adjustment',
            entityId: id,
            before: { status: 'draft' },
            after: { status: 'pending_approval', workflowInstanceId: inst.id },
          }),
        );
      } else if (ctx.permissions.has('inventory.adjust.approve')) {
        await this.postAdjustmentInTx(tx, id, ctx.companyId, ctx.userId, meta);
      } else {
        await tx.stockAdjustment.update({
          where: { id },
          data: { status: 'pending_approval', version: { increment: 1 } },
        });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'inventory',
            action: 'submit_adjustment',
            entityType: 'stock_adjustment',
            entityId: id,
            before: { status: 'draft' },
            after: { status: 'pending_approval' },
          }),
        );
      }

      const fresh = await tx.stockAdjustment.findUniqueOrThrow({ where: { id }, include: adjustmentInclude });
      return adjustmentView(fresh);
    });
  }

  /** Direct approval when no workflow is attached (requires `inventory.adjust.approve`). */
  async approve(ctx: RequestContext, meta: RequestMetadata, id: string, dto: AdjustmentActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_adjustments WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const adj = await tx.stockAdjustment.findFirst({
        where: { id, companyId: ctx.companyId },
        include: adjustmentInclude,
      });
      if (!adj || !isBranchInScope(ctx, adj.warehouse.branchId)) throw notFound('Stock adjustment');
      if (dto.version !== undefined && adj.version !== dto.version) throw versionMismatch();
      if (adj.workflowInstanceId) {
        throw new BusinessRuleException('WORKFLOW_REQUIRED', 'This adjustment is governed by a workflow; approve it from the workflow inbox', 409);
      }
      if (adj.status === 'draft' && (await this.workflows.hasActiveDefinition(tx, ctx.companyId, STOCK_ADJUSTMENT_ENTITY))) {
        throw new BusinessRuleException('WORKFLOW_REQUIRED', 'An approval workflow is active; submit this adjustment for approval', 409);
      }
      if (adj.status !== 'draft' && adj.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot approve a ${adj.status} adjustment`, 409);
      }

      await this.postAdjustmentInTx(tx, id, ctx.companyId, ctx.userId, meta);
      const fresh = await tx.stockAdjustment.findUniqueOrThrow({ where: { id }, include: adjustmentInclude });
      return adjustmentView(fresh);
    });
  }

  /** Direct rejection when no workflow is attached (requires `inventory.adjust.approve`). */
  async reject(ctx: RequestContext, meta: RequestMetadata, id: string, dto: AdjustmentActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_adjustments WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const adj = await tx.stockAdjustment.findFirst({
        where: { id, companyId: ctx.companyId },
        include: adjustmentInclude,
      });
      if (!adj || !isBranchInScope(ctx, adj.warehouse.branchId)) throw notFound('Stock adjustment');
      if (dto.version !== undefined && adj.version !== dto.version) throw versionMismatch();
      if (adj.workflowInstanceId) {
        throw new BusinessRuleException('WORKFLOW_REQUIRED', 'This adjustment is governed by a workflow; reject it from the workflow inbox', 409);
      }
      if (adj.status !== 'draft' && adj.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot reject a ${adj.status} adjustment`, 409);
      }

      const updated = await tx.stockAdjustment.update({
        where: { id },
        data: { status: 'rejected', version: { increment: 1 } },
        include: adjustmentInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'reject_adjustment',
          entityType: 'stock_adjustment',
          entityId: id,
          before: { status: adj.status },
          after: { status: 'rejected', comment: dto.comment ?? null },
        }),
      );
      return adjustmentView(updated);
    });
  }

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: AdjustmentActionDto) {
    const found = await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const adj = await tx.stockAdjustment.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { warehouse: { select: { branchId: true } } },
      });
      if (!adj || !isBranchInScope(ctx, adj.warehouse.branchId)) throw notFound('Stock adjustment');
      return { status: adj.status, workflowInstanceId: adj.workflowInstanceId, version: adj.version };
    });

    if (dto.version !== undefined && found.version !== dto.version) throw versionMismatch();

    if (found.status === 'pending_approval' && found.workflowInstanceId) {
      await this.workflows.cancel(ctx, meta, found.workflowInstanceId, { comment: dto.comment });
      return this.get(ctx, id);
    }

    if (found.status !== 'draft' && found.status !== 'pending_approval') {
      throw new BusinessRuleException('INVALID_STATE', `Cannot cancel a ${found.status} adjustment`, 409);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_adjustments WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const adj = await tx.stockAdjustment.findFirstOrThrow({ where: { id, companyId: ctx.companyId } });
      if (adj.status !== 'draft' && adj.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot cancel a ${adj.status} adjustment`, 409);
      }
      const updated = await tx.stockAdjustment.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: adjustmentInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'cancel_adjustment',
          entityType: 'stock_adjustment',
          entityId: id,
          before: { status: adj.status },
          after: { status: 'cancelled', comment: dto.comment ?? null },
        }),
      );
      return adjustmentView(updated);
    });
  }

  // ================================================================ Posting & Workflow Hooks

  /**
   * Posts every line of a stock adjustment into the append-only stock ledger, updates balances, marks `posted`,
   * emits the `inventory.adjustment.posted` outbox event, and records an audit entry inside the caller's tx.
   */
  private async postAdjustmentInTx(
    tx: Tx,
    adjustmentId: string,
    companyId: string,
    actorUserId: string | null,
    meta?: RequestMetadata,
  ): Promise<void> {
    await tx.$queryRaw`SELECT id FROM stock_adjustments WHERE id = ${adjustmentId}::uuid AND company_id = ${companyId}::uuid FOR UPDATE`;
    const adj = await tx.stockAdjustment.findFirst({
      where: { id: adjustmentId, companyId },
      include: adjustmentInclude,
    });
    if (!adj || (adj.status !== 'draft' && adj.status !== 'pending_approval')) return;

    const sortedLines = [...adj.lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
    const postedLines: { variantId: string; sku: string; qtyChange: string; unitCost: string; balanceAfter: string }[] = [];

    for (const line of sortedLines) {
      const res = await this.stock.adjustLine(tx, {
        companyId,
        variantId: line.variantId,
        warehouseId: adj.warehouseId,
        qtyChange: line.qtyChange,
        unitCost: line.unitCost,
        refType: 'stock_adjustment',
        refId: adj.id,
        refNo: adj.adjustmentNo,
        lineRef: line.id,
        note: adj.note ?? `Adjustment (${adj.reason})`,
        createdBy: actorUserId,
      });
      postedLines.push({
        variantId: line.variantId,
        sku: line.variant.sku,
        qtyChange: res.ledger.qtyChange,
        unitCost: res.ledger.unitCost,
        balanceAfter: res.ledger.balanceAfter,
      });
    }

    const now = new Date();
    await tx.stockAdjustment.update({
      where: { id: adj.id },
      data: { status: 'posted', postedAt: now, version: { increment: 1 } },
    });

    await this.outbox.publishInTx(tx, {
      companyId,
      type: 'inventory.adjustment.posted',
      payload: {
        adjustmentId: adj.id,
        adjustmentNo: adj.adjustmentNo,
        warehouseId: adj.warehouseId,
        warehouseCode: adj.warehouse.code,
        reason: adj.reason,
        postedAt: now.toISOString(),
        lines: postedLines,
      },
    });

    await this.audit.recordInTx(tx, {
      companyId,
      userId: actorUserId,
      module: 'inventory',
      action: 'post_adjustment',
      entityType: 'stock_adjustment',
      entityId: adj.id,
      before: { status: adj.status },
      after: { status: 'posted', adjustmentNo: adj.adjustmentNo, reason: adj.reason, lines: postedLines },
      ip: meta?.ip,
      correlationId: meta?.correlationId,
    });
  }

  onWorkflowApproved = (tx: Tx, o: WorkflowOutcome) =>
    this.postAdjustmentInTx(tx, o.entityId, o.companyId, o.requesterId);

  onWorkflowRejected = async (tx: Tx, o: WorkflowOutcome) => {
    await tx.stockAdjustment.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'rejected', version: { increment: 1 } },
    });
  };

  onWorkflowCancelled = async (tx: Tx, o: WorkflowOutcome) => {
    await tx.stockAdjustment.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'pending_approval' },
      data: { status: 'cancelled', version: { increment: 1 } },
    });
  };
}
