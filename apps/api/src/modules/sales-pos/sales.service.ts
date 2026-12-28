import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { CustomersService } from '../crm/customers.service';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { WorkflowOutcome } from '../workflows/workflow.registry';
import { WorkflowsService } from '../workflows/workflows.service';
import {
  ConvertQuotationDto,
  CreateCreditNoteDto,
  CreateDeliveryDto,
  CreateInvoiceDto,
  CreateQuotationDto,
  CreateSalesOrderDto,
  CreateSalesPaymentDto,
  CustomerStatementQueryDto,
  IssueInvoiceDto,
  ListCreditNotesDto,
  ListDeliveriesDto,
  ListInvoicesDto,
  ListQuotationsDto,
  ListSalesOrdersDto,
  ListSalesPaymentsDto,
  SalesInvoiceLineDto,
  SalesLineDto,
  UpdateInvoiceDto,
  UpdateQuotationDto,
  UpdateSalesOrderDto,
  UpdateSalesPaymentDto,
  VersionActionDto,
  VoidSalesPaymentDto,
} from './dto/sales.dto';
import {
  buildCustomerStatement,
  calculateCommission,
  calculateDocumentTotals,
  computeCustomerBalances,
  D,
  fmtMoney,
  fmtQty,
  fmtRate,
  round4,
  ZERO,
} from './sales-pos.logic';
import {
  assertActiveWarehouse,
  assertBranch,
  branchScope,
  companyToday,
  effectiveVariantCost,
  effectiveVariantPrice,
  invalid,
  isBranchInScope,
  isoDate,
  loadActiveVariants,
  parseDate,
  SALES_QUOTATION_ENTITY,
  Tx,
} from './sales-pos.shared';

// ------------------------------------------------------------------ Views

const quoteInclude = {
  lines: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.SalesQuotationInclude;
type QuoteRow = Prisma.SalesQuotationGetPayload<{ include: typeof quoteInclude }>;

const orderInclude = {
  lines: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.SalesOrderInclude;
type OrderRow = Prisma.SalesOrderGetPayload<{ include: typeof orderInclude }>;

const deliveryInclude = {
  lines: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.SalesDeliveryInclude;
type DeliveryRow = Prisma.SalesDeliveryGetPayload<{ include: typeof deliveryInclude }>;

const invoiceInclude = {
  lines: { orderBy: { id: 'asc' as const } },
  creditNotes: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.SalesInvoiceInclude;
type InvoiceRow = Prisma.SalesInvoiceGetPayload<{ include: typeof invoiceInclude }>;

function quotationView(q: QuoteRow) {
  return {
    id: q.id,
    branchId: q.branchId,
    quoteNo: q.quoteNo,
    customerId: q.customerId,
    quoteDate: isoDate(q.quoteDate),
    validUntil: isoDate(q.validUntil),
    currency: q.currency,
    subtotal: fmtMoney(q.subtotal),
    discountAmount: fmtMoney(q.discountAmount),
    taxAmount: fmtMoney(q.taxAmount),
    totalAmount: fmtMoney(q.totalAmount),
    status: q.status,
    workflowInstanceId: q.workflowInstanceId,
    salesRepId: q.salesRepId,
    notes: q.notes,
    version: q.version,
    createdBy: q.createdBy,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
    lines: q.lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      description: l.description,
      qty: fmtQty(l.qty),
      unitPrice: fmtMoney(l.unitPrice),
      discountPercent: fmtRate(l.discountPercent),
      taxRate: fmtRate(l.taxRate),
      lineTotal: fmtMoney(l.lineTotal),
    })),
  };
}

function orderView(o: OrderRow) {
  return {
    id: o.id,
    branchId: o.branchId,
    orderNo: o.orderNo,
    quotationId: o.quotationId,
    customerId: o.customerId,
    warehouseId: o.warehouseId,
    orderDate: isoDate(o.orderDate),
    currency: o.currency,
    subtotal: fmtMoney(o.subtotal),
    discountAmount: fmtMoney(o.discountAmount),
    taxAmount: fmtMoney(o.taxAmount),
    totalAmount: fmtMoney(o.totalAmount),
    status: o.status,
    salesRepId: o.salesRepId,
    commissionRate: fmtRate(o.commissionRate),
    notes: o.notes,
    version: o.version,
    createdBy: o.createdBy,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    lines: o.lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      description: l.description,
      qtyOrdered: fmtQty(l.qtyOrdered),
      qtyDelivered: fmtQty(l.qtyDelivered),
      reservationId: l.reservationId,
      unitPrice: fmtMoney(l.unitPrice),
      discountPercent: fmtRate(l.discountPercent),
      taxRate: fmtRate(l.taxRate),
      lineTotal: fmtMoney(l.lineTotal),
    })),
  };
}

function deliveryView(d: DeliveryRow) {
  return {
    id: d.id,
    branchId: d.branchId,
    deliveryNo: d.deliveryNo,
    salesOrderId: d.salesOrderId,
    warehouseId: d.warehouseId,
    deliveryDate: isoDate(d.deliveryDate),
    status: d.status,
    notes: d.notes,
    createdBy: d.createdBy,
    createdAt: d.createdAt,
    lines: d.lines.map((l) => ({
      id: l.id,
      salesOrderLineId: l.salesOrderLineId,
      variantId: l.variantId,
      qtyDelivered: fmtQty(l.qtyDelivered),
      unitCost: fmtMoney(l.unitCost),
    })),
  };
}

function creditNoteView(cn: Prisma.SalesCreditNoteGetPayload<object>) {
  return {
    id: cn.id,
    branchId: cn.branchId,
    creditNo: cn.creditNo,
    invoiceId: cn.invoiceId,
    customerId: cn.customerId,
    creditDate: isoDate(cn.creditDate),
    reason: cn.reason,
    totalAmount: fmtMoney(cn.totalAmount),
    restock: cn.restock,
    warehouseId: cn.warehouseId,
    lines: cn.lines,
    createdBy: cn.createdBy,
    createdAt: cn.createdAt,
  };
}

