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
import { SettingsService } from '../settings/settings.service';
import {
  ApproveSupplierInvoiceDto,
  CreateGrnDto,
  CreatePurchaseReturnDto,
  CreateSupplierInvoiceDto,
  CreateSupplierPaymentDto,
  GrnActionDto,
  GrnLineDto,
  ListGrnsDto,
  ListPartyChequesDto,
  ListPurchaseReturnsDto,
  ListSupplierInvoicesDto,
  ListSupplierPaymentsDto,
  PurchaseReturnActionDto,
  PurchaseReturnLineDto,
  SupplierInvoiceActionDto,
  SupplierInvoiceLineDto,
  UpdateGrnDto,
  UpdatePurchaseReturnDto,
  UpdateSupplierInvoiceDto,
  UpdateSupplierPaymentDto,
  VoidSupplierPaymentDto,
} from './dto/grn-invoice.dto';
import {
  computeDocumentTotals,
  computeRemainingReceivable,
  D,
  derivePoReceiveStatus,
  evaluateThreeWayMatch,
  fmtMoney,
  fmtQty,
  fmtRate,
  ZERO,
} from './procurement.logic';
import {
  addDaysUtc,
  assertBranch,
  branchScope,
  companyToday,
  invalid,
  isBranchInScope,
  isoDate,
  loadActiveSupplier,
  loadActiveWarehouse,
  MatchStatus,
  parseDate,
  Tx,
  validateActiveVariants,
} from './procurement.shared';

// ------------------------------------------------------------------ Views

const grnInclude = {
  purchaseOrder: { select: { id: true, poNo: true, currency: true, status: true } },
  supplier: { select: { id: true, supplierNo: true, name: true } },
  lines: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.GoodsReceivedNoteInclude;

type GrnRow = Prisma.GoodsReceivedNoteGetPayload<{ include: typeof grnInclude }>;

function grnView(g: GrnRow) {
  return {
    id: g.id,
    grnNo: g.grnNo,
    branchId: g.branchId,
    purchaseOrderId: g.purchaseOrderId,
    purchaseOrder: g.purchaseOrder,
    supplierId: g.supplierId,
    supplier: g.supplier,
    warehouseId: g.warehouseId,
    receivedDate: isoDate(g.receivedDate),
    status: g.status,
    totalCost: fmtMoney(g.totalCost),
    notes: g.notes,
    postedAt: g.postedAt,
    version: g.version,
    createdBy: g.createdBy,
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
    lines: g.lines.map((l) => ({
      id: l.id,
      purchaseOrderLineId: l.purchaseOrderLineId,
      variantId: l.variantId,
      qtyReceived: fmtQty(l.qtyReceived),
      unitCost: fmtMoney(l.unitCost),
      batchNo: l.batchNo,
      expiryDate: isoDate(l.expiryDate),
    })),
  };
}

const invoiceInclude = {
  supplier: { select: { id: true, supplierNo: true, name: true } },
  purchaseOrder: { select: { id: true, poNo: true, status: true } },
  lines: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.SupplierInvoiceInclude;

type InvoiceRow = Prisma.SupplierInvoiceGetPayload<{ include: typeof invoiceInclude }>;

function invoiceView(inv: InvoiceRow) {
  const rawBalance = D(inv.totalAmount).sub(D(inv.paidAmount));
  const isOverpaid = rawBalance.lt(ZERO);
  return {
    id: inv.id,
    invoiceNo: inv.invoiceNo,
    supplierRef: inv.supplierRef,
    branchId: inv.branchId,
    supplierId: inv.supplierId,
    supplier: inv.supplier,
    purchaseOrderId: inv.purchaseOrderId,
    purchaseOrder: inv.purchaseOrder,
    grnId: inv.grnId,
    invoiceDate: isoDate(inv.invoiceDate),
    dueDate: isoDate(inv.dueDate),
    currency: inv.currency,
    subtotal: fmtMoney(inv.subtotal),
    taxAmount: fmtMoney(inv.taxAmount),
    totalAmount: fmtMoney(inv.totalAmount),
    paidAmount: fmtMoney(inv.paidAmount),
    balanceDue: fmtMoney(isOverpaid ? ZERO : rawBalance),
    overpaidAmount: fmtMoney(isOverpaid ? rawBalance.abs() : ZERO),
    isOverpaid,
    matchStatus: inv.matchStatus,
    matchDetails: inv.matchDetails,
    status: inv.status,
    approvedAt: inv.approvedAt,
    version: inv.version,
    createdBy: inv.createdBy,
    createdAt: inv.createdAt,
    updatedAt: inv.updatedAt,
    lines: inv.lines.map((l) => ({
      id: l.id,
      purchaseOrderLineId: l.purchaseOrderLineId,
      variantId: l.variantId,
      description: l.description,
      qty: fmtQty(l.qty),
      unitCost: fmtMoney(l.unitCost),
      taxRate: fmtRate(l.taxRate),
      lineTotal: fmtMoney(l.lineTotal),
    })),
  };
}

const returnInclude = {
  supplier: { select: { id: true, supplierNo: true, name: true } },
  lines: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.PurchaseReturnInclude;

type ReturnRow = Prisma.PurchaseReturnGetPayload<{ include: typeof returnInclude }>;

function returnView(r: ReturnRow) {
  return {
    id: r.id,
    returnNo: r.returnNo,
    branchId: r.branchId,
    supplierId: r.supplierId,
    supplier: r.supplier,
    warehouseId: r.warehouseId,
    grnId: r.grnId,
    returnDate: isoDate(r.returnDate),
    reason: r.reason,
    status: r.status,
    totalAmount: fmtMoney(r.totalAmount),
    postedAt: r.postedAt,
    version: r.version,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    lines: r.lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      qty: fmtQty(l.qty),
      unitCost: fmtMoney(l.unitCost),
    })),
  };
}

const paymentInclude = {
  supplier: { select: { id: true, supplierNo: true, name: true } },
  invoice: { select: { id: true, invoiceNo: true, supplierRef: true, totalAmount: true, paidAmount: true, status: true } },
} satisfies Prisma.SupplierPaymentInclude;

type PaymentRow = Prisma.SupplierPaymentGetPayload<{ include: typeof paymentInclude }>;