function invoiceView(inv: InvoiceRow) {
  const rawBalance = D(inv.totalAmount).sub(D(inv.paidAmount));
  const isOverpaid = rawBalance.lt(ZERO);
  return {
    id: inv.id,
    branchId: inv.branchId,
    invoiceNo: inv.invoiceNo,
    salesOrderId: inv.salesOrderId,
    customerId: inv.customerId,
    invoiceDate: isoDate(inv.invoiceDate),
    dueDate: isoDate(inv.dueDate),
    currency: inv.currency,
    subtotal: fmtMoney(inv.subtotal),
    discountAmount: fmtMoney(inv.discountAmount),
    taxAmount: fmtMoney(inv.taxAmount),
    totalAmount: fmtMoney(inv.totalAmount),
    paidAmount: fmtMoney(inv.paidAmount),
    balanceDue: fmtMoney(isOverpaid ? ZERO : rawBalance),
    overpaidAmount: fmtMoney(isOverpaid ? rawBalance.abs() : ZERO),
    isOverpaid,
    status: inv.status,
    salesRepId: inv.salesRepId,
    commissionAmt: fmtMoney(inv.commissionAmt),
    issuedAt: inv.issuedAt,
    version: inv.version,
    createdBy: inv.createdBy,
    createdAt: inv.createdAt,
    updatedAt: inv.updatedAt,
    lines: inv.lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      description: l.description,
      qty: fmtQty(l.qty),
      unitPrice: fmtMoney(l.unitPrice),
      discountPercent: fmtRate(l.discountPercent),
      taxRate: fmtRate(l.taxRate),
      lineTotal: fmtMoney(l.lineTotal),
    })),
    creditNotes: inv.creditNotes.map(creditNoteView),
  };
}

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly outbox: OutboxService,
    private readonly workflows: WorkflowsService,
    private readonly customers: CustomersService,
    private readonly stock: StockLedgerService,
  ) {}

  // ================================================================ Helpers

  private async prepareVariantLines(
    tx: Tx,
    companyId: string,
    rawLines: readonly SalesLineDto[],
    cartDiscount: { amount?: string; percent?: string },
  ) {
    const variantMap = await loadActiveVariants(
      tx,
      companyId,
      rawLines.map((l) => l.variantId),
    );
    const calcInputs = rawLines.map((l, idx) => {
      const v = variantMap.get(l.variantId)!;
      const qty = D(l.qty);
      if (qty.lte(ZERO)) throw invalid(`lines.${idx}.qty`, 'qty must be positive');
      const unitPrice = l.unitPrice !== undefined ? D(l.unitPrice) : effectiveVariantPrice(v);
      const discountPercent = l.discountPercent !== undefined ? D(l.discountPercent) : ZERO;
      const taxRate = l.taxRate !== undefined ? D(l.taxRate) : ZERO;
      if (discountPercent.gt(100)) throw invalid(`lines.${idx}.discountPercent`, 'must be <= 100');
      if (taxRate.gt(100)) throw invalid(`lines.${idx}.taxRate`, 'must be <= 100');
      return {
        variant: v,
        description: l.description?.trim() || v.name,
        qty,
        unitPrice,
        discountPercent,
        taxRate,
      };
    });

    let totals;
    try {
      totals = calculateDocumentTotals(calcInputs, cartDiscount);
    } catch (e) {
      throw new BusinessRuleException('INVALID_TOTALS', (e as Error).message, 422);
    }

    return {
      totals,
      rows: calcInputs.map((c, idx) => ({
        variantId: c.variant.id,
        description: c.description,
        qty: c.qty,
        unitPrice: c.unitPrice,
        discountPercent: c.discountPercent,
        taxRate: c.taxRate,
        lineTotal: totals.lines[idx]!.lineTotal,
      })),
    };
  }

  private async prepareInvoiceLines(
    tx: Tx,
    companyId: string,
    rawLines: readonly SalesInvoiceLineDto[],
    cartDiscount: { amount?: string; percent?: string },
  ) {
    const variantIds = rawLines.map((l) => l.variantId).filter((v): v is string => !!v);
    if (variantIds.length > 0) await loadActiveVariants(tx, companyId, variantIds);

    const calcInputs = rawLines.map((l, idx) => {
      const qty = D(l.qty);
      if (qty.lte(ZERO)) throw invalid(`lines.${idx}.qty`, 'qty must be positive');
      const unitPrice = D(l.unitPrice);
      const discountPercent = l.discountPercent !== undefined ? D(l.discountPercent) : ZERO;
      const taxRate = l.taxRate !== undefined ? D(l.taxRate) : ZERO;
      if (discountPercent.gt(100)) throw invalid(`lines.${idx}.discountPercent`, 'must be <= 100');
      if (taxRate.gt(100)) throw invalid(`lines.${idx}.taxRate`, 'must be <= 100');
      return {
        variantId: l.variantId ?? null,
        description: l.description.trim(),
        qty,
        unitPrice,
        discountPercent,
        taxRate,
      };
    });

    let totals;
    try {
      totals = calculateDocumentTotals(calcInputs, cartDiscount);
    } catch (e) {
      throw new BusinessRuleException('INVALID_TOTALS', (e as Error).message, 422);
    }

    return {
      totals,
      rows: calcInputs.map((c, idx) => ({
        variantId: c.variantId,
        description: c.description,
        qty: c.qty,
        unitPrice: c.unitPrice,
        discountPercent: c.discountPercent,
        taxRate: c.taxRate,
        lineTotal: totals.lines[idx]!.lineTotal,
      })),
    };
  }

  // ================================================================ Quotations (QT-)

  async listQuotations(ctx: RequestContext, q: ListQuotationsDto) {
    const where: Prisma.SalesQuotationWhereInput = {
      companyId: ctx.companyId,
      AND: [branchScope(ctx)],
      ...(q.status ? { status: q.status } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.q ? { quoteNo: { contains: q.q } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['quoteNo', 'quoteDate', 'validUntil', 'totalAmount', 'status', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.salesQuotation.findMany({ where, include: quoteInclude, orderBy, ...pageArgs(q) }),
        tx.salesQuotation.count({ where }),
      ]);
      return toPage(rows.map(quotationView), total, q);
    });
  }

  async getQuotation(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.salesQuotation.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: quoteInclude,
      });
      if (!row) throw notFound('Sales quotation');
      return quotationView(row);
    });
  }

  async createQuotation(ctx: RequestContext, meta: RequestMetadata, dto: CreateQuotationDto) {
    const quoteDate = parseDate(dto.quoteDate, 'quoteDate');
    const validUntil = parseDate(dto.validUntil, 'validUntil');
    if (validUntil.getTime() < quoteDate.getTime()) {
      throw new BusinessRuleException('INVALID_DATE_RANGE', 'validUntil cannot be earlier than quoteDate', 422);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await assertBranch(tx, ctx, dto.branchId);
      await this.customers.assertActive(tx, ctx.companyId, dto.customerId);
      const { totals, rows } = await this.prepareVariantLines(tx, ctx.companyId, dto.lines, {
        amount: dto.cartDiscountAmount,
        percent: dto.cartDiscountPercent,
      });
      const { formatted: quoteNo } = await this.sequences.next(tx, ctx.companyId, 'sales_quotation', quoteDate);

      const created = await tx.salesQuotation.create({
        data: {
          companyId: ctx.companyId,
          branchId: dto.branchId ?? null,
          quoteNo,
          customerId: dto.customerId,
          quoteDate,
          validUntil,
          currency: dto.currency,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          status: 'draft',
          salesRepId: dto.salesRepId ?? null,
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          lines: {
            create: rows.map((r) => ({
              companyId: ctx.companyId,
              variantId: r.variantId,
              description: r.description,
              qty: r.qty,
              unitPrice: r.unitPrice,
              discountPercent: r.discountPercent,
              taxRate: r.taxRate,
              lineTotal: r.lineTotal,
            })),
          },
        },
        include: quoteInclude,
      });

      const view = quotationView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'create_quotation',
          entityType: 'sales_quotation',
          entityId: created.id,
          after: { quoteNo: created.quoteNo, customerId: created.customerId, totalAmount: view.totalAmount, status: created.status },
        }),
      );
      return view;
    });
  }

  async updateQuotation(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateQuotationDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.salesQuotation.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: quoteInclude,
      });
      if (!before) throw notFound('Sales quotation');
      if (before.status !== 'draft' && before.status !== 'rejected') {
        throw new BusinessRuleException('INVALID_STATE', `Quotation in status "${before.status}" cannot be edited`, 409);
      }

      const validUntil = dto.validUntil !== undefined ? parseDate(dto.validUntil, 'validUntil') : before.validUntil;
      if (validUntil.getTime() < before.quoteDate.getTime()) {
        throw new BusinessRuleException('INVALID_DATE_RANGE', 'validUntil cannot be earlier than quoteDate', 422);
      }

      let totalPatch: Prisma.SalesQuotationUpdateManyMutationInput = {};
      let preparedRows:
        | {
            variantId: string;
            description: string;
            qty: Prisma.Decimal;
            unitPrice: Prisma.Decimal;
            discountPercent: Prisma.Decimal;
            taxRate: Prisma.Decimal;
            lineTotal: Prisma.Decimal;
          }[]
        | null = null;

      if (dto.lines) {
        const prepared = await this.prepareVariantLines(tx, ctx.companyId, dto.lines, {
          amount: dto.cartDiscountAmount,
          percent: dto.cartDiscountPercent,
        });
        preparedRows = prepared.rows;
        totalPatch = {
          subtotal: prepared.totals.subtotal,
          discountAmount: prepared.totals.discountAmount,
          taxAmount: prepared.totals.taxAmount,
          totalAmount: prepared.totals.totalAmount,
        };
      }

      const res = await tx.salesQuotation.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          validUntil,
          ...(dto.salesRepId !== undefined ? { salesRepId: dto.salesRepId } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          ...totalPatch,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      if (preparedRows) {
        await tx.salesQuotationLine.deleteMany({ where: { quotationId: id, companyId: ctx.companyId } });
        await tx.salesQuotationLine.createMany({
          data: preparedRows.map((r) => ({
            companyId: ctx.companyId,
            quotationId: id,
            variantId: r.variantId,
            description: r.description,
            qty: r.qty,
            unitPrice: r.unitPrice,
            discountPercent: r.discountPercent,
            taxRate: r.taxRate,
            lineTotal: r.lineTotal,
          })),
        });
      }

      const after = await tx.salesQuotation.findUniqueOrThrow({ where: { id }, include: quoteInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'update_quotation',
          entityType: 'sales_quotation',
          entityId: id,
          before: { totalAmount: fmtMoney(before.totalAmount), validUntil: isoDate(before.validUntil) },
          after: { totalAmount: fmtMoney(after.totalAmount), validUntil: isoDate(after.validUntil) },
        }),
      );
      return quotationView(after);
    });
  }

  async submitQuotation(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_quotations WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const quote = await tx.salesQuotation.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: quoteInclude,
      });
      if (!quote) throw notFound('Sales quotation');
      if (dto.version !== undefined && quote.version !== dto.version) throw versionMismatch();
      if (quote.status !== 'draft' && quote.status !== 'rejected') {
        throw new BusinessRuleException('INVALID_STATE', `Quotation in status "${quote.status}" cannot be submitted`, 409);
      }

      await tx.salesQuotation.update({
        where: { id },
        data: { status: 'pending_approval', version: { increment: 1 } },
      });

      const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, SALES_QUOTATION_ENTITY);
      if (hasWorkflow) {
        const inst = await this.workflows.submit(
          tx,
          { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId },
          {
            companyId: ctx.companyId,
            entityType: SALES_QUOTATION_ENTITY,
            entityId: quote.id,
            entityLabel: `Sales quotation ${quote.quoteNo}`,
            context: {
              quoteNo: quote.quoteNo,
              customerId: quote.customerId,
              subtotal: fmtMoney(quote.subtotal),
              discountAmount: fmtMoney(quote.discountAmount),
              totalAmount: fmtMoney(quote.totalAmount),
            },
          },
        );
        await tx.salesQuotation.update({
          where: { id },
          data: { workflowInstanceId: inst.id },
        });
      }

      const after = await tx.salesQuotation.findUniqueOrThrow({ where: { id }, include: quoteInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'submit_quotation',
          entityType: 'sales_quotation',
          entityId: id,
          before: { status: quote.status },
          after: { status: after.status, workflowInstanceId: after.workflowInstanceId },
        }),
      );
      return quotationView(after);
    });
  }

  async approveQuotation(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_quotations WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const quote = await tx.salesQuotation.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: quoteInclude,
      });
      if (!quote) throw notFound('Sales quotation');
      if (dto.version !== undefined && quote.version !== dto.version) throw versionMismatch();
      if (quote.workflowInstanceId) {
        throw new BusinessRuleException(
          'WORKFLOW_MANAGED',
          'This quotation is governed by an active approval workflow; act on it via /workflows/instances',
          409,
        );
      }
      if (quote.status !== 'draft' && quote.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Quotation in status "${quote.status}" cannot be approved`, 409);
      }

      const after = await tx.salesQuotation.update({
        where: { id },
        data: { status: 'approved', version: { increment: 1 } },
        include: quoteInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'approve_quotation',
          entityType: 'sales_quotation',
          entityId: id,
          before: { status: quote.status },
          after: { status: 'approved' },
        }),
      );
      return quotationView(after);
    });
  }

  async rejectQuotation(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_quotations WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const quote = await tx.salesQuotation.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: quoteInclude,
      });
      if (!quote) throw notFound('Sales quotation');
      if (dto.version !== undefined && quote.version !== dto.version) throw versionMismatch();
      if (quote.workflowInstanceId) {
        throw new BusinessRuleException(
          'WORKFLOW_MANAGED',
          'This quotation is governed by an active approval workflow; act on it via /workflows/instances',
          409,
        );
      }
      if (quote.status !== 'pending_approval') {
        throw new BusinessRuleException('INVALID_STATE', `Only pending_approval quotations can be rejected`, 409);
      }

      const after = await tx.salesQuotation.update({
        where: { id },
        data: { status: 'rejected', version: { increment: 1 } },
        include: quoteInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'reject_quotation',
          entityType: 'sales_quotation',
          entityId: id,
          before: { status: quote.status },
          after: { status: 'rejected', reason: dto.reason ?? null },
        }),
      );
      return quotationView(after);
    });
  }

  async cancelQuotation(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_quotations WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const quote = await tx.salesQuotation.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: quoteInclude,
      });
      if (!quote) throw notFound('Sales quotation');
      if (dto.version !== undefined && quote.version !== dto.version) throw versionMismatch();
      if (quote.status === 'converted' || quote.status === 'cancelled') {
        throw new BusinessRuleException('INVALID_STATE', `Quotation in status "${quote.status}" cannot be cancelled`, 409);
      }

      const after = await tx.salesQuotation.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: quoteInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'cancel_quotation',
          entityType: 'sales_quotation',
          entityId: id,
          before: { status: quote.status },
          after: { status: 'cancelled', reason: dto.reason ?? null },
        }),
      );
      return quotationView(after);
    });
  }

  /** WorkflowEngine callbacks for `sales_quotation`. */
  readonly onQuotationWorkflowApproved = async (tx: Tx, outcome: WorkflowOutcome): Promise<void> => {
    const q = await tx.salesQuotation.findFirst({ where: { id: outcome.entityId, companyId: outcome.companyId } });
    if (!q || q.status !== 'pending_approval') return;
    await tx.salesQuotation.update({
      where: { id: q.id },
      data: { status: 'approved', version: { increment: 1 } },
    });
    await this.audit.recordInTx(tx, {
      companyId: outcome.companyId,
      userId: null,
      module: 'sales',
      action: 'workflow_approve_quotation',
      entityType: 'sales_quotation',
      entityId: q.id,
      before: { status: q.status },
      after: { status: 'approved', workflowInstanceId: outcome.instanceId },
    });
  };

  readonly onQuotationWorkflowRejected = async (tx: Tx, outcome: WorkflowOutcome): Promise<void> => {
    const q = await tx.salesQuotation.findFirst({ where: { id: outcome.entityId, companyId: outcome.companyId } });
    if (!q || q.status !== 'pending_approval') return;
    await tx.salesQuotation.update({
      where: { id: q.id },
      data: { status: 'rejected', workflowInstanceId: null, version: { increment: 1 } },
    });
    await this.audit.recordInTx(tx, {
      companyId: outcome.companyId,
      userId: null,
      module: 'sales',
      action: 'workflow_reject_quotation',
      entityType: 'sales_quotation',
      entityId: q.id,
      before: { status: q.status },
      after: { status: 'rejected', workflowInstanceId: outcome.instanceId },
    });
  };

  readonly onQuotationWorkflowCancelled = async (tx: Tx, outcome: WorkflowOutcome): Promise<void> => {
    const q = await tx.salesQuotation.findFirst({ where: { id: outcome.entityId, companyId: outcome.companyId } });
    if (!q || q.status !== 'pending_approval') return;
    await tx.salesQuotation.update({
      where: { id: q.id },
      data: { status: 'draft', workflowInstanceId: null, version: { increment: 1 } },
    });
    await this.audit.recordInTx(tx, {
      companyId: outcome.companyId,
      userId: null,
      module: 'sales',
      action: 'workflow_cancel_quotation',
      entityType: 'sales_quotation',
      entityId: q.id,
      before: { status: q.status },
      after: { status: 'draft', workflowInstanceId: outcome.instanceId },
    });
  };

  async convertQuotationToOrder(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ConvertQuotationDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_quotations WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const quote = await tx.salesQuotation.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: quoteInclude,
      });
      if (!quote) throw notFound('Sales quotation');
      if (dto.version !== undefined && quote.version !== dto.version) throw versionMismatch();
      if (quote.status !== 'approved' && quote.status !== 'sent') {
        throw new BusinessRuleException('INVALID_STATE', 'Only approved or sent quotations can be converted to a sales order', 409);
      }

      const todayStr = await companyToday(tx, ctx.companyId);
      const validUntilStr = isoDate(quote.validUntil)!;
      if (validUntilStr < todayStr) {
        throw new BusinessRuleException('QUOTATION_EXPIRED', `Quotation ${quote.quoteNo} expired on ${validUntilStr}`, 422);
      }

      await this.customers.assertActive(tx, ctx.companyId, quote.customerId);
      await assertActiveWarehouse(tx, ctx, dto.warehouseId);

      const orderDate = dto.orderDate ? parseDate(dto.orderDate, 'orderDate') : parseDate(todayStr, 'orderDate');
      const commissionRate = dto.commissionRate !== undefined ? D(dto.commissionRate) : ZERO;
      if (commissionRate.gt(100)) throw invalid('commissionRate', 'must be <= 100');

      const { formatted: orderNo } = await this.sequences.next(tx, ctx.companyId, 'sales_order', orderDate);

      const order = await tx.salesOrder.create({
        data: {
          companyId: ctx.companyId,
          branchId: quote.branchId,
          orderNo,
          quotationId: quote.id,
          customerId: quote.customerId,
          warehouseId: dto.warehouseId,
          orderDate,
          currency: quote.currency,
          subtotal: quote.subtotal,
          discountAmount: quote.discountAmount,
          taxAmount: quote.taxAmount,
          totalAmount: quote.totalAmount,
          status: 'draft',
          salesRepId: quote.salesRepId,
          commissionRate,
          notes: dto.notes?.trim() ?? quote.notes,
          createdBy: ctx.userId,
          lines: {
            create: quote.lines.map((l) => ({
              companyId: ctx.companyId,
              variantId: l.variantId,
              description: l.description,
              qtyOrdered: l.qty,
              unitPrice: l.unitPrice,
              discountPercent: l.discountPercent,
              taxRate: l.taxRate,
              lineTotal: l.lineTotal,
            })),
          },
        },
        include: orderInclude,
      });

      await tx.salesQuotation.update({
        where: { id: quote.id },
        data: { status: 'converted', version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'convert_quotation',
          entityType: 'sales_quotation',
          entityId: quote.id,
          before: { status: quote.status },
          after: { status: 'converted', salesOrderId: order.id, orderNo: order.orderNo },
        }),
      );
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'create_sales_order',
          entityType: 'sales_order',
          entityId: order.id,
          after: { orderNo: order.orderNo, quotationId: quote.id, totalAmount: fmtMoney(order.totalAmount) },
        }),
      );

      return orderView(order);
    });
  }

  // ================================================================ Sales Orders (SO-, Integration I7)

  async listOrders(ctx: RequestContext, q: ListSalesOrdersDto) {
    const where: Prisma.SalesOrderWhereInput = {
      companyId: ctx.companyId,
      AND: [branchScope(ctx)],
      ...(q.status ? { status: q.status } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.q ? { orderNo: { contains: q.q } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['orderNo', 'orderDate', 'totalAmount', 'status', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.salesOrder.findMany({ where, include: orderInclude, orderBy, ...pageArgs(q) }),
        tx.salesOrder.count({ where }),
      ]);
      return toPage(rows.map(orderView), total, q);
    });
  }

  async getOrder(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.salesOrder.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: orderInclude,
      });
      if (!row) throw notFound('Sales order');
      return orderView(row);
    });
  }

  async createOrder(ctx: RequestContext, meta: RequestMetadata, dto: CreateSalesOrderDto) {
    const orderDate = parseDate(dto.orderDate, 'orderDate');
    const commissionRate = dto.commissionRate !== undefined ? D(dto.commissionRate) : ZERO;
    if (commissionRate.gt(100)) throw invalid('commissionRate', 'must be <= 100');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await assertBranch(tx, ctx, dto.branchId);
      await this.customers.assertActive(tx, ctx.companyId, dto.customerId);
      await assertActiveWarehouse(tx, ctx, dto.warehouseId);

      const { totals, rows } = await this.prepareVariantLines(tx, ctx.companyId, dto.lines, {
        amount: dto.cartDiscountAmount,
        percent: dto.cartDiscountPercent,
      });
      const { formatted: orderNo } = await this.sequences.next(tx, ctx.companyId, 'sales_order', orderDate);

      const created = await tx.salesOrder.create({
        data: {
          companyId: ctx.companyId,
          branchId: dto.branchId ?? null,
          orderNo,
          customerId: dto.customerId,
          warehouseId: dto.warehouseId,
          orderDate,
          currency: dto.currency,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          status: 'draft',
          salesRepId: dto.salesRepId ?? null,
          commissionRate,
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          lines: {
            create: rows.map((r) => ({
              companyId: ctx.companyId,
              variantId: r.variantId,
              description: r.description,
              qtyOrdered: r.qty,
              unitPrice: r.unitPrice,
              discountPercent: r.discountPercent,
              taxRate: r.taxRate,
              lineTotal: r.lineTotal,
            })),
          },
        },
        include: orderInclude,
      });

      const view = orderView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'create_sales_order',
          entityType: 'sales_order',
          entityId: created.id,
          after: { orderNo: created.orderNo, customerId: created.customerId, totalAmount: view.totalAmount, status: created.status },
        }),
      );
      return view;
    });
  }

  async updateOrder(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateSalesOrderDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.salesOrder.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: orderInclude,
      });
      if (!before) throw notFound('Sales order');
      if (before.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Sales order in status "${before.status}" cannot be edited`, 409);
      }

      if (dto.warehouseId) await assertActiveWarehouse(tx, ctx, dto.warehouseId);
      if (dto.commissionRate !== undefined && D(dto.commissionRate).gt(100)) {
        throw invalid('commissionRate', 'must be <= 100');
      }

      let totalPatch: Prisma.SalesOrderUpdateManyMutationInput = {};
      let preparedRows:
        | {
            variantId: string;
            description: string;
            qty: Prisma.Decimal;
            unitPrice: Prisma.Decimal;
            discountPercent: Prisma.Decimal;
            taxRate: Prisma.Decimal;
            lineTotal: Prisma.Decimal;
          }[]
        | null = null;

      if (dto.lines) {
        const prepared = await this.prepareVariantLines(tx, ctx.companyId, dto.lines, {
          amount: dto.cartDiscountAmount,
          percent: dto.cartDiscountPercent,
        });
        preparedRows = prepared.rows;
        totalPatch = {
          subtotal: prepared.totals.subtotal,
          discountAmount: prepared.totals.discountAmount,
          taxAmount: prepared.totals.taxAmount,
          totalAmount: prepared.totals.totalAmount,
        };
      }

      const res = await tx.salesOrder.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.warehouseId !== undefined ? { warehouseId: dto.warehouseId } : {}),
          ...(dto.salesRepId !== undefined ? { salesRepId: dto.salesRepId } : {}),
          ...(dto.commissionRate !== undefined ? { commissionRate: D(dto.commissionRate) } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          ...totalPatch,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      if (preparedRows) {
        await tx.salesOrderLine.deleteMany({ where: { salesOrderId: id, companyId: ctx.companyId } });
        await tx.salesOrderLine.createMany({
          data: preparedRows.map((r) => ({
            companyId: ctx.companyId,
            salesOrderId: id,
            variantId: r.variantId,
            description: r.description,
            qtyOrdered: r.qty,
            unitPrice: r.unitPrice,
            discountPercent: r.discountPercent,
            taxRate: r.taxRate,
            lineTotal: r.lineTotal,
          })),
        });
      }

      const after = await tx.salesOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'update_sales_order',
          entityType: 'sales_order',
          entityId: id,
          before: { totalAmount: fmtMoney(before.totalAmount), warehouseId: before.warehouseId },
          after: { totalAmount: fmtMoney(after.totalAmount), warehouseId: after.warehouseId },
        }),
      );
      return orderView(after);
    });
  }

  /**
   * Integration I7 — Atomic Sales Order confirmation:
   * Validates active customer & warehouse, reserves stock via `StockLedgerService.reserve` for every
   * stock-tracked line (storing `reservationId`), and marks the order `confirmed` in ONE transaction.
   */
  async confirmOrder(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_orders WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const order = await tx.salesOrder.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: orderInclude,
      });
      if (!order) throw notFound('Sales order');
      if (dto.version !== undefined && order.version !== dto.version) throw versionMismatch();
      if (order.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Sales order in status "${order.status}" cannot be confirmed`, 409);
      }

      await this.customers.assertActive(tx, ctx.companyId, order.customerId);
      await assertActiveWarehouse(tx, ctx, order.warehouseId);

      const variantMap = await loadActiveVariants(
        tx,
        ctx.companyId,
        order.lines.map((l) => l.variantId),
      );

      for (const line of order.lines) {
        const v = variantMap.get(line.variantId)!;
        if (v.product.isStockTracked) {
          const { reservation } = await this.stock.reserve(tx, {
            companyId: ctx.companyId,
            variantId: line.variantId,
            warehouseId: order.warehouseId,
            qty: line.qtyOrdered,
            refType: 'sales_order',
            refId: order.id,
            createdBy: ctx.userId,
          });
          await tx.salesOrderLine.update({
            where: { id: line.id },
            data: { reservationId: reservation.id },
          });
        }
      }

      const after = await tx.salesOrder.update({
        where: { id },
        data: { status: 'confirmed', version: { increment: 1 } },
        include: orderInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'confirm_sales_order',
          entityType: 'sales_order',
          entityId: id,
          before: { status: 'draft' },
          after: {
            status: 'confirmed',
            reservationIds: after.lines.map((l) => l.reservationId).filter(Boolean),
          },
        }),
      );
      return orderView(after);
    });
  }

  /** Cancels a draft or confirmed order; releases any active stock reservations in the SAME transaction. */
  async cancelOrder(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_orders WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const order = await tx.salesOrder.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: orderInclude,
      });
      if (!order) throw notFound('Sales order');
      if (dto.version !== undefined && order.version !== dto.version) throw versionMismatch();
      if (order.status !== 'draft' && order.status !== 'confirmed') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Sales order in status "${order.status}" cannot be cancelled once deliveries or invoices are posted`,
          409,
        );
      }

      if (order.status === 'confirmed') {
        for (const line of order.lines) {
          if (line.reservationId) {
            await this.stock.releaseReservation(tx, {
              companyId: ctx.companyId,
              reservationId: line.reservationId,
            });
          }
        }
      }

      const after = await tx.salesOrder.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: orderInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'cancel_sales_order',
          entityType: 'sales_order',
          entityId: id,
          before: { status: order.status },
          after: { status: 'cancelled', reason: dto.reason ?? null },
        }),
      );
      return orderView(after);
    });
  }

  // ================================================================ Deliveries (DN-)

  async listDeliveries(ctx: RequestContext, q: ListDeliveriesDto) {
    const where: Prisma.SalesDeliveryWhereInput = {
      companyId: ctx.companyId,
      AND: [branchScope(ctx)],
      ...(q.salesOrderId ? { salesOrderId: q.salesOrderId } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.q ? { deliveryNo: { contains: q.q } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['deliveryNo', 'deliveryDate', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.salesDelivery.findMany({ where, include: deliveryInclude, orderBy, ...pageArgs(q) }),
        tx.salesDelivery.count({ where }),
      ]);
      return toPage(rows.map(deliveryView), total, q);
    });
  }

  async getDelivery(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.salesDelivery.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: deliveryInclude,
      });
      if (!row) throw notFound('Sales delivery');
      return deliveryView(row);
    });
  }

  async createDelivery(ctx: RequestContext, meta: RequestMetadata, dto: CreateDeliveryDto) {
    const deliveryDate = parseDate(dto.deliveryDate, 'deliveryDate');
    const seenLineIds = new Set<string>();
    for (const [idx, l] of dto.lines.entries()) {
      if (seenLineIds.has(l.salesOrderLineId)) {
        throw invalid(`lines.${idx}.salesOrderLineId`, 'duplicate salesOrderLineId in delivery');
      }
      seenLineIds.add(l.salesOrderLineId);
      if (D(l.qtyDelivered).lte(ZERO)) {
        throw invalid(`lines.${idx}.qtyDelivered`, 'qtyDelivered must be positive');
      }
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_orders WHERE id = ${dto.salesOrderId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const order = await tx.salesOrder.findFirst({
        where: { id: dto.salesOrderId, companyId: ctx.companyId, ...branchScope(ctx) },
        include: orderInclude,
      });
      if (!order) throw notFound('Sales order');
      if (order.status !== 'confirmed' && order.status !== 'partially_delivered') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot post delivery for order in status "${order.status}"`, 409);
      }

      const orderLineMap = new Map(order.lines.map((l) => [l.id, l]));
      const variantMap = await loadActiveVariants(
        tx,
        ctx.companyId,
        order.lines.map((l) => l.variantId),
      );

      for (const [idx, l] of dto.lines.entries()) {
        const ol = orderLineMap.get(l.salesOrderLineId);
        if (!ol) throw invalid(`lines.${idx}.salesOrderLineId`, 'salesOrderLineId does not belong to this sales order');
        const remaining = ol.qtyOrdered.minus(ol.qtyDelivered);
        if (D(l.qtyDelivered).gt(remaining)) {
          throw new BusinessRuleException(
            'OVER_DELIVERY',
            `Delivery quantity ${fmtQty(l.qtyDelivered)} exceeds remaining ordered quantity ${fmtQty(remaining)}`,
            422,
          );
        }
      }

      const deliveryId = randomUUID();
      const { formatted: deliveryNo } = await this.sequences.next(tx, ctx.companyId, 'delivery_note', deliveryDate);

      const deliveryLinesToCreate: {
        id: string;
        companyId: string;
        salesOrderLineId: string;
        variantId: string;
        qtyDelivered: Prisma.Decimal;
        unitCost: Prisma.Decimal;
      }[] = [];

      for (const l of dto.lines) {
        const ol = orderLineMap.get(l.salesOrderLineId)!;
        const v = variantMap.get(ol.variantId)!;
        const qty = D(l.qtyDelivered);
        const deliveryLineId = randomUUID();
        let unitCost = ZERO;

        if (v.product.isStockTracked) {
          if (ol.reservationId) {
            const consumed = await this.stock.consumeReservation(tx, {
              companyId: ctx.companyId,
              reservationId: ol.reservationId,
              qty,
              refNo: deliveryNo,
              lineRef: deliveryLineId,
              note: dto.notes?.trim() || `Delivery ${deliveryNo} for ${order.orderNo}`,
              createdBy: ctx.userId,
            });
            unitCost = D(consumed.ledger.unitCost);
          } else {
            const issued = await this.stock.issue(tx, {
              companyId: ctx.companyId,
              variantId: ol.variantId,
              warehouseId: order.warehouseId,
              qty,
              movementType: 'issue',
              refType: 'sales_delivery',
              refId: deliveryId,
              refNo: deliveryNo,
              lineRef: deliveryLineId,
              note: dto.notes?.trim() || `Delivery ${deliveryNo} for ${order.orderNo}`,
              createdBy: ctx.userId,
            });
            unitCost = D(issued.ledger.unitCost);
          }
        } else {
          unitCost = effectiveVariantCost(v);
        }

        const newDelivered = ol.qtyDelivered.plus(qty);
        await tx.salesOrderLine.update({
          where: { id: ol.id },
          data: { qtyDelivered: newDelivered },
        });
        ol.qtyDelivered = newDelivered;

        deliveryLinesToCreate.push({
          id: deliveryLineId,
          companyId: ctx.companyId,
          salesOrderLineId: ol.id,
          variantId: ol.variantId,
          qtyDelivered: qty,
          unitCost,
        });
      }

      const delivery = await tx.salesDelivery.create({
        data: {
          id: deliveryId,
          companyId: ctx.companyId,
          branchId: order.branchId,
          deliveryNo,
          salesOrderId: order.id,
          warehouseId: order.warehouseId,
          deliveryDate,
          status: 'posted',
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          lines: { create: deliveryLinesToCreate },
        },
        include: deliveryInclude,
      });

      const allDelivered = order.lines.every((l) => l.qtyDelivered.gte(l.qtyOrdered));
      const newOrderStatus = allDelivered ? 'delivered' : 'partially_delivered';
      await tx.salesOrder.update({
        where: { id: order.id },
        data: { status: newOrderStatus, version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'post_delivery',
          entityType: 'sales_delivery',
          entityId: delivery.id,
          after: {
            deliveryNo: delivery.deliveryNo,
            salesOrderId: order.id,
            orderStatus: newOrderStatus,
            lineCount: delivery.lines.length,
          },
        }),
      );

      return deliveryView(delivery);
    });
  }

  // ================================================================ Invoices (INV-, Integration I8)

  async listInvoices(ctx: RequestContext, q: ListInvoicesDto) {
    const where: Prisma.SalesInvoiceWhereInput = {
      companyId: ctx.companyId,
      AND: [branchScope(ctx)],
      ...(q.status ? { status: q.status } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.salesOrderId ? { salesOrderId: q.salesOrderId } : {}),
      ...(q.q ? { invoiceNo: { contains: q.q } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['invoiceNo', 'invoiceDate', 'dueDate', 'totalAmount', 'status', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.salesInvoice.findMany({ where, include: invoiceInclude, orderBy, ...pageArgs(q) }),
        tx.salesInvoice.count({ where }),
      ]);
      return toPage(rows.map(invoiceView), total, q);
    });
  }

  async getInvoice(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.salesInvoice.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: invoiceInclude,
      });
      if (!row) throw notFound('Sales invoice');
      return invoiceView(row);
    });
  }

  async createInvoice(ctx: RequestContext, meta: RequestMetadata, dto: CreateInvoiceDto) {
    const invoiceDate = parseDate(dto.invoiceDate, 'invoiceDate');
    const dueDate = parseDate(dto.dueDate, 'dueDate');
    if (dueDate.getTime() < invoiceDate.getTime()) {
      throw new BusinessRuleException('INVALID_DATE_RANGE', 'dueDate cannot be earlier than invoiceDate', 422);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      let customerId = dto.customerId ?? null;
      let currency = dto.currency ?? null;
      let branchId = dto.branchId ?? null;
      let salesRepId = dto.salesRepId ?? null;
      let rawLines = dto.lines ?? null;

      if (dto.salesOrderId) {
        const order = await tx.salesOrder.findFirst({
          where: { id: dto.salesOrderId, companyId: ctx.companyId, ...branchScope(ctx) },
          include: orderInclude,
        });
        if (!order) throw notFound('Sales order');
        if (order.status === 'cancelled' || order.status === 'draft') {
          throw new BusinessRuleException('INVALID_STATE', `Cannot invoice sales order in status "${order.status}"`, 409);
        }
        customerId = customerId ?? order.customerId;
        if (customerId !== order.customerId) {
          throw new BusinessRuleException('CUSTOMER_MISMATCH', 'Invoice customerId must match the linked sales order', 422);
        }
        currency = currency ?? order.currency;
        branchId = branchId ?? order.branchId;
        salesRepId = salesRepId ?? order.salesRepId;
        if (!rawLines) {
          rawLines = order.lines.map((l) => ({
            variantId: l.variantId,
            description: l.description ?? 'Item',
            qty: fmtQty(l.qtyOrdered),
            unitPrice: fmtMoney(l.unitPrice),
            discountPercent: fmtRate(l.discountPercent),
            taxRate: fmtRate(l.taxRate),
          }));
        }
      }

      if (!customerId) throw invalid('customerId', 'customerId is required for standalone invoices');
      if (!currency) throw invalid('currency', 'currency is required for standalone invoices');
      if (!rawLines || rawLines.length === 0) throw invalid('lines', 'at least one invoice line is required');

      await assertBranch(tx, ctx, branchId);
      await this.customers.assertActive(tx, ctx.companyId, customerId);

      const { totals, rows } = await this.prepareInvoiceLines(tx, ctx.companyId, rawLines, {
        amount: dto.cartDiscountAmount,
        percent: dto.cartDiscountPercent,
      });
      const { formatted: invoiceNo } = await this.sequences.next(tx, ctx.companyId, 'invoice', invoiceDate);

      const created = await tx.salesInvoice.create({
        data: {
          companyId: ctx.companyId,
          branchId,
          invoiceNo,
          salesOrderId: dto.salesOrderId ?? null,
          customerId,
          invoiceDate,
          dueDate,
          currency,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          status: 'draft',
          salesRepId,
          createdBy: ctx.userId,
          lines: {
            create: rows.map((r) => ({
              companyId: ctx.companyId,
              variantId: r.variantId,
              description: r.description,
              qty: r.qty,
              unitPrice: r.unitPrice,
              discountPercent: r.discountPercent,
              taxRate: r.taxRate,
              lineTotal: r.lineTotal,
            })),
          },
        },
        include: invoiceInclude,
      });

      const view = invoiceView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'create_invoice',
          entityType: 'sales_invoice',
          entityId: created.id,
          after: { invoiceNo: created.invoiceNo, customerId: created.customerId, totalAmount: view.totalAmount, status: 'draft' },
        }),
      );
      return view;
    });
  }

  async updateInvoice(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateInvoiceDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.salesInvoice.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: invoiceInclude,
      });
      if (!before) throw notFound('Sales invoice');
      if (before.status !== 'draft') {
        throw new BusinessRuleException(
          'INVOICE_IMMUTABLE',
          'Issued or finalized sales invoices are immutable; issue a credit note instead',
          409,
        );
      }

      const invoiceDate = dto.invoiceDate !== undefined ? parseDate(dto.invoiceDate, 'invoiceDate') : before.invoiceDate;
      const dueDate = dto.dueDate !== undefined ? parseDate(dto.dueDate, 'dueDate') : before.dueDate;
      if (dueDate.getTime() < invoiceDate.getTime()) {
        throw new BusinessRuleException('INVALID_DATE_RANGE', 'dueDate cannot be earlier than invoiceDate', 422);
      }

      let totalPatch: Prisma.SalesInvoiceUpdateManyMutationInput = {};
      let preparedRows:
        | {
            variantId: string | null;
            description: string;
            qty: Prisma.Decimal;
            unitPrice: Prisma.Decimal;
            discountPercent: Prisma.Decimal;
            taxRate: Prisma.Decimal;
            lineTotal: Prisma.Decimal;
          }[]
        | null = null;

      if (dto.lines) {
        const prepared = await this.prepareInvoiceLines(tx, ctx.companyId, dto.lines, {
          amount: dto.cartDiscountAmount,
          percent: dto.cartDiscountPercent,
        });
        preparedRows = prepared.rows;
        totalPatch = {
          subtotal: prepared.totals.subtotal,
          discountAmount: prepared.totals.discountAmount,
          taxAmount: prepared.totals.taxAmount,
          totalAmount: prepared.totals.totalAmount,
        };
      }

      const res = await tx.salesInvoice.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          invoiceDate,
          dueDate,
          ...(dto.salesRepId !== undefined ? { salesRepId: dto.salesRepId } : {}),
          ...totalPatch,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      if (preparedRows) {
        await tx.salesInvoiceLine.deleteMany({ where: { invoiceId: id, companyId: ctx.companyId } });
        await tx.salesInvoiceLine.createMany({
          data: preparedRows.map((r) => ({
            companyId: ctx.companyId,
            invoiceId: id,
            variantId: r.variantId,
            description: r.description,
            qty: r.qty,
            unitPrice: r.unitPrice,
            discountPercent: r.discountPercent,
            taxRate: r.taxRate,
            lineTotal: r.lineTotal,
          })),
        });
      }

      const after = await tx.salesInvoice.findUniqueOrThrow({ where: { id }, include: invoiceInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'update_invoice',
          entityType: 'sales_invoice',
          entityId: id,
          before: { totalAmount: fmtMoney(before.totalAmount) },
          after: { totalAmount: fmtMoney(after.totalAmount) },
        }),
      );
      return invoiceView(after);
    });
  }

  /**
   * Integration I8 — Issue Sales Invoice:
   * Computes sales rep commission, locks the invoice as `issued` (protected by DB trigger `sales_invoices_immutable_guard`),
   * audits, and publishes `invoice.issued` outbox event (consumed by Finance) in ONE atomic transaction.
   */
  async issueInvoice(ctx: RequestContext, meta: RequestMetadata, id: string, dto: IssueInvoiceDto) {
    if (dto.commissionRate !== undefined && D(dto.commissionRate).gt(100)) {
      throw invalid('commissionRate', 'must be <= 100');
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_invoices WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const inv = await tx.salesInvoice.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: { ...invoiceInclude, salesOrder: true },
      });
      if (!inv) throw notFound('Sales invoice');
      if (dto.version !== undefined && inv.version !== dto.version) throw versionMismatch();
      if (inv.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', `Sales invoice in status "${inv.status}" cannot be issued`, 409);
      }

      await this.customers.assertActive(tx, ctx.companyId, inv.customerId);

      const rate =
        dto.commissionRate !== undefined
          ? D(dto.commissionRate)
          : inv.salesOrder
            ? inv.salesOrder.commissionRate
            : ZERO;
      const commissionAmt = calculateCommission(inv.subtotal, rate);
      const issuedAt = new Date();

      const after = await tx.salesInvoice.update({
        where: { id },
        data: {
          status: 'issued',
          commissionAmt,
          issuedAt,
          version: { increment: 1 },
        },
        include: invoiceInclude,
      });

      if (inv.salesOrder && inv.salesOrder.status === 'delivered') {
        await tx.salesOrder.update({
          where: { id: inv.salesOrder.id },
          data: { status: 'invoiced', version: { increment: 1 } },
        });
      }

      const netRevenue = round4(after.subtotal.minus(after.discountAmount));

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'issue_invoice',
          entityType: 'sales_invoice',
          entityId: id,
          before: { status: 'draft' },
          after: {
            invoiceNo: after.invoiceNo,
            status: 'issued',
            totalAmount: fmtMoney(after.totalAmount),
            commissionAmt: fmtMoney(after.commissionAmt),
          },
        }),
      );

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'invoice.issued',
        payload: {
          id: after.id,
          sourceId: after.id,
          invoiceId: after.id,
          invoiceNo: after.invoiceNo,
          salesOrderId: after.salesOrderId,
          customerId: after.customerId,
          branchId: after.branchId,
          date: isoDate(after.invoiceDate),
          invoiceDate: isoDate(after.invoiceDate),
          dueDate: isoDate(after.dueDate),
          currency: after.currency,
          subtotal: fmtMoney(after.subtotal),
          discountAmount: fmtMoney(after.discountAmount),
          netRevenue: fmtMoney(netRevenue),
          taxAmount: fmtMoney(after.taxAmount),
          totalAmount: fmtMoney(after.totalAmount),
          salesRepId: after.salesRepId,
          commissionAmt: fmtMoney(after.commissionAmt),
        },
      });

      return invoiceView(after);
    });
  }

  async voidInvoice(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VersionActionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_invoices WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const inv = await tx.salesInvoice.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
        include: invoiceInclude,
      });
      if (!inv) throw notFound('Sales invoice');
      if (dto.version !== undefined && inv.version !== dto.version) throw versionMismatch();
      if (inv.status !== 'draft') {
        throw new BusinessRuleException(
          'INVOICE_IMMUTABLE',
          'Only draft invoices can be voided; issued invoices must be corrected with a credit note',
          409,
        );
      }

      const after = await tx.salesInvoice.update({
        where: { id },
        data: { status: 'voided', version: { increment: 1 } },
        include: invoiceInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'void_invoice',
          entityType: 'sales_invoice',
          entityId: id,
          before: { status: 'draft' },
          after: { status: 'voided', reason: dto.reason ?? null },
        }),
      );
      return invoiceView(after);
    });
  }

  // ================================================================ Credit Notes (CN-)

  async listCreditNotes(ctx: RequestContext, q: ListCreditNotesDto) {
    const where: Prisma.SalesCreditNoteWhereInput = {
      companyId: ctx.companyId,
      AND: [branchScope(ctx)],
      ...(q.invoiceId ? { invoiceId: q.invoiceId } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.q ? { creditNo: { contains: q.q } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['creditNo', 'creditDate', 'totalAmount', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.salesCreditNote.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.salesCreditNote.count({ where }),
      ]);
      return toPage(rows.map(creditNoteView), total, q);
    });
  }

  async getCreditNote(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.salesCreditNote.findFirst({
        where: { id, companyId: ctx.companyId, ...branchScope(ctx) },
      });
      if (!row) throw notFound('Sales credit note');
      return creditNoteView(row);
    });
  }

  async createCreditNote(ctx: RequestContext, meta: RequestMetadata, dto: CreateCreditNoteDto) {
    const creditDate = parseDate(dto.creditDate, 'creditDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM sales_invoices WHERE id = ${dto.invoiceId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      const inv = await tx.salesInvoice.findFirst({
        where: { id: dto.invoiceId, companyId: ctx.companyId, ...branchScope(ctx) },
        include: { salesOrder: true, creditNotes: true },
      });
      if (!inv) throw notFound('Sales invoice');
      if (!['issued', 'partially_paid', 'paid'].includes(inv.status)) {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Credit notes can only be issued against issued or paid invoices (current status: "${inv.status}")`,
          409,
        );
      }

      const calcInputs = dto.lines.map((l, idx) => {
        const qty = D(l.qty);
        if (qty.lte(ZERO)) throw invalid(`lines.${idx}.qty`, 'qty must be positive');
        const taxRate = l.taxRate !== undefined ? D(l.taxRate) : ZERO;
        if (taxRate.gt(100)) throw invalid(`lines.${idx}.taxRate`, 'must be <= 100');
        return { qty, unitPrice: D(l.unitPrice), taxRate };
      });
      const totals = calculateDocumentTotals(calcInputs);

      const alreadyCredited = inv.creditNotes.reduce((acc, cn) => acc.plus(cn.totalAmount), ZERO);
      const remainingCreditable = round4(inv.totalAmount.minus(alreadyCredited));
      if (totals.totalAmount.gt(remainingCreditable)) {
        throw new BusinessRuleException(
          'CREDIT_EXCEEDS_INVOICE',
          `Credit note amount ${fmtMoney(totals.totalAmount)} exceeds remaining invoice amount ${fmtMoney(remainingCreditable)}`,
          422,
        );
      }

      const restock = dto.restock === true;
      const warehouseId = restock ? (dto.warehouseId ?? inv.salesOrder?.warehouseId ?? null) : null;
      if (restock) {
        if (!warehouseId) {
          throw new BusinessRuleException('WAREHOUSE_REQUIRED', 'warehouseId is required when restock is true', 422);
        }
        await assertActiveWarehouse(tx, ctx, warehouseId);
      }

      const variantIds = dto.lines.map((l) => l.variantId).filter((v): v is string => !!v);
      const variantMap = await loadActiveVariants(tx, ctx.companyId, variantIds);

      const creditNoteId = randomUUID();
      const { formatted: creditNo } = await this.sequences.next(tx, ctx.companyId, 'credit_note', creditDate);

      const storedLines: Record<string, unknown>[] = [];
      let totalRestockedCost = ZERO;

      for (const [idx, l] of dto.lines.entries()) {
        const lineCalc = totals.lines[idx]!;
        let restockedUnitCost: Prisma.Decimal | null = null;

        if (restock && l.variantId) {
          const v = variantMap.get(l.variantId)!;
          if (v.product.isStockTracked) {
            let unitCost: Prisma.Decimal;
            if (l.unitCost !== undefined) {
              unitCost = D(l.unitCost);
            } else {
              const bal = await this.stock.getBalance(tx, ctx.companyId, l.variantId, warehouseId!);
              unitCost = D(bal.avgCost).gt(ZERO) ? D(bal.avgCost) : effectiveVariantCost(v);
            }
            await this.stock.receive(tx, {
              companyId: ctx.companyId,
              variantId: l.variantId,
              warehouseId: warehouseId!,
              qty: lineCalc.qty,
              unitCost,
              movementType: 'return_in',
              refType: 'sales_credit_note',
              refId: creditNoteId,
              refNo: creditNo,
              lineRef: String(idx),
              note: dto.reason.trim(),
              createdBy: ctx.userId,
            });
            restockedUnitCost = unitCost;
            totalRestockedCost = round4(totalRestockedCost.plus(round4(lineCalc.qty.mul(unitCost))));
          }
        }

        storedLines.push({
          variantId: l.variantId ?? null,
          description: l.description.trim(),
          qty: fmtQty(lineCalc.qty),
          unitPrice: fmtMoney(lineCalc.unitPrice),
          taxRate: fmtRate(lineCalc.taxRate),
          taxAmount: fmtMoney(lineCalc.taxAmount),
          lineTotal: fmtMoney(lineCalc.lineTotal),
          ...(restockedUnitCost !== null ? { unitCost: fmtMoney(restockedUnitCost) } : {}),
        });
      }

      const created = await tx.salesCreditNote.create({
        data: {
          id: creditNoteId,
          companyId: ctx.companyId,
          branchId: inv.branchId,
          creditNo,
          invoiceId: inv.id,
          customerId: inv.customerId,
          creditDate,
          reason: dto.reason.trim(),
          totalAmount: totals.totalAmount,
          restock,
          warehouseId,
          lines: storedLines as Prisma.InputJsonValue,
          createdBy: ctx.userId,
        },
      });

      const view = creditNoteView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'issue_credit_note',
          entityType: 'sales_credit_note',
          entityId: created.id,
          after: {
            creditNo: created.creditNo,
            invoiceId: inv.id,
            totalAmount: view.totalAmount,
            restock,
            warehouseId,
          },
        }),
      );

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'sales.credit_note.issued',
        payload: {
          id: created.id,
          sourceId: created.id,
          creditNoteId: created.id,
          creditNo: created.creditNo,
          invoiceId: created.invoiceId,
          invoiceNo: inv.invoiceNo,
          customerId: created.customerId,
          branchId: created.branchId,
          date: isoDate(created.creditDate),
          creditDate: isoDate(created.creditDate),
          currency: inv.currency,
          subtotal: fmtMoney(totals.subtotal),
          taxAmount: fmtMoney(totals.taxAmount),
          totalAmount: fmtMoney(created.totalAmount),
          restock: created.restock,
          warehouseId: created.warehouseId,
          restockedCost: fmtMoney(totalRestockedCost),
          reason: created.reason,
        },
      });

      return view;
    });
  }

  // ================================================================ Invoice Payments (Receivables)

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

  private formatSalesPayment(
    p: Prisma.SalesPaymentGetPayload<{
      include: {
        invoice: { select: { id: true; invoiceNo: true; totalAmount: true; paidAmount: true; status: true } };
      };
    }>,
    customerMap: Map<string, { id: string; customerCode: string; name: string }>,
  ) {
    const cust = customerMap.get(p.customerId);
    return {
      id: p.id,
      paymentNo: p.paymentNo,
      branchId: p.branchId,
      customerId: p.customerId,
      customer: cust ?? { id: p.customerId, customerCode: '', name: p.customerId.slice(0, 8) },
      salesInvoiceId: p.salesInvoiceId,
      invoice: {
        id: p.invoice.id,
        invoiceNo: p.invoice.invoiceNo,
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
      endorsedToSupplierId: p.endorsedToSupplierId,
      endorsedToSupplierName: p.endorsedToSupplierName,
      notes: p.notes,
      status: p.status,
      voidedAt: p.voidedAt,
      version: p.version,
      createdBy: p.createdBy,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }

  private async loadCustomerBriefs(tx: Tx, companyId: string, customerIds: string[]) {
    const unique = [...new Set(customerIds)];
    if (unique.length === 0) return new Map<string, { id: string; customerCode: string; name: string }>();
    const rows = await tx.crmCustomer.findMany({
      where: { companyId, id: { in: unique } },
      select: { id: true, customerCode: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  async listPayments(ctx: RequestContext, q: ListSalesPaymentsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const where: Prisma.SalesPaymentWhereInput = {
        companyId: ctx.companyId,
        ...branchScope(ctx),
        ...(q.customerId ? { customerId: q.customerId } : {}),
        ...(q.salesInvoiceId ? { salesInvoiceId: q.salesInvoiceId } : {}),
        ...(q.method ? { method: q.method } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.chequeStatus ? { chequeStatus: q.chequeStatus } : {}),
        ...(q.q
          ? {
              OR: [
                { paymentNo: { contains: q.q } },
                { chequeNo: { contains: q.q } },
                { bankName: { contains: q.q } },
                { reference: { contains: q.q } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.salesPayment.findMany({
          where,
          include: {
            invoice: { select: { id: true, invoiceNo: true, totalAmount: true, paidAmount: true, status: true } },
          },
          orderBy: buildOrderBy(q.sort, ['paymentNo', 'paymentDate', 'amount', 'status', 'createdAt'], '-createdAt'),
          ...pageArgs(q),
        }),
        tx.salesPayment.count({ where }),
      ]);
      const customerMap = await this.loadCustomerBriefs(
        tx,
        ctx.companyId,
        rows.map((r) => r.customerId),
      );
      return toPage(rows.map((r) => this.formatSalesPayment(r, customerMap)), total, q);
    });
  }

  async getPayment(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.salesPayment.findFirst({
        where: { id, companyId: ctx.companyId },
        include: {
          invoice: { select: { id: true, invoiceNo: true, totalAmount: true, paidAmount: true, status: true } },
        },
      });
      if (!row || !isBranchInScope(ctx, row.branchId)) throw notFound('Customer payment');
      const customerMap = await this.loadCustomerBriefs(tx, ctx.companyId, [row.customerId]);
      return this.formatSalesPayment(row, customerMap);
    });
  }

  async createPayment(ctx: RequestContext, meta: RequestMetadata, dto: CreateSalesPaymentDto) {
    const hasChequesBatch = dto.method === 'cheque' && Array.isArray(dto.cheques) && dto.cheques.length > 0;

    type PreparedItem = {
      amount: Prisma.Decimal;
      reference: string | null;
      notes: string | null;
      bankAccountId: string | null;
      bankName: string | null;
      bankBranch: string | null;
      chequeNo: string | null;
      chequeDate: Date | null;
      chequeStatus: string | null;
    };

    const rawItems: PreparedItem[] = [];
    if (hasChequesBatch) {
      for (const [idx, chq] of dto.cheques!.entries()) {
        const amt = D(chq.amount);
        if (amt.lte(ZERO)) throw invalid(`cheques.${idx}.amount`, 'must be greater than zero');
        rawItems.push({
          amount: amt,
          reference: chq.reference?.trim() || dto.reference?.trim() || null,
          notes: chq.notes?.trim() || dto.notes?.trim() || null,
          bankAccountId: chq.bankAccountId ?? dto.bankAccountId ?? null,
          bankName: chq.bankName ?? dto.bankName ?? null,
          bankBranch: chq.bankBranch ?? dto.bankBranch ?? null,
          chequeNo: chq.chequeNo ?? null,
          chequeDate: chq.chequeDate ? parseDate(chq.chequeDate, `cheques.${idx}.chequeDate`) : null,
          chequeStatus: chq.chequeStatus ?? dto.chequeStatus ?? null,
        });
      }
    } else {
      if (!dto.amount) throw invalid('amount', 'amount is required');
      const amt = D(dto.amount);
      if (amt.lte(ZERO)) throw invalid('amount', 'must be greater than zero');
      rawItems.push({
        amount: amt,
        reference: dto.reference?.trim() || null,
        notes: dto.notes?.trim() || null,
        bankAccountId: dto.bankAccountId ?? null,
        bankName: dto.bankName ?? null,
        bankBranch: dto.bankBranch ?? null,
        chequeNo: dto.chequeNo ?? null,
        chequeDate: dto.chequeDate ? parseDate(dto.chequeDate, 'chequeDate') : null,
        chequeStatus: dto.chequeStatus ?? null,
      });
    }

    const totalAmount = rawItems.reduce((acc, item) => acc.add(item.amount), ZERO);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.salesInvoice.findFirst({
        where: { id: dto.salesInvoiceId, companyId: ctx.companyId },
        select: { id: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Sales invoice');

      await tx.$queryRaw`SELECT id FROM sales_invoices WHERE id = ${dto.salesInvoiceId} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const inv = await tx.salesInvoice.findFirstOrThrow({
        where: { id: dto.salesInvoiceId, companyId: ctx.companyId },
      });

      if (inv.status !== 'issued' && inv.status !== 'partially_paid' && inv.status !== 'paid') {
        throw new BusinessRuleException(
          'INVALID_STATE',
          `Payments can only be received against issued, partially paid, or paid invoices (current: ${inv.status})`,
          409,
        );
      }

      const paymentDate = dto.paymentDate
        ? parseDate(dto.paymentDate, 'paymentDate')
        : parseDate(await companyToday(tx, ctx.companyId), 'paymentDate');

      const resolvedItems = [];
      for (const item of rawItems) {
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
        resolvedItems.push({ ...item, instrument });
      }

      const newPaid = D(inv.paidAmount).add(totalAmount);
      const nextStatus = newPaid.gte(D(inv.totalAmount)) ? 'paid' : 'partially_paid';

      await tx.salesInvoice.update({
        where: { id: inv.id },
        data: {
          paidAmount: newPaid,
          status: nextStatus,
          version: { increment: 1 },
        },
      });

      const customerMap = await this.loadCustomerBriefs(tx, ctx.companyId, [inv.customerId]);
      const createdViews: ReturnType<SalesService['formatSalesPayment']>[] = [];

      for (const item of resolvedItems) {
        const seq = await this.sequences.next(tx, ctx.companyId, 'sales_payment', paymentDate);
        const created = await tx.salesPayment.create({
          data: {
            companyId: ctx.companyId,
            branchId: inv.branchId,
            paymentNo: seq.formatted,
            customerId: inv.customerId,
            salesInvoiceId: inv.id,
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
            notes: item.notes,
            status: 'posted',
            createdBy: ctx.userId,
          },
          include: {
            invoice: { select: { id: true, invoiceNo: true, totalAmount: true, paidAmount: true, status: true } },
          },
        });

        const view = this.formatSalesPayment(created, customerMap);

        await this.outbox.publishInTx(tx, {
          companyId: ctx.companyId,
          type: 'payment.received',
          payload: {
            id: created.id,
            sourceId: created.id,
            paymentId: created.id,
            paymentNo: created.paymentNo,
            customerId: created.customerId,
            salesInvoiceId: created.salesInvoiceId,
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
            invoiceStatusAfter: nextStatus,
          },
        });

        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'sales',
            action: 'record_sales_payment',
            entityType: 'sales_payment',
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
              invoiceStatus: nextStatus,
              paidAmount: fmtMoney(newPaid),
            },
          }),
        );

        createdViews.push(view);
      }

      const first = createdViews[0]!;
      return createdViews.length > 1
        ? { ...first, payments: createdViews, count: createdViews.length }
        : first;
    });
  }

  async updatePayment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateSalesPaymentDto) {
    const nextAmount = dto.amount !== undefined ? D(dto.amount) : undefined;
    if (nextAmount !== undefined && nextAmount.lte(ZERO)) throw invalid('amount', 'must be greater than zero');
    const parsedPayDate = dto.paymentDate !== undefined ? parseDate(dto.paymentDate, 'paymentDate') : undefined;
    const parsedChequeDate =
      dto.chequeDate === undefined ? undefined : dto.chequeDate === null ? null : parseDate(dto.chequeDate, 'chequeDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.salesPayment.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, salesInvoiceId: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Customer payment');

      await tx.$queryRaw`SELECT id FROM sales_invoices WHERE id = ${prelim.salesInvoiceId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM sales_payments WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const existing = await tx.salesPayment.findFirstOrThrow({
        where: { id, companyId: ctx.companyId },
        include: {
          invoice: { select: { id: true, invoiceNo: true, totalAmount: true, paidAmount: true, status: true } },
        },
      });
      if (existing.version !== dto.version) throw versionMismatch();
      if (existing.status !== 'posted') {
        throw new BusinessRuleException('INVALID_STATE', `Only posted payments can be updated (current: ${existing.status})`, 409);
      }
      if (existing.method === 'cheque' && existing.chequeStatus === 'endorsed') {
        throw new BusinessRuleException(
          'CHEQUE_ENDORSED',
          `This cheque was endorsed to ${existing.endorsedToSupplierName ?? 'a vendor'}. Void the vendor payment first before editing this receipt.`,
          409,
        );
      }

      const inv = await tx.salesInvoice.findFirstOrThrow({
        where: { id: existing.salesInvoiceId, companyId: ctx.companyId },
      });

      const finalAmount = nextAmount ?? D(existing.amount);
      const finalPaymentDate = parsedPayDate ?? existing.paymentDate;
      const finalMethod = dto.method ?? existing.method;

      const instrument = await this.resolvePaymentInstrument(tx, ctx.companyId, {
        method: finalMethod,
        paymentDate: finalPaymentDate,
        bankAccountId: dto.bankAccountId !== undefined ? dto.bankAccountId : existing.bankAccountId,
        bankName: dto.bankName !== undefined ? dto.bankName : existing.bankName,
        bankBranch: dto.bankBranch !== undefined ? dto.bankBranch : existing.bankBranch,
        chequeNo: dto.chequeNo !== undefined ? dto.chequeNo : existing.chequeNo,
        chequeDate: parsedChequeDate !== undefined ? parsedChequeDate : existing.chequeDate,
        chequeStatus: dto.chequeStatus !== undefined ? dto.chequeStatus : existing.chequeStatus,
      });

      if (!finalAmount.eq(D(existing.amount))) {
        const basePaid = D(inv.paidAmount).sub(D(existing.amount));
        const clampedBase = basePaid.lt(ZERO) ? ZERO : basePaid;
        const newPaid = clampedBase.add(finalAmount);
        const nextInvStatus = newPaid.gte(D(inv.totalAmount)) ? 'paid' : newPaid.gt(ZERO) ? 'partially_paid' : 'issued';
        await tx.salesInvoice.update({
          where: { id: inv.id },
          data: {
            paidAmount: newPaid,
            status: nextInvStatus,
            version: { increment: 1 },
          },
        });
      }

      const updated = await tx.salesPayment.update({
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
          version: { increment: 1 },
        },
        include: {
          invoice: { select: { id: true, invoiceNo: true, totalAmount: true, paidAmount: true, status: true } },
        },
      });

      const customerMap = await this.loadCustomerBriefs(tx, ctx.companyId, [updated.customerId]);
      const beforeView = this.formatSalesPayment(existing, customerMap);
      const afterView = this.formatSalesPayment(updated, customerMap);

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'update_sales_payment',
          entityType: 'sales_payment',
          entityId: updated.id,
          before: beforeView,
          after: afterView,
        }),
      );

      return afterView;
    });
  }

  async voidPayment(ctx: RequestContext, meta: RequestMetadata, id: string, dto: VoidSalesPaymentDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const prelim = await tx.salesPayment.findFirst({
        where: { id, companyId: ctx.companyId },
        select: { id: true, salesInvoiceId: true, branchId: true },
      });
      if (!prelim || !isBranchInScope(ctx, prelim.branchId)) throw notFound('Customer payment');

      await tx.$queryRaw`SELECT id FROM sales_invoices WHERE id = ${prelim.salesInvoiceId} AND company_id = ${ctx.companyId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM sales_payments WHERE id = ${id} AND company_id = ${ctx.companyId} FOR UPDATE`;

      const payment = await tx.salesPayment.findFirstOrThrow({
        where: { id, companyId: ctx.companyId },
        include: {
          invoice: { select: { id: true, invoiceNo: true, totalAmount: true, paidAmount: true, status: true } },
        },
      });
      if (dto.version !== undefined && payment.version !== dto.version) throw versionMismatch();
      if (payment.status !== 'posted') {
        throw new BusinessRuleException('INVALID_STATE', `Only posted payments can be voided (current: ${payment.status})`, 409);
      }
      if (payment.method === 'cheque' && payment.chequeStatus === 'endorsed') {
        throw new BusinessRuleException(
          'CHEQUE_ENDORSED',
          `This cheque was endorsed to ${payment.endorsedToSupplierName ?? 'a vendor'}. Void the vendor payment first before voiding this receipt.`,
          409,
        );
      }

      const inv = await tx.salesInvoice.findFirstOrThrow({
        where: { id: payment.salesInvoiceId, companyId: ctx.companyId },
      });
      const rawPaid = D(inv.paidAmount).sub(D(payment.amount));
      const newPaid = rawPaid.lt(ZERO) ? ZERO : rawPaid;
      const nextStatus = newPaid.gte(D(inv.totalAmount)) ? 'paid' : newPaid.eq(ZERO) ? 'issued' : 'partially_paid';

      await tx.salesInvoice.update({
        where: { id: inv.id },
        data: {
          paidAmount: newPaid,
          status: nextStatus,
          version: { increment: 1 },
        },
      });

      const updated = await tx.salesPayment.update({
        where: { id: payment.id },
        data: {
          status: 'voided',
          voidedAt: new Date(),
          version: { increment: 1 },
        },
        include: {
          invoice: { select: { id: true, invoiceNo: true, totalAmount: true, paidAmount: true, status: true } },
        },
      });

      const customerMap = await this.loadCustomerBriefs(tx, ctx.companyId, [updated.customerId]);

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'sales',
          action: 'void_sales_payment',
          entityType: 'sales_payment',
          entityId: payment.id,
          before: { status: 'posted', invoiceStatus: inv.status, paidAmount: fmtMoney(inv.paidAmount) },
          after: {
            status: 'voided',
            reason: dto.reason?.trim() || null,
            invoiceStatus: nextStatus,
            paidAmount: fmtMoney(newPaid),
          },
        }),
      );

      return this.formatSalesPayment(updated, customerMap);
    });
  }

  async customerBalances(ctx: RequestContext) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const [company, customers, invoices, payments, creditNotes] = await Promise.all([
        tx.company.findUnique({ where: { id: ctx.companyId }, select: { baseCurrency: true } }),
        tx.crmCustomer.findMany({
          where: { companyId: ctx.companyId, archivedAt: null },
          select: {
            id: true,
            customerCode: true,
            name: true,
            phone: true,
            status: true,
            currency: true,
            creditLimit: true,
          },
          orderBy: { name: 'asc' },
        }),
        tx.salesInvoice.findMany({
          where: {
            companyId: ctx.companyId,
            ...branchScope(ctx),
            status: { in: ['issued', 'partially_paid', 'paid'] },
          },
          select: {
            id: true,
            customerId: true,
            currency: true,
            totalAmount: true,
            paidAmount: true,
            status: true,
          },
        }),
        tx.salesPayment.findMany({
          where: {
            companyId: ctx.companyId,
            ...branchScope(ctx),
            status: 'posted',
          },
          select: {
            customerId: true,
            salesInvoiceId: true,
            amount: true,
            currency: true,
            method: true,
            chequeStatus: true,
          },
        }),
        tx.salesCreditNote.findMany({
          where: {
            companyId: ctx.companyId,
            ...branchScope(ctx),
          },
          select: {
            customerId: true,
            invoiceId: true,
            totalAmount: true,
          },
        }),
      ]);

      const defaultCurrency = company?.baseCurrency ?? 'LKR';
      return computeCustomerBalances(customers, invoices, payments, defaultCurrency, creditNotes);
    });
  }

  async customerStatement(ctx: RequestContext, customerId: string, q: CustomerStatementQueryDto) {
    if (q.from && q.to && q.from > q.to) {
      throw invalid('from', 'from date cannot be after to date');
    }

    const safeIsoDate = (d: Date | null | undefined): string => {
      if (!d || Number.isNaN(d.getTime())) return '';
      return d.toISOString().slice(0, 10);
    };
    const safeIsoDateNullable = (d: Date | null | undefined): string | null => {
      if (!d || Number.isNaN(d.getTime())) return null;
      return d.toISOString().slice(0, 10);
    };
    const safeIsoTimestamp = (d: Date | null | undefined): string => {
      if (!d || Number.isNaN(d.getTime())) return '';
      return d.toISOString();
    };
    const chunkIds = (ids: string[], size = 500): string[][] => {
      const out: string[][] = [];
      for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
      return out;
    };

    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const [company, customer] = await Promise.all([
        tx.company.findUnique({ where: { id: ctx.companyId }, select: { baseCurrency: true } }),
        tx.crmCustomer.findFirst({
          where: { id: customerId, companyId: ctx.companyId, archivedAt: null },
          select: {
            id: true,
            customerCode: true,
            name: true,
            phone: true,
            email: true,
            status: true,
            currency: true,
            creditLimit: true,
          },
        }),
      ]);
      if (!customer) throw notFound('Customer');

      const [invoices, creditNotes, payments] = await Promise.all([
        tx.salesInvoice.findMany({
          where: {
            companyId: ctx.companyId,
            customerId,
            ...branchScope(ctx),
            status: { in: ['issued', 'partially_paid', 'paid'] },
          },
          select: {
            id: true,
            invoiceNo: true,
            salesOrderId: true,
            invoiceDate: true,
            currency: true,
            totalAmount: true,
            paidAmount: true,
            status: true,
            salesRepId: true,
            createdAt: true,
          },
          orderBy: [{ invoiceDate: 'asc' }, { createdAt: 'asc' }],
        }),
        tx.salesCreditNote.findMany({
          where: {
            companyId: ctx.companyId,
            customerId,
            ...branchScope(ctx),
          },
          select: {
            id: true,
            creditNo: true,
            invoiceId: true,
            creditDate: true,
            reason: true,
            totalAmount: true,
            lines: true,
            createdAt: true,
          },
          orderBy: [{ creditDate: 'asc' }, { createdAt: 'asc' }],
        }),
        tx.salesPayment.findMany({
          where: {
            companyId: ctx.companyId,
            customerId,
            ...branchScope(ctx),
          },
          select: {
            id: true,
            paymentNo: true,
            salesInvoiceId: true,
            paymentDate: true,
            amount: true,
            currency: true,
            method: true,
            reference: true,
            bankName: true,
            bankBranch: true,
            chequeNo: true,
            chequeDate: true,
            chequeStatus: true,
            notes: true,
            status: true,
            createdAt: true,
          },
          orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }],
        }),
      ]);

      const invoiceIds = invoices.map((inv) => inv.id);
      const invoiceNoMap = new Map<string, string>(invoices.map((inv) => [inv.id, inv.invoiceNo]));

      const extraInvoiceIds = Array.from(
        new Set([
          ...creditNotes.map((cn) => cn.invoiceId),
          ...payments.map((p) => p.salesInvoiceId),
        ]),
      ).filter((id) => Boolean(id) && !invoiceNoMap.has(id));

      const orderIds = Array.from(
        new Set(invoices.map((inv) => inv.salesOrderId).filter((id): id is string => Boolean(id))),
      );

      const [qtySumsList, extraInvoices, salesOrders] = await Promise.all([
        invoiceIds.length > 0
          ? Promise.all(
              chunkIds(invoiceIds).map((batch) =>
                tx.salesInvoiceLine.groupBy({
                  by: ['invoiceId'],
                  where: { companyId: ctx.companyId, invoiceId: { in: batch } },
                  _sum: { qty: true },
                }),
              ),
            ).then((chunks) => chunks.flat())
          : Promise.resolve([]),
        extraInvoiceIds.length > 0
          ? Promise.all(
              chunkIds(extraInvoiceIds).map((batch) =>
                tx.salesInvoice.findMany({
                  where: { companyId: ctx.companyId, id: { in: batch } },
                  select: { id: true, invoiceNo: true },
                }),
              ),
            ).then((chunks) => chunks.flat())
          : Promise.resolve([]),
        orderIds.length > 0
          ? Promise.all(
              chunkIds(orderIds).map((batch) =>
                tx.salesOrder.findMany({
                  where: { companyId: ctx.companyId, id: { in: batch } },
                  select: { id: true, orderNo: true, salesRepId: true },
                }),
              ),
            ).then((chunks) => chunks.flat())
          : Promise.resolve([]),
      ]);

      for (const inv of extraInvoices) invoiceNoMap.set(inv.id, inv.invoiceNo);
      const qtyByInvoice = new Map<string, Prisma.Decimal>(
        qtySumsList.map((row) => [row.invoiceId, row._sum.qty ? D(row._sum.qty) : ZERO]),
      );
      const orderMap = new Map(salesOrders.map((o) => [o.id, o]));

      const repIds = Array.from(
        new Set(
          invoices
            .map((inv) => inv.salesRepId ?? (inv.salesOrderId ? orderMap.get(inv.salesOrderId)?.salesRepId : null) ?? null)
            .filter((id): id is string => Boolean(id)),
        ),
      );
      const reps =
        repIds.length > 0
          ? await tx.user.findMany({ where: { id: { in: repIds } }, select: { id: true, fullName: true } })
          : [];
      const repMap = new Map(reps.map((r) => [r.id, r.fullName]));

      const sumCreditNoteQty = (rawLines: unknown): Prisma.Decimal => {
        if (!Array.isArray(rawLines)) return ZERO;
        let total = ZERO;
        for (const item of rawLines) {
          if (item && typeof item === 'object' && 'qty' in item) {
            const raw = (item as { qty?: unknown }).qty;
            if (typeof raw === 'number' || typeof raw === 'string') {
              try {
                total = total.plus(D(raw));
              } catch {
                // ignore malformed qty
              }
            }
          }
        }
        return total;
      };

      const statementInvoices = invoices.map((inv) => {
        const order = inv.salesOrderId ? orderMap.get(inv.salesOrderId) : undefined;
        const repId = inv.salesRepId ?? order?.salesRepId ?? null;
        return {
          id: inv.id,
          invoiceNo: inv.invoiceNo,
          orderNo: order?.orderNo ?? null,
          invoiceDate: safeIsoDate(inv.invoiceDate),
          currency: inv.currency,
          totalAmount: inv.totalAmount ?? ZERO,
          paidAmount: inv.paidAmount ?? ZERO,
          status: inv.status,
          salesRepName: repId ? (repMap.get(repId) ?? null) : null,
          totalQty: qtyByInvoice.get(inv.id) ?? ZERO,
          createdAt: safeIsoTimestamp(inv.createdAt),
        };
      });

      const statementCreditNotes = creditNotes.map((cn) => ({
        id: cn.id,
        creditNo: cn.creditNo,
        invoiceId: cn.invoiceId,
        invoiceNo: invoiceNoMap.get(cn.invoiceId) ?? '',
        creditDate: safeIsoDate(cn.creditDate),
        reason: cn.reason ?? '',
        totalAmount: cn.totalAmount ?? ZERO,
        totalQty: sumCreditNoteQty(cn.lines),
        createdAt: safeIsoTimestamp(cn.createdAt),
      }));

      const statementPayments = payments.map((p) => ({
        id: p.id,
        paymentNo: p.paymentNo,
        salesInvoiceId: p.salesInvoiceId,
        invoiceNo: invoiceNoMap.get(p.salesInvoiceId) ?? '',
        paymentDate: safeIsoDate(p.paymentDate),
        amount: p.amount ?? ZERO,
        currency: p.currency,
        method: p.method,
        reference: p.reference,
        bankName: p.bankName,
        bankBranch: p.bankBranch,
        chequeNo: p.chequeNo,
        chequeDate: safeIsoDateNullable(p.chequeDate),
        chequeStatus: p.chequeStatus,
        notes: p.notes,
        status: p.status,
        createdAt: safeIsoTimestamp(p.createdAt),
      }));

      return buildCustomerStatement(customer, statementInvoices, statementCreditNotes, statementPayments, {
        from: q.from ?? null,
        to: q.to ?? null,
        defaultCurrency: company?.baseCurrency ?? 'LKR',
      });
    });
  }
}