function paymentView(p: PaymentRow) {
  return {
    id: p.id,
    paymentNo: p.paymentNo,
    branchId: p.branchId,
    supplierId: p.supplierId,
    supplier: p.supplier,
    supplierInvoiceId: p.supplierInvoiceId,
    invoice: {
      id: p.invoice.id,
      invoiceNo: p.invoice.invoiceNo,
      supplierRef: p.invoice.supplierRef,
      totalAmount: fmtMoney(p.invoice.totalAmount),
      paidAmount: fmtMoney(p.invoice.paidAmount),
      status: p.invoice.status,
    },
    paymentDate: isoDate(p.paymentDate),
    amount: fmtMoney(p.amount),
    currency: p.currency,
    method: p.method,
    reference: p.reference,
    bankAccountId: p.bankAccountId,
    bankName: p.bankName,
    bankBranch: p.bankBranch,
    chequeNo: p.chequeNo,
    chequeDate: isoDate(p.chequeDate),
    chequeStatus: p.chequeStatus,
    chequeSource: p.chequeSource,
    partyChequeSalesPaymentId: p.partyChequeSalesPaymentId,
    partyChequeId: p.partyChequeId,
    partyDrawerName: p.partyDrawerName,
    notes: p.notes,
    status: p.status,
    voidedAt: p.voidedAt,
    version: p.version,
    createdBy: p.createdBy,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

const PAYMENT_SORT = ['paymentNo', 'paymentDate', 'amount', 'status', 'createdAt'] as const;

@Injectable()
export class GrnInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly settings: SettingsService,
    private readonly stock: StockLedgerService,
    private readonly outbox: OutboxService,
  ) {}

  // ================================================================ Goods Received Notes (GRN)

  private validateGrnLinesAgainstPo(
    poLines: { id: string; variantId: string; qtyOrdered: Prisma.Decimal; qtyReceived: Prisma.Decimal; unitCost: Prisma.Decimal }[],
    inputLines: GrnLineDto[],
  ) {
    const poLineById = new Map(poLines.map((l) => [l.id, l]));
    const seen = new Set<string>();
    const prepared: {
      purchaseOrderLineId: string;
      variantId: string;
      qtyReceived: Prisma.Decimal;
      unitCost: Prisma.Decimal;
      batchNo: string | null;
      expiryDate: Date | null;
    }[] = [];
    let totalCost = ZERO;

    for (const [i, l] of inputLines.entries()) {
      if (seen.has(l.purchaseOrderLineId)) {
        throw invalid(`lines.${i}.purchaseOrderLineId`, 'duplicate purchaseOrderLineId in GRN');
      }
      seen.add(l.purchaseOrderLineId);

      const poLine = poLineById.get(l.purchaseOrderLineId);
      if (!poLine) {
        throw new BusinessRuleException(
          'PO_LINE_NOT_FOUND',
          `Purchase order line ${l.purchaseOrderLineId} does not belong to this PO`,
          422,
        );
      }

      const qty = D(l.qtyReceived);
      if (qty.lte(0)) throw invalid(`lines.${i}.qtyReceived`, 'qtyReceived must be positive');

      const remaining = computeRemainingReceivable(poLine.qtyOrdered, poLine.qtyReceived);
      if (qty.gt(remaining)) {
        throw new BusinessRuleException(
          'OVER_RECEIPT',
          `Cannot receive ${fmtQty(qty)} for PO line ${poLine.id}; only ${fmtQty(remaining)} remaining`,
          409,
        );
      }

      const unitCost = l.unitCost !== undefined ? D(l.unitCost) : poLine.unitCost;
      if (unitCost.lt(0)) throw invalid(`lines.${i}.unitCost`, 'unitCost cannot be negative');

      const expiryDate = l.expiryDate ? parseDate(l.expiryDate, `lines.${i}.expiryDate`) : null;
      totalCost = totalCost.plus(qty.mul(unitCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP));

      prepared.push({
        purchaseOrderLineId: poLine.id,
        variantId: poLine.variantId,
        qtyReceived: qty.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
        unitCost: unitCost.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
        batchNo: l.batchNo?.trim() || null,
        expiryDate,
      });
    }

    return { prepared, totalCost: totalCost.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) };
  }

  async listGrns(ctx: RequestContext, q: ListGrnsDto) {
    const where: Prisma.GoodsReceivedNoteWhereInput = {
      companyId: ctx.companyId,
      ...branchScope(ctx),
      ...(q.purchaseOrderId ? { purchaseOrderId: q.purchaseOrderId } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { grnNo: { contains: q.q } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['grnNo', 'receivedDate', 'status', 'totalCost', 'createdAt', 'postedAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.goodsReceivedNote.findMany({ where, include: grnInclude, orderBy, ...pageArgs(q) }),
        tx.goodsReceivedNote.count({ where }),
      ]);
      return toPage(rows.map(grnView), total, q);
    });
  }

  async getGrn(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const g = await tx.goodsReceivedNote.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: grnInclude,
      });
      if (!g) throw notFound('Goods received note');
      return grnView(g);
    });
  }

  async createGrn(ctx: RequestContext, meta: RequestMetadata, dto: CreateGrnDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      // Lock PO row while checking receivable quantities
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${dto.purchaseOrderId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const po = await tx.purchaseOrder.findFirst({
        where: { id: dto.purchaseOrderId, companyId: ctx.companyId },
        include: { lines: true },
      });
      if (!po || !isBranchInScope(ctx, po.branchId)) throw notFound('Purchase order');
      if (po.status !== 'approved' && po.status !== 'partially_received') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Goods can only be received against an approved or partially_received PO (current: ${po.status})`,
          409,
        );
      }

      const receivedDate = dto.receivedDate
        ? parseDate(dto.receivedDate, 'receivedDate')
        : parseDate(await companyToday(tx, ctx.companyId), 'receivedDate');

      const { prepared, totalCost } = this.validateGrnLinesAgainstPo(po.lines, dto.lines);
      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'grn');

      const created = await tx.goodsReceivedNote.create({
        data: {
          companyId: ctx.companyId,
          branchId: po.branchId,
          grnNo: formatted,
          purchaseOrderId: po.id,
          supplierId: po.supplierId,
          warehouseId: po.warehouseId,
          receivedDate,
          status: 'draft',
          totalCost,
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          lines: {
            create: prepared.map((l) => ({
              companyId: ctx.companyId,
              purchaseOrderLineId: l.purchaseOrderLineId,
              variantId: l.variantId,
              qtyReceived: l.qtyReceived,
              unitCost: l.unitCost,
              batchNo: l.batchNo,
              expiryDate: l.expiryDate,
            })),
          },
        },
        include: grnInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'create_grn',
          entityType: 'goods_received_note',
          entityId: created.id,
          after: {
            grnNo: created.grnNo,
            purchaseOrderId: po.id,
            poNo: po.poNo,
            totalCost: fmtMoney(totalCost),
            lineCount: prepared.length,
          },
        }),
      );
      return grnView(created);
    });
  }

  async updateGrn(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateGrnDto) {
    const receivedDate = dto.receivedDate ? parseDate(dto.receivedDate, 'receivedDate') : undefined;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.goodsReceivedNote.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, purchaseOrderId: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Goods received note');

      // Consistent lock order: PO first, then GRN
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${prelim.purchaseOrderId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM goods_received_notes WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const existing = await tx.goodsReceivedNote.findFirstOrThrow({
        where: { id, companyId: ctx.companyId },
        include: grnInclude,
      });
      if (existing.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Only draft GRNs can be edited (current: ${existing.status})`, 409);
      }
      if (existing.version !== dto.version) throw versionMismatch();

      let totalCost = existing.totalCost;
      if (dto.lines) {
        const po = await tx.purchaseOrder.findUniqueOrThrow({
          where: { id: existing.purchaseOrderId },
          include: { lines: true },
        });
        const validated = this.validateGrnLinesAgainstPo(po.lines, dto.lines);
        totalCost = validated.totalCost;

        await tx.goodsReceivedNoteLine.deleteMany({ where: { grnId: id } });
        await tx.goodsReceivedNoteLine.createMany({
          data: validated.prepared.map((l) => ({
            companyId: ctx.companyId,
            grnId: id,
            purchaseOrderLineId: l.purchaseOrderLineId,
            variantId: l.variantId,
            qtyReceived: l.qtyReceived,
            unitCost: l.unitCost,
            batchNo: l.batchNo,
            expiryDate: l.expiryDate,
          })),
        });
      }

      const updated = await tx.goodsReceivedNote.update({
        where: { id },
        data: {
          ...(receivedDate !== undefined ? { receivedDate } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          totalCost,
          version: { increment: 1 },
        },
        include: grnInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'update_grn',
          entityType: 'goods_received_note',
          entityId: id,
          after: { grnNo: updated.grnNo, totalCost: fmtMoney(updated.totalCost) },
        }),
      );
      return grnView(updated);
    });
  }

  /**
   * Integration I13: Atomically posts a draft GRN inside ONE transaction:
   * - Locks PO & GRN (preventing concurrent over-receipt races)
   * - Calls `StockLedgerService.receive(tx, ...)` for every line (updating ledger & weighted-avg cost)
   * - Increments `qtyReceived` on every `PurchaseOrderLine`
   * - Transitions PO status (`approved` -> `partially_received` -> `received`)
   * - Marks GRN `posted`, writes audit, and publishes `grn.posted` outbox event (consumed by Finance).
   */
  async postGrn(ctx: RequestContext, meta: RequestMetadata, id: string, dto: GrnActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.goodsReceivedNote.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, purchaseOrderId: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Goods received note');

      // Consistent lock ordering (PO then GRN) eliminates deadlocks across concurrent GRN posts on the same PO
      await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${prelim.purchaseOrderId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM goods_received_notes WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const grn = await tx.goodsReceivedNote.findFirstOrThrow({
        where: { id, companyId: ctx.companyId },
        include: grnInclude,
      });
      if (dto.version !== undefined && grn.version !== dto.version) throw versionMismatch();
      if (grn.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Only draft GRNs can be posted (current: ${grn.status})`, 409);
      }

      const po = await tx.purchaseOrder.findUniqueOrThrow({
        where: { id: grn.purchaseOrderId },
        include: { lines: true },
      });
      if (po.status !== 'approved' && po.status !== 'partially_received') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Cannot post GRN against a ${po.status} purchase order`,
          409,
        );
      }

      const poLineById = new Map(po.lines.map((l) => [l.id, l]));
      for (const line of grn.lines) {
        const poLine = poLineById.get(line.purchaseOrderLineId);
        if (!poLine) {
          throw new BusinessRuleException('PO_LINE_NOT_FOUND', `PO line ${line.purchaseOrderLineId} not found`, 422);
        }
        const remaining = computeRemainingReceivable(poLine.qtyOrdered, poLine.qtyReceived);
        if (line.qtyReceived.gt(remaining)) {
          throw new BusinessRuleException(
            'OVER_RECEIPT',
            `Cannot post GRN "${grn.grnNo}": receiving ${fmtQty(line.qtyReceived)} exceeds remaining ${fmtQty(remaining)} on PO line ${poLine.id}`,
            409,
          );
        }
      }

      // Deterministic sort by variantId avoids lock-order deadlocks on stock_balances
      const sortedLines = [...grn.lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
      const postedLines: {
        grnLineId: string;
        purchaseOrderLineId: string;
        variantId: string;
        qtyReceived: string;
        unitCost: string;
        balanceAfter: string;
        avgCostAfter: string;
      }[] = [];

      for (const line of sortedLines) {
        const received = await this.stock.receive(tx, {
          companyId: ctx.companyId,
          variantId: line.variantId,
          warehouseId: grn.warehouseId,
          qty: line.qtyReceived,
          unitCost: line.unitCost,
          movementType: 'receipt',
          refType: 'grn',
          refId: grn.id,
          refNo: grn.grnNo,
          lineRef: line.id,
          note: grn.notes ?? `GRN ${grn.grnNo} for PO ${po.poNo}`,
          createdBy: ctx.userId,
        });

        await tx.purchaseOrderLine.update({
          where: { id: line.purchaseOrderLineId },
          data: { qtyReceived: { increment: line.qtyReceived } },
        });

        postedLines.push({
          grnLineId: line.id,
          purchaseOrderLineId: line.purchaseOrderLineId,
          variantId: line.variantId,
          qtyReceived: fmtQty(line.qtyReceived),
          unitCost: fmtMoney(line.unitCost),
          balanceAfter: received.balance.qtyOnHand,
          avgCostAfter: received.balance.avgCost,
        });
      }

      const refreshedPoLines = await tx.purchaseOrderLine.findMany({
        where: { purchaseOrderId: po.id },
        select: { qtyOrdered: true, qtyReceived: true },
      });
      const nextPoStatus = derivePoReceiveStatus(refreshedPoLines);

      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: nextPoStatus, version: { increment: 1 } },
      });

      const now = new Date();
      const updatedGrn = await tx.goodsReceivedNote.update({
        where: { id: grn.id },
        data: { status: 'posted', postedAt: now, version: { increment: 1 } },
        include: grnInclude,
      });

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'grn.posted',
        payload: {
          id: updatedGrn.id,
          sourceId: updatedGrn.id,
          grnId: updatedGrn.id,
          grnNo: updatedGrn.grnNo,
          purchaseOrderId: po.id,
          poNo: po.poNo,
          poStatusAfter: nextPoStatus,
          supplierId: updatedGrn.supplierId,
          warehouseId: updatedGrn.warehouseId,
          branchId: updatedGrn.branchId,
          date: isoDate(updatedGrn.receivedDate),
          entryDate: isoDate(updatedGrn.receivedDate),
          currency: po.currency,
          totalCost: fmtMoney(updatedGrn.totalCost),
          amount: fmtMoney(updatedGrn.totalCost),
          postedAt: now.toISOString(),
          lines: postedLines,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'post_grn',
          entityType: 'goods_received_note',
          entityId: updatedGrn.id,
          before: { status: 'draft', poStatus: po.status },
          after: {
            status: 'posted',
            grnNo: updatedGrn.grnNo,
            poStatus: nextPoStatus,
            totalCost: fmtMoney(updatedGrn.totalCost),
            lines: postedLines,
          },
        }),
      );

      return grnView(updatedGrn);
    });
  }

  async cancelGrn(ctx: RequestContext, meta: RequestMetadata, id: string, dto: GrnActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM goods_received_notes WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const grn = await tx.goodsReceivedNote.findFirst({ where: { id, companyId: ctx.companyId }, include: grnInclude });
      if (!grn || !isBranchInScope(ctx, grn.branchId)) throw notFound('Goods received note');
      if (dto.version !== undefined && grn.version !== dto.version) throw versionMismatch();
      if (grn.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Only draft GRNs can be cancelled (current: ${grn.status})`, 409);
      }

      const updated = await tx.goodsReceivedNote.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: grnInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'cancel_grn',
          entityType: 'goods_received_note',
          entityId: id,
          before: { status: 'draft' },
          after: { status: 'cancelled', comment: dto.comment ?? null },
        }),
      );
      return grnView(updated);
    });
  }

  // ================================================================ Supplier Invoices & 3-Way Match

  private async runThreeWayMatchInTx(
    tx: Tx,
    companyId: string,
    purchaseOrderId: string | null,
    grnId: string | null,
    lines: {
      purchaseOrderLineId: string | null;
      variantId: string | null;
      description: string;
      qty: Prisma.Decimal;
      unitCost: Prisma.Decimal;
    }[],
  ): Promise<{ matchStatus: MatchStatus; matchDetails: Record<string, unknown> }> {
    if (!purchaseOrderId) {
      return { matchStatus: 'not_applicable', matchDetails: {} };
    }

    const tolerancePercent = await this.settings.getInTx<number>(
      tx,
      companyId,
      'procurement.threeWayMatchTolerancePercent',
    );
    const poLines = await tx.purchaseOrderLine.findMany({
      where: { companyId, purchaseOrderId },
    });
    const poLineById = new Map(poLines.map((l) => [l.id, l]));

    const grnQtyByPoLine = new Map<string, Prisma.Decimal>();
    if (grnId) {
      const grnLines = await tx.goodsReceivedNoteLine.findMany({
        where: { companyId, grnId },
      });
      for (const gl of grnLines) {
        const cur = grnQtyByPoLine.get(gl.purchaseOrderLineId) ?? ZERO;
        grnQtyByPoLine.set(gl.purchaseOrderLineId, cur.plus(gl.qtyReceived));
      }
    }

    const res = evaluateThreeWayMatch({
      tolerancePercent,
      lines: lines.map((l) => {
        const poLine = l.purchaseOrderLineId ? poLineById.get(l.purchaseOrderLineId) : undefined;
        const grnReceivedQty = poLine
          ? grnId
            ? (grnQtyByPoLine.get(poLine.id) ?? ZERO)
            : poLine.qtyReceived
          : null;
        return {
          purchaseOrderLineId: poLine ? poLine.id : null,
          variantId: l.variantId,
          description: l.description,
          invoicedQty: l.qty,
          invoicedUnitCost: l.unitCost,
          poOrderedQty: poLine ? poLine.qtyOrdered : null,
          poUnitCost: poLine ? poLine.unitCost : null,
          grnReceivedQty,
          previouslyInvoicedQty: poLine ? poLine.qtyInvoiced : ZERO,
        };
      }),
    });

    return { matchStatus: res.status, matchDetails: res.details as unknown as Record<string, unknown> };
  }

  private async validateInvoiceLines(
    tx: Tx,
    companyId: string,
    purchaseOrderId: string | null,
    lines: SupplierInvoiceLineDto[],
  ) {
    for (const [i, l] of lines.entries()) {
      if (D(l.qty).lte(0)) throw invalid(`lines.${i}.qty`, 'qty must be positive');
      if (D(l.unitCost).lt(0)) throw invalid(`lines.${i}.unitCost`, 'unitCost cannot be negative');
      if (l.taxRate !== undefined && (D(l.taxRate).lt(0) || D(l.taxRate).gt(100))) {
        throw invalid(`lines.${i}.taxRate`, 'taxRate must be between 0 and 100');
      }
    }

    const variantIds = lines.map((l) => l.variantId).filter((v): v is string => Boolean(v));
    if (variantIds.length > 0) {
      await validateActiveVariants(tx, companyId, variantIds);
    }

    if (purchaseOrderId) {
      const poLines = await tx.purchaseOrderLine.findMany({
        where: { companyId, purchaseOrderId },
        select: { id: true, variantId: true },
      });
      const validPoLineIds = new Map(poLines.map((l) => [l.id, l.variantId]));
      for (const l of lines) {
        if (l.purchaseOrderLineId && !validPoLineIds.has(l.purchaseOrderLineId)) {
          throw new BusinessRuleException(
            'PO_LINE_NOT_FOUND',
            `PO line ${l.purchaseOrderLineId} does not belong to the linked purchase order`,
            422,
          );
        }
      }
    } else {
      for (const [i, l] of lines.entries()) {
        if (l.purchaseOrderLineId) {
          throw invalid(`lines.${i}.purchaseOrderLineId`, 'purchaseOrderLineId requires purchaseOrderId on the invoice');
        }
      }
    }

    return computeDocumentTotals(lines.map((l) => ({ qty: l.qty, unitCost: l.unitCost, taxRate: l.taxRate })));
  }

  async listInvoices(ctx: RequestContext, q: ListSupplierInvoicesDto) {
    const where: Prisma.SupplierInvoiceWhereInput = {
      companyId: ctx.companyId,
      ...branchScope(ctx),
      ...(q.status ? { status: q.status } : {}),
      ...(q.matchStatus ? { matchStatus: q.matchStatus } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.purchaseOrderId ? { purchaseOrderId: q.purchaseOrderId } : {}),
      ...(q.grnId ? { grnId: q.grnId } : {}),
      ...(q.q
        ? {
            OR: [
              { invoiceNo: { contains: q.q } },
              { supplierRef: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(
      q.sort,
      ['invoiceNo', 'supplierRef', 'invoiceDate', 'dueDate', 'totalAmount', 'status', 'matchStatus', 'createdAt'],
      '-createdAt',
    );
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.supplierInvoice.findMany({ where, include: invoiceInclude, orderBy, ...pageArgs(q) }),
        tx.supplierInvoice.count({ where }),
      ]);
      return toPage(rows.map(invoiceView), total, q);
    });
  }

  async getInvoice(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const inv = await tx.supplierInvoice.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: invoiceInclude,
      });
      if (!inv) throw notFound('Supplier invoice');
      return invoiceView(inv);
    });
  }

  async createInvoice(ctx: RequestContext, meta: RequestMetadata, dto: CreateSupplierInvoiceDto) {
    const supplierRef = dto.supplierRef.trim();
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const supplier = await loadActiveSupplier(tx, ctx.companyId, dto.supplierId);

      const dupRef = await tx.supplierInvoice.findFirst({
        where: { companyId: ctx.companyId, supplierId: supplier.id, supplierRef },
        select: { id: true },
      });
      if (dupRef) {
        throw new BusinessRuleException(
          'DUPLICATE_SUPPLIER_REF',
          `Supplier invoice reference "${supplierRef}" already exists for this supplier`,
          409,
        );
      }

      let effectiveBranchId = dto.branchId ?? null;
      let effectiveCurrency = dto.currency ?? supplier.currency;
      let linkedPoId = dto.purchaseOrderId ?? null;
      const linkedGrnId = dto.grnId ?? null;

      if (linkedPoId) {
        const po = await tx.purchaseOrder.findFirst({
          where: { id: linkedPoId, companyId: ctx.companyId },
          select: { id: true, poNo: true, supplierId: true, branchId: true, currency: true, status: true },
        });
        if (!po || !isBranchInScope(ctx, po.branchId)) {
          throw new BusinessRuleException('PO_NOT_FOUND', 'Purchase order not found', 422);
        }
        if (po.supplierId !== supplier.id) {
          throw new BusinessRuleException('SUPPLIER_MISMATCH', 'Purchase order belongs to a different supplier', 422);
        }
        if (!['approved', 'partially_received', 'received', 'closed'].includes(po.status)) {
          throw new BusinessRuleException(
            'INVALID_STATE',
            `Cannot invoice against a ${po.status} purchase order`,
            409,
          );
        }
        if (!effectiveBranchId) effectiveBranchId = po.branchId;
        if (!dto.currency) effectiveCurrency = po.currency;
      }

      if (linkedGrnId) {
        const grn = await tx.goodsReceivedNote.findFirst({
          where: { id: linkedGrnId, companyId: ctx.companyId },
          select: { id: true, grnNo: true, purchaseOrderId: true, supplierId: true, branchId: true, status: true },
        });
        if (!grn || !isBranchInScope(ctx, grn.branchId)) {
          throw new BusinessRuleException('GRN_NOT_FOUND', 'Goods received note not found', 422);
        }
        if (grn.supplierId !== supplier.id) {
          throw new BusinessRuleException('SUPPLIER_MISMATCH', 'GRN belongs to a different supplier', 422);
        }
        if (grn.status !== 'posted') {
          throw new BusinessRuleException(
            'GRN_NOT_POSTED',
            `GRN "${grn.grnNo}" must be posted before linking to a supplier invoice`,
            409,
          );
        }
        if (linkedPoId && grn.purchaseOrderId !== linkedPoId) {
          throw new BusinessRuleException('PO_GRN_MISMATCH', 'GRN does not belong to the specified purchase order', 422);
        }
        if (!linkedPoId) linkedPoId = grn.purchaseOrderId;
        if (!effectiveBranchId) effectiveBranchId = grn.branchId;
      }

      await assertBranch(tx, ctx, effectiveBranchId);

      const invoiceDate = dto.invoiceDate
        ? parseDate(dto.invoiceDate, 'invoiceDate')
        : parseDate(await companyToday(tx, ctx.companyId), 'invoiceDate');
      const dueDate = dto.dueDate
        ? parseDate(dto.dueDate, 'dueDate')
        : addDaysUtc(invoiceDate, supplier.paymentTermDays);
      if (dueDate < invoiceDate) {
        throw invalid('dueDate', 'dueDate cannot be earlier than invoiceDate');
      }

      const totals = await this.validateInvoiceLines(tx, ctx.companyId, linkedPoId, dto.lines);

      const preparedLines = dto.lines.map((l, idx) => {
        const calc = totals.lines[idx]!;
        return {
          purchaseOrderLineId: l.purchaseOrderLineId ?? null,
          variantId: l.variantId ?? null,
          description: l.description.trim(),
          qty: calc.qty,
          unitCost: calc.unitCost,
          taxRate: calc.taxRate,
          lineTotal: calc.lineTotal,
        };
      });

      const match = await this.runThreeWayMatchInTx(tx, ctx.companyId, linkedPoId, linkedGrnId, preparedLines);
      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'supplier_invoice');

      const created = await tx.supplierInvoice.create({
        data: {
          companyId: ctx.companyId,
          branchId: effectiveBranchId,
          invoiceNo: formatted,
          supplierRef,
          supplierId: supplier.id,
          purchaseOrderId: linkedPoId,
          grnId: linkedGrnId,
          invoiceDate,
          dueDate,
          currency: effectiveCurrency,
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          matchStatus: match.matchStatus,
          matchDetails: match.matchDetails as Prisma.InputJsonValue,
          status: 'draft',
          createdBy: ctx.userId,
          lines: {
            create: preparedLines.map((l) => ({
              companyId: ctx.companyId,
              purchaseOrderLineId: l.purchaseOrderLineId,
              variantId: l.variantId,
              description: l.description,
              qty: l.qty,
              unitCost: l.unitCost,
              taxRate: l.taxRate,
              lineTotal: l.lineTotal,
            })),
          },
        },
        include: invoiceInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'create_supplier_invoice',
          entityType: 'supplier_invoice',
          entityId: created.id,
          after: {
            invoiceNo: created.invoiceNo,
            supplierRef: created.supplierRef,
            supplierId: supplier.id,
            totalAmount: fmtMoney(totals.totalAmount),
            matchStatus: match.matchStatus,
          },
        }),
      );
      return invoiceView(created);
    });
  }

  async updateInvoice(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateSupplierInvoiceDto) {
    const invoiceDate = dto.invoiceDate ? parseDate(dto.invoiceDate, 'invoiceDate') : undefined;
    const dueDate = dto.dueDate ? parseDate(dto.dueDate, 'dueDate') : undefined;

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM supplier_invoices WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const existing = await tx.supplierInvoice.findFirst({
        where: { id, companyId: ctx.companyId },
        include: invoiceInclude,
      });
      if (!existing || !isBranchInScope(ctx, existing.branchId)) throw notFound('Supplier invoice');
      if (existing.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft supplier invoices can be edited (current: ${existing.status})`,
          409,
        );
      }
      if (existing.version !== dto.version) throw versionMismatch();

      const nextSupplierRef = dto.supplierRef !== undefined ? dto.supplierRef.trim() : existing.supplierRef;
      if (nextSupplierRef !== existing.supplierRef) {
        const dup = await tx.supplierInvoice.findFirst({
          where: { companyId: ctx.companyId, supplierId: existing.supplierId, supplierRef: nextSupplierRef, id: { not: id } },
          select: { id: true },
        });
        if (dup) {
          throw new BusinessRuleException(
            'DUPLICATE_SUPPLIER_REF',
            `Supplier invoice reference "${nextSupplierRef}" already exists for this supplier`,
            409,
          );
        }
      }

      const nextInvDate = invoiceDate ?? existing.invoiceDate;
      const nextDueDate = dueDate ?? existing.dueDate;
      if (nextDueDate < nextInvDate) throw invalid('dueDate', 'dueDate cannot be earlier than invoiceDate');

      let subtotal = existing.subtotal;
      let taxAmount = existing.taxAmount;
      let totalAmount = existing.totalAmount;
      let linesForMatch = existing.lines.map((l) => ({
        purchaseOrderLineId: l.purchaseOrderLineId,
        variantId: l.variantId,
        description: l.description,
        qty: l.qty,
        unitCost: l.unitCost,
      }));

      if (dto.lines) {
        const totals = await this.validateInvoiceLines(tx, ctx.companyId, existing.purchaseOrderId, dto.lines);
        subtotal = totals.subtotal;
        taxAmount = totals.taxAmount;
        totalAmount = totals.totalAmount;

        const prepared = dto.lines.map((l, idx) => {
          const calc = totals.lines[idx]!;
          return {
            purchaseOrderLineId: l.purchaseOrderLineId ?? null,
            variantId: l.variantId ?? null,
            description: l.description.trim(),
            qty: calc.qty,
            unitCost: calc.unitCost,
            taxRate: calc.taxRate,
            lineTotal: calc.lineTotal,
          };
        });

        await tx.supplierInvoiceLine.deleteMany({ where: { supplierInvoiceId: id } });
        await tx.supplierInvoiceLine.createMany({
          data: prepared.map((l) => ({
            companyId: ctx.companyId,
            supplierInvoiceId: id,
            purchaseOrderLineId: l.purchaseOrderLineId,
            variantId: l.variantId,
            description: l.description,
            qty: l.qty,
            unitCost: l.unitCost,
            taxRate: l.taxRate,
            lineTotal: l.lineTotal,
          })),
        });
        linesForMatch = prepared;
      }

      const match = await this.runThreeWayMatchInTx(
        tx,
        ctx.companyId,
        existing.purchaseOrderId,
        existing.grnId,
        linesForMatch,
      );

      const updated = await tx.supplierInvoice.update({
        where: { id },
        data: {
          supplierRef: nextSupplierRef,
          invoiceDate: nextInvDate,
          dueDate: nextDueDate,
          subtotal,
          taxAmount,
          totalAmount,
          matchStatus: match.matchStatus,
          matchDetails: match.matchDetails as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
        include: invoiceInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'update_supplier_invoice',
          entityType: 'supplier_invoice',
          entityId: id,
          after: {
            invoiceNo: updated.invoiceNo,
            totalAmount: fmtMoney(updated.totalAmount),
            matchStatus: updated.matchStatus,
          },
        }),
      );
      return invoiceView(updated);
    });
  }

  /** Re-runs 3-way match on a draft supplier invoice (e.g. after a GRN is posted). */
  async rematchInvoice(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM supplier_invoices WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const existing = await tx.supplierInvoice.findFirst({
        where: { id, companyId: ctx.companyId },
        include: invoiceInclude,
      });
      if (!existing || !isBranchInScope(ctx, existing.branchId)) throw notFound('Supplier invoice');
      if (existing.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', 'Only draft supplier invoices can be re-matched', 409);
      }

      const match = await this.runThreeWayMatchInTx(
        tx,
        ctx.companyId,
        existing.purchaseOrderId,
        existing.grnId,
        existing.lines,
      );

      const updated = await tx.supplierInvoice.update({
        where: { id },
        data: {
          matchStatus: match.matchStatus,
          matchDetails: match.matchDetails as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
        include: invoiceInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'rematch_supplier_invoice',
          entityType: 'supplier_invoice',
          entityId: id,
          before: { matchStatus: existing.matchStatus },
          after: { matchStatus: updated.matchStatus },
        }),
      );
      return invoiceView(updated);
    });
  }

  /**
   * Integration I14: Approves a draft supplier invoice.
   * - Re-evaluates 3-way match against PO & GRN under PO lock.
   * - Blocks `mismatch` unless `overrideMismatch: true`.
   * - Increments `qtyInvoiced` on linked PO lines.
   * - Publishes `supplier_invoice.approved` outbox event (consumed by Finance).
   */
  async approveInvoice(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ApproveSupplierInvoiceDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.supplierInvoice.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, purchaseOrderId: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Supplier invoice');

      if (prelim.purchaseOrderId) {
        await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${prelim.purchaseOrderId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      }
      await tx.$queryRaw`SELECT id FROM supplier_invoices WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const inv = await tx.supplierInvoice.findFirstOrThrow({
        where: { id, companyId: ctx.companyId },
        include: invoiceInclude,
      });
      if (dto.version !== undefined && inv.version !== dto.version) throw versionMismatch();
      if (inv.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft supplier invoices can be approved (current: ${inv.status})`,
          409,
        );
      }

      const match = await this.runThreeWayMatchInTx(tx, ctx.companyId, inv.purchaseOrderId, inv.grnId, inv.lines);
      if (match.matchStatus === 'mismatch' && !dto.overrideMismatch) {
        throw new BusinessRuleException(
          'THREE_WAY_MATCH_MISMATCH',
          'Supplier invoice fails 3-way match against PO/GRN; resolve discrepancies or pass overrideMismatch=true',
          422,
        );
      }

      const now = new Date();
      const finalDetails: Record<string, unknown> = {
        ...match.matchDetails,
        ...(match.matchStatus === 'mismatch' && dto.overrideMismatch
          ? {
              override: {
                overriddenBy: ctx.userId,
                overriddenAt: now.toISOString(),
                reason: dto.overrideReason?.trim() || null,
              },
            }
          : {}),
      };

      // Update qtyInvoiced on linked PO lines
      for (const line of inv.lines) {
        if (line.purchaseOrderLineId) {
          await tx.purchaseOrderLine.update({
            where: { id: line.purchaseOrderLineId },
            data: { qtyInvoiced: { increment: line.qty } },
          });
        }
      }

      const updated = await tx.supplierInvoice.update({
        where: { id: inv.id },
        data: {
          status: 'approved',
          approvedAt: now,
          matchStatus: match.matchStatus,
          matchDetails: finalDetails as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
        include: invoiceInclude,
      });

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'supplier_invoice.approved',
        payload: {
          id: updated.id,
          sourceId: updated.id,
          invoiceId: updated.id,
          invoiceNo: updated.invoiceNo,
          supplierRef: updated.supplierRef,
          supplierId: updated.supplierId,
          purchaseOrderId: updated.purchaseOrderId,
          grnId: updated.grnId,
          branchId: updated.branchId,
          date: isoDate(updated.invoiceDate),
          entryDate: isoDate(updated.invoiceDate),
          approvedDate: isoDate(now),
          dueDate: isoDate(updated.dueDate),
          currency: updated.currency,
          subtotal: fmtMoney(updated.subtotal),
          taxAmount: fmtMoney(updated.taxAmount),
          totalAmount: fmtMoney(updated.totalAmount),
          amount: fmtMoney(updated.totalAmount),
          matchStatus: updated.matchStatus,
          overrideMismatch: Boolean(dto.overrideMismatch),
          approvedAt: now.toISOString(),
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'approve_supplier_invoice',
          entityType: 'supplier_invoice',
          entityId: updated.id,
          before: { status: 'draft', matchStatus: inv.matchStatus },
          after: {
            status: 'approved',
            invoiceNo: updated.invoiceNo,
            matchStatus: updated.matchStatus,
            totalAmount: fmtMoney(updated.totalAmount),
            overrideMismatch: Boolean(dto.overrideMismatch),
            overrideReason: dto.overrideReason?.trim() || null,
          },
        }),
      );

      return invoiceView(updated);
    });
  }

  async voidInvoice(ctx: RequestContext, meta: RequestMetadata, id: string, dto: SupplierInvoiceActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.supplierInvoice.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, purchaseOrderId: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Supplier invoice');

      if (prelim.purchaseOrderId) {
        await tx.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${prelim.purchaseOrderId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      }
      await tx.$queryRaw`SELECT id FROM supplier_invoices WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const inv = await tx.supplierInvoice.findFirstOrThrow({
        where: { id, companyId: ctx.companyId },
        include: invoiceInclude,
      });
      if (dto.version !== undefined && inv.version !== dto.version) throw versionMismatch();
      if (inv.status !== 'draft' && inv.status !== 'approved') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot void a ${inv.status} supplier invoice`, 409);
      }
      if (D(inv.paidAmount).gt(ZERO)) {
        throw new BusinessRuleException(
          'INVOICE_HAS_PAYMENTS',
          'Cannot void a supplier invoice with active payments; void the payments first',
          409,
        );
      }

      if (inv.status === 'approved') {
        for (const line of inv.lines) {
          if (line.purchaseOrderLineId) {
            const poLine = await tx.purchaseOrderLine.findUnique({ where: { id: line.purchaseOrderLineId } });
            if (poLine) {
              const nextInvoiced = Prisma.Decimal.max(ZERO, poLine.qtyInvoiced.minus(line.qty));
              await tx.purchaseOrderLine.update({
                where: { id: poLine.id },
                data: { qtyInvoiced: nextInvoiced },
              });
            }
          }
        }
      }

      const updated = await tx.supplierInvoice.update({
        where: { id },
        data: { status: 'voided', version: { increment: 1 } },
        include: invoiceInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'void_supplier_invoice',
          entityType: 'supplier_invoice',
          entityId: id,
          before: { status: inv.status },
          after: { status: 'voided', comment: dto.comment ?? null },
        }),
      );
      return invoiceView(updated);
    });
  }

  // ================================================================ Purchase Returns (PRET-)

  private async validateReturnLines(tx: Tx, companyId: string, lines: PurchaseReturnLineDto[]): Promise<Prisma.Decimal> {
    let total = ZERO;
    for (const [i, l] of lines.entries()) {
      const qty = D(l.qty);
      const cost = D(l.unitCost);
      if (qty.lte(0)) throw invalid(`lines.${i}.qty`, 'qty must be positive');
      if (cost.lt(0)) throw invalid(`lines.${i}.unitCost`, 'unitCost cannot be negative');
      total = total.plus(qty.mul(cost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP));
    }
    await validateActiveVariants(
      tx,
      companyId,
      lines.map((l) => l.variantId),
    );
    return total.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  }

  async listReturns(ctx: RequestContext, q: ListPurchaseReturnsDto) {
    const where: Prisma.PurchaseReturnWhereInput = {
      companyId: ctx.companyId,
      ...branchScope(ctx),
      ...(q.status ? { status: q.status } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.grnId ? { grnId: q.grnId } : {}),
      ...(q.q
        ? {
            OR: [
              { returnNo: { contains: q.q } },
              { reason: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['returnNo', 'returnDate', 'status', 'totalAmount', 'createdAt', 'postedAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.purchaseReturn.findMany({ where, include: returnInclude, orderBy, ...pageArgs(q) }),
        tx.purchaseReturn.count({ where }),
      ]);
      return toPage(rows.map(returnView), total, q);
    });
  }

  async getReturn(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const r = await tx.purchaseReturn.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: returnInclude,
      });
      if (!r) throw notFound('Purchase return');
      return returnView(r);
    });
  }

  async createReturn(ctx: RequestContext, meta: RequestMetadata, dto: CreatePurchaseReturnDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const supplier = await loadActiveSupplier(tx, ctx.companyId, dto.supplierId);
      const wh = await loadActiveWarehouse(tx, ctx, dto.warehouseId);
      const effectiveBranchId = dto.branchId ?? wh.branchId ?? null;
      await assertBranch(tx, ctx, effectiveBranchId);

      if (dto.grnId) {
        const grn = await tx.goodsReceivedNote.findFirst({
          where: { id: dto.grnId, companyId: ctx.companyId },
          select: { id: true, grnNo: true, supplierId: true, warehouseId: true, branchId: true, status: true },
        });
        if (!grn || !isBranchInScope(ctx, grn.branchId)) {
          throw new BusinessRuleException('GRN_NOT_FOUND', 'Goods received note not found', 422);
        }
        if (grn.status !== 'posted') {
          throw new BusinessRuleException('GRN_NOT_POSTED', `GRN "${grn.grnNo}" must be posted before returning goods`, 409);
        }
        if (grn.supplierId !== supplier.id) {
          throw new BusinessRuleException('SUPPLIER_MISMATCH', 'GRN belongs to a different supplier', 422);
        }
      }

      const returnDate = dto.returnDate
        ? parseDate(dto.returnDate, 'returnDate')
        : parseDate(await companyToday(tx, ctx.companyId), 'returnDate');

      const totalAmount = await this.validateReturnLines(tx, ctx.companyId, dto.lines);
      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'purchase_return');

      const created = await tx.purchaseReturn.create({
        data: {
          companyId: ctx.companyId,
          branchId: effectiveBranchId,
          returnNo: formatted,
          supplierId: supplier.id,
          warehouseId: wh.id,
          grnId: dto.grnId ?? null,
          returnDate,
          reason: dto.reason.trim(),
          status: 'draft',
          totalAmount,
          createdBy: ctx.userId,
          lines: {
            create: dto.lines.map((l) => ({
              companyId: ctx.companyId,
              variantId: l.variantId,
              qty: D(l.qty),
              unitCost: D(l.unitCost),
            })),
          },
        },
        include: returnInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'create_purchase_return',
          entityType: 'purchase_return',
          entityId: created.id,
          after: {
            returnNo: created.returnNo,
            supplierId: supplier.id,
            warehouseId: wh.id,
            totalAmount: fmtMoney(totalAmount),
          },
        }),
      );
      return returnView(created);
    });
  }

  async updateReturn(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdatePurchaseReturnDto) {
    const returnDate = dto.returnDate ? parseDate(dto.returnDate, 'returnDate') : undefined;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_returns WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const existing = await tx.purchaseReturn.findFirst({
        where: { id, companyId: ctx.companyId },
        include: returnInclude,
      });
      if (!existing || !isBranchInScope(ctx, existing.branchId)) throw notFound('Purchase return');
      if (existing.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft purchase returns can be edited (current: ${existing.status})`,
          409,
        );
      }
      if (existing.version !== dto.version) throw versionMismatch();

      let totalAmount = existing.totalAmount;
      if (dto.lines) {
        totalAmount = await this.validateReturnLines(tx, ctx.companyId, dto.lines);
        await tx.purchaseReturnLine.deleteMany({ where: { purchaseReturnId: id } });
        await tx.purchaseReturnLine.createMany({
          data: dto.lines.map((l) => ({
            companyId: ctx.companyId,
            purchaseReturnId: id,
            variantId: l.variantId,
            qty: D(l.qty),
            unitCost: D(l.unitCost),
          })),
        });
      }

      const updated = await tx.purchaseReturn.update({
        where: { id },
        data: {
          ...(returnDate !== undefined ? { returnDate } : {}),
          ...(dto.reason !== undefined ? { reason: dto.reason.trim() } : {}),
          totalAmount,
          version: { increment: 1 },
        },
        include: returnInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'update_purchase_return',
          entityType: 'purchase_return',
          entityId: id,
          after: { returnNo: updated.returnNo, totalAmount: fmtMoney(updated.totalAmount) },
        }),
      );
      return returnView(updated);
    });
  }

  /**
   * Atomically posts a draft Purchase Return:
   * - Issues every line from inventory via `StockLedgerService.issue(tx, ...)` (`movementType: 'return_out'`)
   * - Marks return `posted`, writes audit, and publishes `purchase_return.posted` outbox event.
   */
  async postReturn(ctx: RequestContext, meta: RequestMetadata, id: string, dto: PurchaseReturnActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_returns WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const ret = await tx.purchaseReturn.findFirst({
        where: { id, companyId: ctx.companyId },
        include: returnInclude,
      });
      if (!ret || !isBranchInScope(ctx, ret.branchId)) throw notFound('Purchase return');
      if (dto.version !== undefined && ret.version !== dto.version) throw versionMismatch();
      if (ret.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft purchase returns can be posted (current: ${ret.status})`,
          409,
        );
      }

      const sortedLines = [...ret.lines].sort((a, b) => a.variantId.localeCompare(b.variantId));
      const postedLines: {
        returnLineId: string;
        variantId: string;
        qty: string;
        unitCost: string;
        balanceAfter: string;
      }[] = [];

      for (const line of sortedLines) {
        const issued = await this.stock.issue(tx, {
          companyId: ctx.companyId,
          variantId: line.variantId,
          warehouseId: ret.warehouseId,
          qty: line.qty,
          movementType: 'return_out',
          refType: 'purchase_return',
          refId: ret.id,
          refNo: ret.returnNo,
          lineRef: line.id,
          note: ret.reason,
          createdBy: ctx.userId,
        });

        postedLines.push({
          returnLineId: line.id,
          variantId: line.variantId,
          qty: fmtQty(line.qty),
          unitCost: fmtMoney(line.unitCost),
          balanceAfter: issued.balance.qtyOnHand,
        });
      }

      const now = new Date();
      const updated = await tx.purchaseReturn.update({
        where: { id: ret.id },
        data: { status: 'posted', postedAt: now, version: { increment: 1 } },
        include: returnInclude,
      });

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'purchase_return.posted',
        payload: {
          id: updated.id,
          sourceId: updated.id,
          returnId: updated.id,
          returnNo: updated.returnNo,
          supplierId: updated.supplierId,
          warehouseId: updated.warehouseId,
          grnId: updated.grnId,
          branchId: updated.branchId,
          date: isoDate(updated.returnDate),
          entryDate: isoDate(updated.returnDate),
          reason: updated.reason,
          totalAmount: fmtMoney(updated.totalAmount),
          amount: fmtMoney(updated.totalAmount),
          postedAt: now.toISOString(),
          lines: postedLines,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'post_purchase_return',
          entityType: 'purchase_return',
          entityId: updated.id,
          before: { status: 'draft' },
          after: {
            status: 'posted',
            returnNo: updated.returnNo,
            totalAmount: fmtMoney(updated.totalAmount),
            lines: postedLines,
          },
        }),
      );

      return returnView(updated);
    });
  }

  async cancelReturn(ctx: RequestContext, meta: RequestMetadata, id: string, dto: PurchaseReturnActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM purchase_returns WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const ret = await tx.purchaseReturn.findFirst({
        where: { id, companyId: ctx.companyId },
        include: returnInclude,
      });
      if (!ret || !isBranchInScope(ctx, ret.branchId)) throw notFound('Purchase return');
      if (dto.version !== undefined && ret.version !== dto.version) throw versionMismatch();
      if (ret.status !== 'draft') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Only draft purchase returns can be cancelled (current: ${ret.status})`,
          409,
        );
      }

      const updated = await tx.purchaseReturn.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: returnInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'cancel_purchase_return',
          entityType: 'purchase_return',
          entityId: id,
          before: { status: 'draft' },
          after: { status: 'cancelled', comment: dto.comment ?? null },
        }),
      );
      return returnView(updated);
    });
  }

  // ================================================================ Supplier Payments

  private async resolvePaymentInstrument(
    tx: Tx,
    companyId: string,
    input: {
      method: string;
      paymentDate: Date;
      bankAccountId: string | null;
      bankName: string | null;
      bankBranch: string | null;
      chequeNo: string | null;
      chequeDate: Date | null;
      chequeStatus: string | null;
    },
  ) {
    const bankAccountId = input.bankAccountId;
    let bankName = input.bankName?.trim() || null;
    let bankBranch = input.bankBranch?.trim() || null;

    if (bankAccountId) {
      const ba = await tx.finBankAccount.findFirst({
        where: { id: bankAccountId, companyId },
        select: { id: true, bankName: true, branchName: true },
      });
      if (!ba) {
        throw new BusinessRuleException('BANK_ACCOUNT_NOT_FOUND', 'Selected bank account was not found', 422);
      }
      if (!bankName) bankName = ba.bankName;
      if (!bankBranch) bankBranch = ba.branchName ?? null;
    }

    if (input.method === 'cheque') {
      const chequeNo = input.chequeNo?.trim() || null;
      if (!chequeNo) throw invalid('chequeNo', 'chequeNo is required for cheque payments');
      if (!bankName) throw invalid('bankName', 'bankName or bankAccountId is required for cheque payments');
      const chequeDate = input.chequeDate ?? input.paymentDate;
      const chequeStatus = input.chequeStatus || 'pending';
      return { bankAccountId, bankName, bankBranch, chequeNo, chequeDate, chequeStatus };
    }

    return {
      bankAccountId: input.method === 'cash' ? null : bankAccountId,
      bankName: input.method === 'cash' ? null : bankName,
      bankBranch: input.method === 'cash' ? null : bankBranch,
      chequeNo: null,
      chequeDate: null,
      chequeStatus: null,
    };
  }

  async listPayments(ctx: RequestContext, q: ListSupplierPaymentsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const where: Prisma.SupplierPaymentWhereInput = {
        companyId: ctx.companyId,
        ...branchScope(ctx),
        ...(q.supplierId ? { supplierId: q.supplierId } : {}),
        ...(q.supplierInvoiceId ? { supplierInvoiceId: q.supplierInvoiceId } : {}),
        ...(q.method ? { method: q.method } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.chequeStatus ? { chequeStatus: q.chequeStatus } : {}),
        ...(q.chequeSource ? { chequeSource: q.chequeSource } : {}),
        ...(q.q
          ? {
              OR: [
                { paymentNo: { contains: q.q } },
                { chequeNo: { contains: q.q } },
                { bankName: { contains: q.q } },
                { partyDrawerName: { contains: q.q } },
                { reference: { contains: q.q } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.supplierPayment.findMany({
          where,
          include: paymentInclude,
          orderBy: buildOrderBy(q.sort, PAYMENT_SORT, '-createdAt'),
          ...pageArgs(q),
        }),
        tx.supplierPayment.count({ where }),
      ]);
      return toPage(rows.map(paymentView), total, q);
    });
  }

  /**
   * Lists undeposited ("pending" / in-hand) customer/incoming cheques available to endorse as party cheques
   * when paying vendors. Combines posted SalesPayment cheques and manual/synced FinCheque incoming records,
   * deduplicating synced records and excluding any cheque already endorsed to a posted supplier payment.
   */
  async listAvailablePartyCheques(ctx: RequestContext, q: ListPartyChequesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const todayStr = await companyToday(tx, ctx.companyId);
      const today = parseDate(todayStr, 'today');

      const [salesCheques, finCheques, usedSupplierPayments] = await Promise.all([
        tx.salesPayment.findMany({
          where: {
            companyId: ctx.companyId,
            ...branchScope(ctx),
            method: 'cheque',
            status: 'posted',
            chequeStatus: 'pending',
            ...(q.currency ? { currency: q.currency.toUpperCase() } : {}),
          },
          include: {
            invoice: { select: { id: true, invoiceNo: true } },
          },
          orderBy: [{ chequeDate: 'asc' }, { paymentDate: 'asc' }],
        }),
        tx.finCheque.findMany({
          where: {
            companyId: ctx.companyId,
            direction: 'incoming',
            status: 'pending',
            ...(q.currency ? { currency: q.currency.toUpperCase() } : {}),
          },
          orderBy: [{ chequeDate: 'asc' }, { issueDate: 'asc' }],
        }),
        tx.supplierPayment.findMany({
          where: {
            companyId: ctx.companyId,
            status: 'posted',
            chequeSource: 'party',
          },
          select: { partyChequeSalesPaymentId: true, partyChequeId: true },
        }),
      ]);

      const usedSalesPaymentIds = new Set(
        usedSupplierPayments.map((u) => u.partyChequeSalesPaymentId).filter((v): v is string => Boolean(v)),
      );
      const usedFinChequeIds = new Set(
        usedSupplierPayments.map((u) => u.partyChequeId).filter((v): v is string => Boolean(v)),
      );

      // Map synced FinCheque rows by salesPaymentId so we deduplicate and link both records.
      const finBySalesPaymentId = new Map<string, (typeof finCheques)[number]>();
      for (const fc of finCheques) {
        if (fc.sourceType === 'sales_payment' && fc.sourceId) {
          finBySalesPaymentId.set(fc.sourceId, fc);
        }
      }

      const customerIds = [...new Set(salesCheques.map((p) => p.customerId))];
      const customers =
        customerIds.length > 0
          ? await tx.crmCustomer.findMany({
              where: { companyId: ctx.companyId, id: { in: customerIds } },
              select: { id: true, customerCode: true, name: true },
            })
          : [];
      const customerMap = new Map(customers.map((c) => [c.id, c]));

      type PartyChequeItem = {
        key: string;
        sourceType: 'sales_payment' | 'fin_cheque';
        salesPaymentId: string | null;
        finChequeId: string | null;
        chequeNo: string;
        chequeDate: string;
        receivedDate: string;
        amount: string;
        currency: string;
        bankName: string | null;
        bankBranch: string | null;
        drawerName: string;
        drawerCode: string | null;
        drawerId: string | null;
        referenceNo: string | null;
        invoiceNo: string | null;
        isPostDated: boolean;
      };

      const items: PartyChequeItem[] = [];
      const seenFinChequeIds = new Set<string>();

      for (const sp of salesCheques) {
        if (!sp.chequeNo || usedSalesPaymentIds.has(sp.id)) continue;
        const linkedFc = finBySalesPaymentId.get(sp.id);
        if (linkedFc && usedFinChequeIds.has(linkedFc.id)) continue;
        if (linkedFc) seenFinChequeIds.add(linkedFc.id);

        const cust = customerMap.get(sp.customerId);
        const chqDate = sp.chequeDate ?? sp.paymentDate;
        items.push({
          key: `sales_payment:${sp.id}`,
          sourceType: 'sales_payment',
          salesPaymentId: sp.id,
          finChequeId: linkedFc?.id ?? null,
          chequeNo: sp.chequeNo,
          chequeDate: isoDate(chqDate)!,
          receivedDate: isoDate(sp.paymentDate)!,
          amount: fmtMoney(sp.amount),
          currency: sp.currency,
          bankName: sp.bankName,
          bankBranch: sp.bankBranch,
          drawerName: cust?.name ?? 'Customer',
          drawerCode: cust?.customerCode ?? null,
          drawerId: sp.customerId,
          referenceNo: sp.paymentNo,
          invoiceNo: sp.invoice.invoiceNo,
          isPostDated: chqDate > today,
        });
      }

      for (const fc of finCheques) {
        if (seenFinChequeIds.has(fc.id) || usedFinChequeIds.has(fc.id)) continue;
        // Skip sales_payment-sourced FinCheques whose SalesPayment was already deposited/voided/filtered out
        if (fc.sourceType === 'sales_payment' && fc.sourceId) continue;
        items.push({
          key: `fin_cheque:${fc.id}`,
          sourceType: 'fin_cheque',
          salesPaymentId: null,
          finChequeId: fc.id,
          chequeNo: fc.chequeNo,
          chequeDate: isoDate(fc.chequeDate)!,
          receivedDate: isoDate(fc.issueDate)!,
          amount: fmtMoney(fc.amount),
          currency: fc.currency,
          bankName: fc.drawerBankName,
          bankBranch: fc.drawerBranchName,
          drawerName: fc.payeeName,
          drawerCode: null,
          drawerId: fc.partyId,
          referenceNo: fc.chequeRef,
          invoiceNo: null,
          isPostDated: fc.chequeDate > today,
        });
      }

      const term = q.q?.trim().toLowerCase() ?? '';
      const filtered = term
        ? items.filter(
            (i) =>
              i.chequeNo.toLowerCase().includes(term) ||
              i.drawerName.toLowerCase().includes(term) ||
              (i.drawerCode ?? '').toLowerCase().includes(term) ||
              (i.bankName ?? '').toLowerCase().includes(term) ||
              (i.bankBranch ?? '').toLowerCase().includes(term) ||
              (i.referenceNo ?? '').toLowerCase().includes(term) ||
              (i.invoiceNo ?? '').toLowerCase().includes(term),
          )
        : items;

      filtered.sort((a, b) => a.chequeDate.localeCompare(b.chequeDate) || a.chequeNo.localeCompare(b.chequeNo));

      const totalsMap = new Map<string, { count: number; totalAmount: Prisma.Decimal }>();
      for (const item of filtered) {
        const cur = totalsMap.get(item.currency);
        const amt = D(item.amount);
        if (cur) {
          cur.count += 1;
          cur.totalAmount = cur.totalAmount.add(amt);
        } else {
          totalsMap.set(item.currency, { count: 1, totalAmount: amt });
        }
      }

      const totalsByCurrency = [...totalsMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, agg]) => ({
          currency,
          count: agg.count,
          totalAmount: fmtMoney(agg.totalAmount),
        }));

      return { items: filtered, totalsByCurrency };
    });
  }

  async getPayment(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.supplierPayment.findFirst({
        where: { id, companyId: ctx.companyId },
        include: paymentInclude,
      });
      if (!row || !isBranchInScope(ctx, row.branchId)) throw notFound('Supplier payment');
      return paymentView(row);
    });
  }

  async createPayment(ctx: RequestContext, meta: RequestMetadata, dto: CreateSupplierPaymentDto) {
    const hasChequesBatch = dto.method === 'cheque' && Array.isArray(dto.cheques) && dto.cheques.length > 0;

    type PreparedItem = {
      amount: Prisma.Decimal | null;
      reference: string | null;
      notes: string | null;
      bankAccountId: string | null;
      bankName: string | null;
      bankBranch: string | null;
      chequeNo: string | null;
      chequeDate: Date | null;
      chequeStatus: string | null;
      chequeSource: 'own' | 'party' | null;
      partyChequeSalesPaymentId: string | null;
      partyChequeId: string | null;
    };

    const rawItems: PreparedItem[] = [];
    if (hasChequesBatch) {
      for (const [idx, chq] of dto.cheques!.entries()) {
        const partySalesId = chq.partyChequeSalesPaymentId ?? null;
        const partyFinId = chq.partyChequeId ?? null;
        const inferredSource: 'own' | 'party' =
          chq.chequeSource ?? (partySalesId || partyFinId ? 'party' : 'own');

        let amt: Prisma.Decimal | null = null;
        if (chq.amount !== undefined && chq.amount !== '') {
          amt = D(chq.amount);
          if (amt.lte(ZERO)) throw invalid(`cheques.${idx}.amount`, 'must be greater than zero');
        } else if (inferredSource === 'own') {
          throw invalid(`cheques.${idx}.amount`, 'amount is required');
        }

        if (inferredSource === 'party' && !partySalesId && !partyFinId) {
          throw invalid(`cheques.${idx}.partyChequeSalesPaymentId`, 'Select a customer party cheque');
        }

        rawItems.push({
          amount: amt,
          reference: chq.reference?.trim() || dto.reference?.trim() || null,
          notes: chq.notes?.trim() || dto.notes?.trim() || null,
          bankAccountId: inferredSource === 'party' ? null : (chq.bankAccountId ?? dto.bankAccountId ?? null),
          bankName: chq.bankName ?? dto.bankName ?? null,
          bankBranch: chq.bankBranch ?? dto.bankBranch ?? null,
          chequeNo: chq.chequeNo ?? null,
          chequeDate: chq.chequeDate ? parseDate(chq.chequeDate, `cheques.${idx}.chequeDate`) : null,
          chequeStatus: chq.chequeStatus ?? dto.chequeStatus ?? null,
          chequeSource: inferredSource,
          partyChequeSalesPaymentId: partySalesId,
          partyChequeId: partyFinId,
        });
      }
    } else {
      const partySalesId = dto.method === 'cheque' ? (dto.partyChequeSalesPaymentId ?? null) : null;
      const partyFinId = dto.method === 'cheque' ? (dto.partyChequeId ?? null) : null;
      const inferredSource: 'own' | 'party' | null =
        dto.method === 'cheque'
          ? (dto.chequeSource ?? (partySalesId || partyFinId ? 'party' : 'own'))
          : null;

      let amt: Prisma.Decimal | null = null;
      if (dto.amount !== undefined && dto.amount !== '') {
        amt = D(dto.amount);
        if (amt.lte(ZERO)) throw invalid('amount', 'must be greater than zero');
      } else if (inferredSource !== 'party') {
        throw invalid('amount', 'amount is required');
      }

      if (inferredSource === 'party' && !partySalesId && !partyFinId) {
        throw invalid('partyChequeSalesPaymentId', 'Select a customer party cheque');
      }

      rawItems.push({
        amount: amt,
        reference: dto.reference?.trim() || null,
        notes: dto.notes?.trim() || null,
        bankAccountId: inferredSource === 'party' ? null : (dto.bankAccountId ?? null),
        bankName: dto.bankName ?? null,
        bankBranch: dto.bankBranch ?? null,
        chequeNo: dto.chequeNo ?? null,
        chequeDate: dto.chequeDate ? parseDate(dto.chequeDate, 'chequeDate') : null,
        chequeStatus: dto.chequeStatus ?? null,
        chequeSource: inferredSource,
        partyChequeSalesPaymentId: partySalesId,
        partyChequeId: partyFinId,
      });
    }

    // Prevent using the same party cheque twice in a single batch
    const seenBatchSalesIds = new Set<string>();
    const seenBatchFinIds = new Set<string>();
    for (const [idx, item] of rawItems.entries()) {
      if (item.partyChequeSalesPaymentId) {
        if (seenBatchSalesIds.has(item.partyChequeSalesPaymentId)) {
          throw invalid(`cheques.${idx}.partyChequeSalesPaymentId`, 'Duplicate party cheque selected in the same payment');
        }
        seenBatchSalesIds.add(item.partyChequeSalesPaymentId);
      }
      if (item.partyChequeId) {
        if (seenBatchFinIds.has(item.partyChequeId)) {
          throw invalid(`cheques.${idx}.partyChequeId`, 'Duplicate party cheque selected in the same payment');
        }
        seenBatchFinIds.add(item.partyChequeId);
      }
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.supplierInvoice.findFirst({
        where: { id: dto.supplierInvoiceId, companyId: ctx.companyId },
        select: { id: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Supplier invoice');

      await tx.$queryRaw`SELECT id FROM supplier_invoices WHERE id = ${dto.supplierInvoiceId} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const inv = await tx.supplierInvoice.findFirstOrThrow({
        where: { id: dto.supplierInvoiceId, companyId: ctx.companyId },
        include: { supplier: { select: { id: true, supplierNo: true, name: true } } },
      });

      if (inv.status !== 'approved' && inv.status !== 'partially_paid' && inv.status !== 'paid') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Payments can only be recorded against approved, partially paid, or paid invoices (current: ${inv.status})`,
          409,
        );
      }

      const paymentDate = dto.paymentDate
        ? parseDate(dto.paymentDate, 'paymentDate')
        : parseDate(await companyToday(tx, ctx.companyId), 'paymentDate');

      type ResolvedPaymentItem = {
        amount: Prisma.Decimal;
        reference: string | null;
        notes: string | null;
        chequeSource: 'own' | 'party' | null;
        partyChequeSalesPaymentId: string | null;
        partyChequeId: string | null;
        partyDrawerName: string | null;
        instrument: {
          bankAccountId: string | null;
          bankName: string | null;
          bankBranch: string | null;
          chequeNo: string | null;
          chequeDate: Date | null;
          chequeStatus: string | null;
        };
      };

      const resolvedItems: ResolvedPaymentItem[] = [];
      for (const item of rawItems) {
        if (dto.method === 'cheque' && item.chequeSource === 'party') {
          let linkedSalesPaymentId = item.partyChequeSalesPaymentId;
          let linkedFinChequeId = item.partyChequeId;
          let faceAmount: Prisma.Decimal;
          let currency: string;
          let chequeNo: string;
          let chequeDate: Date;
          let bankName: string | null;
          let bankBranch: string | null;
          let drawerName: string;

          if (linkedSalesPaymentId) {
            await tx.$queryRaw`SELECT id FROM sales_payments WHERE id = ${linkedSalesPaymentId} AND company_id = ${ctx.companyId} FOR UPDATE`;
            const sp = await tx.salesPayment.findFirst({
              where: { id: linkedSalesPaymentId, companyId: ctx.companyId },
            });
            if (!sp || !isBranchInScope(ctx, sp.branchId)) {
              throw new BusinessRuleException('PARTY_CHEQUE_NOT_FOUND', 'Selected customer party cheque was not found', 404);
            }
            if (sp.method !== 'cheque' || sp.status !== 'posted' || sp.chequeStatus !== 'pending') {
              throw new BusinessRuleException(
                'PARTY_CHEQUE_UNAVAILABLE',
                `Customer cheque #${sp.chequeNo ?? ''} is no longer undeposited/available (status: ${sp.status === 'voided' ? 'voided' : (sp.chequeStatus ?? 'unknown')})`,
                409,
              );
            }
            const alreadyUsed = await tx.supplierPayment.findFirst({
              where: { companyId: ctx.companyId, status: 'posted', partyChequeSalesPaymentId: sp.id },
              select: { paymentNo: true },
            });
            if (alreadyUsed) {
              throw new BusinessRuleException(
                'PARTY_CHEQUE_ALREADY_USED',
                `Customer cheque #${sp.chequeNo ?? ''} was already endorsed in payment ${alreadyUsed.paymentNo}`,
                409,
              );
            }
            if (!sp.chequeNo) {
              throw new BusinessRuleException('PARTY_CHEQUE_INVALID', 'Selected customer cheque is missing a cheque number', 422);
            }
            const cust = await tx.crmCustomer.findFirst({
              where: { id: sp.customerId, companyId: ctx.companyId },
              select: { name: true },
            });
            faceAmount = D(sp.amount);
            currency = sp.currency;
            chequeNo = sp.chequeNo;
            chequeDate = sp.chequeDate ?? sp.paymentDate;
            bankName = sp.bankName;
            bankBranch = sp.bankBranch;
            drawerName = cust?.name ?? 'Customer';

            // Find synced FinCheque if any
            if (!linkedFinChequeId) {
              const syncedFc = await tx.finCheque.findFirst({
                where: { companyId: ctx.companyId, sourceType: 'sales_payment', sourceId: sp.id },
                select: { id: true },
              });
              linkedFinChequeId = syncedFc?.id ?? null;
            }
            if (linkedFinChequeId) {
              await tx.$queryRaw`SELECT id FROM fin_cheques WHERE id = ${linkedFinChequeId} AND company_id = ${ctx.companyId} FOR UPDATE`;
              const fc = await tx.finCheque.findFirst({ where: { id: linkedFinChequeId, companyId: ctx.companyId } });
              if (fc && fc.status !== 'pending') {
                throw new BusinessRuleException(
                  'PARTY_CHEQUE_UNAVAILABLE',
                  `Cheque #${fc.chequeNo} is already ${fc.status} in the banking register and cannot be endorsed`,
                  409,
                );
              }
            }
          } else {
            // FinCheque-only incoming cheque
            await tx.$queryRaw`SELECT id FROM fin_cheques WHERE id = ${linkedFinChequeId} AND company_id = ${ctx.companyId} FOR UPDATE`;
            const fc = await tx.finCheque.findFirst({
              where: { id: linkedFinChequeId!, companyId: ctx.companyId },
            });
            if (!fc) {
              throw new BusinessRuleException('PARTY_CHEQUE_NOT_FOUND', 'Selected incoming party cheque was not found', 404);
            }
            if (fc.direction !== 'incoming' || fc.status !== 'pending') {
              throw new BusinessRuleException(
                'PARTY_CHEQUE_UNAVAILABLE',
                `Cheque #${fc.chequeNo} is not an undeposited incoming cheque (status: ${fc.status})`,
                409,
              );
            }
            const alreadyUsed = await tx.supplierPayment.findFirst({
              where: { companyId: ctx.companyId, status: 'posted', partyChequeId: fc.id },
              select: { paymentNo: true },
            });
            if (alreadyUsed) {
              throw new BusinessRuleException(
                'PARTY_CHEQUE_ALREADY_USED',
                `Cheque #${fc.chequeNo} was already endorsed in payment ${alreadyUsed.paymentNo}`,
                409,
              );
            }
            faceAmount = D(fc.amount);
            currency = fc.currency;
            chequeNo = fc.chequeNo;
            chequeDate = fc.chequeDate;
            bankName = fc.drawerBankName;
            bankBranch = fc.drawerBranchName;
            drawerName = fc.payeeName;

            if (fc.sourceType === 'sales_payment' && fc.sourceId) {
              linkedSalesPaymentId = fc.sourceId;
              await tx.$queryRaw`SELECT id FROM sales_payments WHERE id = ${linkedSalesPaymentId} AND company_id = ${ctx.companyId} FOR UPDATE`;
            }
          }

          if (currency !== inv.currency) {
            throw new BusinessRuleException(
              'CURRENCY_MISMATCH',
              `Party cheque #${chequeNo} currency (${currency}) does not match supplier invoice currency (${inv.currency})`,
              422,
            );
          }

          if (item.amount !== null && !item.amount.eq(faceAmount)) {
            throw new BusinessRuleException(
              'PARTY_CHEQUE_AMOUNT_MISMATCH',
              `Party cheque #${chequeNo} must be applied for its exact face value (${currency} ${fmtMoney(faceAmount)})`,
              422,
            );
          }

          resolvedItems.push({
            amount: faceAmount,
            reference: item.reference,
            notes: item.notes,
            chequeSource: 'party',
            partyChequeSalesPaymentId: linkedSalesPaymentId,
            partyChequeId: linkedFinChequeId,
            partyDrawerName: drawerName,
            instrument: {
              bankAccountId: null,
              bankName,
              bankBranch,
              chequeNo,
              chequeDate,
              chequeStatus: item.chequeStatus || 'endorsed',
            },
          });
        } else {
          const instrument = await this.resolvePaymentInstrument(tx, ctx.companyId, {
            method: dto.method,
            paymentDate,
            bankAccountId: item.bankAccountId,
            bankName: item.bankName,
            bankBranch: item.bankBranch,
            chequeNo: item.chequeNo,
            chequeDate: item.chequeDate,
            chequeStatus: item.chequeStatus,
          });
          resolvedItems.push({
            amount: item.amount!,
            reference: item.reference,
            notes: item.notes,
            chequeSource: dto.method === 'cheque' ? 'own' : null,
            partyChequeSalesPaymentId: null,
            partyChequeId: null,
            partyDrawerName: null,
            instrument,
          });
        }
      }

      const totalAmount = resolvedItems.reduce((acc, item) => acc.add(item.amount), ZERO);
      const newPaid = D(inv.paidAmount).add(totalAmount);
      const nextStatus = newPaid.gte(D(inv.totalAmount)) ? 'paid' : 'partially_paid';

      await tx.supplierInvoice.update({
        where: { id: inv.id },
        data: {
          paidAmount: newPaid,
          status: nextStatus,
          version: { increment: 1 },
        },
      });

      const createdViews: ReturnType<typeof paymentView>[] = [];
      for (const item of resolvedItems) {
        const seq = await this.sequences.next(tx, ctx.companyId, 'supplier_payment', paymentDate);
        const created = await tx.supplierPayment.create({
          data: {
            companyId: ctx.companyId,
            branchId: inv.branchId,
            paymentNo: seq.formatted,
            supplierId: inv.supplierId,
            supplierInvoiceId: inv.id,
            paymentDate,
            amount: item.amount,
            currency: inv.currency,
            method: dto.method,
            reference: item.reference,
            bankAccountId: item.instrument.bankAccountId,
            bankName: item.instrument.bankName,
            bankBranch: item.instrument.bankBranch,
            chequeNo: item.instrument.chequeNo,
            chequeDate: item.instrument.chequeDate,
            chequeStatus: item.instrument.chequeStatus,
            chequeSource: item.chequeSource,
            partyChequeSalesPaymentId: item.partyChequeSalesPaymentId,
            partyChequeId: item.partyChequeId,
            partyDrawerName: item.partyDrawerName,
            notes: item.notes,
            status: 'posted',
            createdBy: ctx.userId,
          },
          include: paymentInclude,
        });

        // Mark linked customer/incoming party cheque as endorsed to this vendor
        if (item.chequeSource === 'party') {
          if (item.partyChequeSalesPaymentId) {
            await tx.salesPayment.update({
              where: { id: item.partyChequeSalesPaymentId },
              data: {
                chequeStatus: 'endorsed',
                endorsedToSupplierId: inv.supplierId,
                endorsedToSupplierName: inv.supplier.name,
                version: { increment: 1 },
              },
            });
          }
          if (item.partyChequeId) {
            await tx.finCheque.update({
              where: { id: item.partyChequeId },
              data: {
                status: 'endorsed',
                endorsedToSupplierId: inv.supplierId,
                endorsedToName: inv.supplier.name,
                endorsedDate: paymentDate,
                endorsedPaymentId: created.id,
                version: { increment: 1 },
              },
            });
          }
        }

        await this.outbox.publishInTx(tx, {
          companyId: ctx.companyId,
          type: 'supplier_payment.posted',
          payload: {
            id: created.id,
            sourceId: created.id,
            paymentId: created.id,
            paymentNo: created.paymentNo,
            supplierId: created.supplierId,
            supplierInvoiceId: created.supplierInvoiceId,
            invoiceNo: inv.invoiceNo,
            branchId: created.branchId,
            date: isoDate(created.paymentDate),
            entryDate: isoDate(created.paymentDate),
            currency: created.currency,
            amount: fmtMoney(created.amount),
            method: created.method,
            reference: created.reference,
            bankName: created.bankName,
            chequeNo: created.chequeNo,
            chequeDate: isoDate(created.chequeDate),
            chequeStatus: created.chequeStatus,
            chequeSource: created.chequeSource,
            partyDrawerName: created.partyDrawerName,
            invoiceStatusAfter: nextStatus,
          },
        });

        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'procurement',
            action: 'record_supplier_payment',
            entityType: 'supplier_payment',
            entityId: created.id,
            before: { invoiceStatus: inv.status, paidAmount: fmtMoney(inv.paidAmount) },
            after: {
              paymentNo: created.paymentNo,
              invoiceNo: inv.invoiceNo,
              amount: fmtMoney(created.amount),
              method: created.method,
              reference: created.reference,
              bankName: created.bankName,
              chequeNo: created.chequeNo,
              chequeDate: isoDate(created.chequeDate),
              chequeStatus: created.chequeStatus,
              chequeSource: created.chequeSource,
              partyDrawerName: created.partyDrawerName,
              invoiceStatus: nextStatus,
              paidAmount: fmtMoney(newPaid),
            },
          }),
        );

        createdViews.push(paymentView(created));
      }

      const first = createdViews[0]!;
      return createdViews.length > 1
        ? { ...first, payments: createdViews, count: createdViews.length }
        : first;
    });
  }

  async updatePayment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateSupplierPaymentDto) {
    const nextAmount = dto.amount !== undefined ? D(dto.amount) : undefined;
    if (nextAmount !== undefined && nextAmount.lte(ZERO)) throw invalid('amount', 'must be greater than zero');
    const parsedPayDate = dto.paymentDate !== undefined ? parseDate(dto.paymentDate, 'paymentDate') : undefined;
    const parsedChequeDate =
      dto.chequeDate === undefined ? undefined : dto.chequeDate === null ? null : parseDate(dto.chequeDate, 'chequeDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.supplierPayment.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, supplierInvoiceId: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Supplier payment');

      await tx.$queryRaw`SELECT id FROM supplier_invoices WHERE id = ${prelim.supplierInvoiceId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM supplier_payments WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const existing = await tx.supplierPayment.findFirstOrThrow({
        where: { id, companyId: ctx.companyId },
        include: paymentInclude,
      });
      if (existing.version !== dto.version) throw versionMismatch();
      if (existing.status !== 'posted') {
        throw new BusinessRuleException('INVALID_STATE', `Only posted payments can be updated (current: ${existing.status})`, 409);
      }

      const inv = await tx.supplierInvoice.findFirstOrThrow({
        where: { id: existing.supplierInvoiceId, companyId: ctx.companyId },
      });

      const finalAmount = nextAmount ?? D(existing.amount);
      const finalPaymentDate = parsedPayDate ?? existing.paymentDate;
      const finalMethod = dto.method ?? existing.method;

      if (existing.chequeSource === 'party') {
        if (finalMethod !== 'cheque') {
          throw new BusinessRuleException(
            'PARTY_CHEQUE_IMMUTABLE',
            'Cannot change payment method on an endorsed party cheque. Void this payment to release the customer cheque first.',
            422,
          );
        }
        if (!finalAmount.eq(D(existing.amount))) {
          throw new BusinessRuleException(
            'PARTY_CHEQUE_IMMUTABLE',
            'Cannot change the amount of an endorsed party cheque. Void this payment to release the customer cheque first.',
            422,
          );
        }
        if (dto.chequeNo !== undefined && (dto.chequeNo?.trim() || null) !== existing.chequeNo) {
          throw new BusinessRuleException(
            'PARTY_CHEQUE_IMMUTABLE',
            'Cannot change the cheque number of an endorsed party cheque. Void and re-record instead.',
            422,
          );
        }
      }

      const instrument =
        existing.chequeSource === 'party'
          ? {
              bankAccountId: null,
              bankName: existing.bankName,
              bankBranch: existing.bankBranch,
              chequeNo: existing.chequeNo,
              chequeDate: existing.chequeDate,
              chequeStatus: dto.chequeStatus !== undefined ? (dto.chequeStatus || 'endorsed') : existing.chequeStatus,
            }
          : await this.resolvePaymentInstrument(tx, ctx.companyId, {
              method: finalMethod,
              paymentDate: finalPaymentDate,
              bankAccountId: dto.bankAccountId !== undefined ? dto.bankAccountId : existing.bankAccountId,
              bankName: dto.bankName !== undefined ? dto.bankName : existing.bankName,
              bankBranch: dto.bankBranch !== undefined ? dto.bankBranch : existing.bankBranch,
              chequeNo: dto.chequeNo !== undefined ? dto.chequeNo : existing.chequeNo,
              chequeDate: parsedChequeDate !== undefined ? parsedChequeDate : existing.chequeDate,
              chequeStatus: dto.chequeStatus !== undefined ? dto.chequeStatus : existing.chequeStatus,
            });

      let newPaid = D(inv.paidAmount);
      let nextInvStatus = inv.status;
      if (!finalAmount.eq(D(existing.amount))) {
        const basePaid = D(inv.paidAmount).sub(D(existing.amount));
        const clampedBase = basePaid.lt(ZERO) ? ZERO : basePaid;
        newPaid = clampedBase.add(finalAmount);
        nextInvStatus = newPaid.gte(D(inv.totalAmount)) ? 'paid' : newPaid.gt(ZERO) ? 'partially_paid' : 'approved';
        await tx.supplierInvoice.update({
          where: { id: inv.id },
          data: {
            paidAmount: newPaid,
            status: nextInvStatus,
            version: { increment: 1 },
          },
        });
      }

      const nextChequeSource =
        finalMethod === 'cheque' ? (existing.chequeSource ?? 'own') : null;

      const updated = await tx.supplierPayment.update({
        where: { id: existing.id },
        data: {
          amount: finalAmount,
          paymentDate: finalPaymentDate,
          method: finalMethod,
          ...(dto.reference !== undefined ? { reference: dto.reference?.trim() || null } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          bankAccountId: instrument.bankAccountId,
          bankName: instrument.bankName,
          bankBranch: instrument.bankBranch,
          chequeNo: instrument.chequeNo,
          chequeDate: instrument.chequeDate,
          chequeStatus: instrument.chequeStatus,
          chequeSource: nextChequeSource,
          version: { increment: 1 },
        },
        include: paymentInclude,
      });

      // Sync party cheque status changes (e.g. cleared / bounced) back to the linked SalesPayment & FinCheque
      if (existing.chequeSource === 'party' && instrument.chequeStatus && instrument.chequeStatus !== existing.chequeStatus) {
        const syncedStatus = instrument.chequeStatus === 'pending' ? 'endorsed' : instrument.chequeStatus;
        if (existing.partyChequeSalesPaymentId) {
          await tx.salesPayment.updateMany({
            where: { id: existing.partyChequeSalesPaymentId, companyId: ctx.companyId },
            data: { chequeStatus: syncedStatus, version: { increment: 1 } },
          });
        }
        if (existing.partyChequeId) {
          await tx.finCheque.updateMany({
            where: { id: existing.partyChequeId, companyId: ctx.companyId },
            data: { status: syncedStatus, version: { increment: 1 } },
          });
        }
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'update_supplier_payment',
          entityType: 'supplier_payment',
          entityId: updated.id,
          before: paymentView(existing),
          after: paymentView(updated),
        }),
      );

      return paymentView(updated);
    });
  }

  async voidPayment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VoidSupplierPaymentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.supplierPayment.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, supplierInvoiceId: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Supplier payment');

      // Lock invoice first, then payment (consistent lock ordering with createPayment)
      await tx.$queryRaw`SELECT id FROM supplier_invoices WHERE id = ${prelim.supplierInvoiceId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM supplier_payments WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const payment = await tx.supplierPayment.findFirstOrThrow({
        where: { id, companyId: ctx.companyId },
        include: paymentInclude,
      });
      if (dto.version !== undefined && payment.version !== dto.version) throw versionMismatch();
      if (payment.status !== 'posted') {
        throw new BusinessRuleException('INVALID_STATE', `Only posted payments can be voided (current: ${payment.status})`, 409);
      }

      const inv = await tx.supplierInvoice.findFirstOrThrow({
        where: { id: payment.supplierInvoiceId, companyId: ctx.companyId },
      });
      const rawPaid = D(inv.paidAmount).sub(D(payment.amount));
      const newPaid = rawPaid.lt(ZERO) ? ZERO : rawPaid;
      const nextStatus = newPaid.gte(D(inv.totalAmount)) ? 'paid' : newPaid.eq(ZERO) ? 'approved' : 'partially_paid';

      await tx.supplierInvoice.update({
        where: { id: inv.id },
        data: {
          paidAmount: newPaid,
          status: nextStatus,
          version: { increment: 1 },
        },
      });

      const updated = await tx.supplierPayment.update({
        where: { id: payment.id },
        data: {
          status: 'voided',
          voidedAt: new Date(),
          version: { increment: 1 },
        },
        include: paymentInclude,
      });

      // Release endorsed party cheque back to undeposited ("pending") so it can be deposited or re-endorsed
      if (payment.chequeSource === 'party') {
        if (payment.partyChequeSalesPaymentId) {
          await tx.salesPayment.updateMany({
            where: {
              id: payment.partyChequeSalesPaymentId,
              companyId: ctx.companyId,
              status: 'posted',
              chequeStatus: { in: ['endorsed', 'bounced', 'cleared'] },
            },
            data: {
              chequeStatus: 'pending',
              endorsedToSupplierId: null,
              endorsedToSupplierName: null,
              version: { increment: 1 },
            },
          });
        }
        if (payment.partyChequeId) {
          await tx.finCheque.updateMany({
            where: {
              id: payment.partyChequeId,
              companyId: ctx.companyId,
              status: { in: ['endorsed', 'bounced', 'cleared'] },
            },
            data: {
              status: 'pending',
              endorsedToSupplierId: null,
              endorsedToName: null,
              endorsedDate: null,
              endorsedPaymentId: null,
              version: { increment: 1 },
            },
          });
        }
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'procurement',
          action: 'void_supplier_payment',
          entityType: 'supplier_payment',
          entityId: payment.id,
          before: { status: 'posted', invoiceStatus: inv.status, paidAmount: fmtMoney(inv.paidAmount) },
          after: {
            status: 'voided',
            reason: dto.reason?.trim() || null,
            invoiceStatus: nextStatus,
            paidAmount: fmtMoney(newPaid),
            partyChequeReleased: payment.chequeSource === 'party',
          },
        }),
      );

      return paymentView(updated);
    });
  }
}
