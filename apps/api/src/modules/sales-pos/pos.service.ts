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
import { SettingsService } from '../settings/settings.service';
import {
  CashMovementDto,
  CloseShiftDto,
  CompleteHeldSaleDto,
  CreatePosSaleDto,
  CreateReceiptTemplateDto,
  CreateRegisterDto,
  DecidePosRefundDto,
  ListPosRefundsDto,
  ListPosSalesDto,
  ListReceiptTemplatesDto,
  ListRegistersDto,
  ListShiftsDto,
  OfflineSyncBatchDto,
  OfflineSyncSaleItemDto,
  OpenShiftDto,
  PosPaymentDto,
  PosSaleLineDto,
  ReconcileShiftDto,
  ReprintReceiptDto,
  RequestPosRefundDto,
  UpdateReceiptTemplateDto,
  UpdateRegisterDto,
} from './dto/pos.dto';
import {
  calculateDocumentTotals,
  calculateLoyaltyPoints,
  calculatePaymentSummary,
  calculateShiftCash,
  checkCashierDiscountCap,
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
  effectiveVariantCost,
  effectiveVariantPrice,
  invalid,
  loadActiveVariants,
  strictBranchScope,
  Tx,
} from './sales-pos.shared';

// ------------------------------------------------------------------ Views

const shiftInclude = {
  register: { select: { id: true, code: true, name: true, branchId: true, warehouseId: true } },
  cashMovements: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.PosShiftInclude;
type ShiftRow = Prisma.PosShiftGetPayload<{ include: typeof shiftInclude }>;

const saleInclude = {
  lines: { orderBy: { id: 'asc' as const } },
  payments: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.PosSaleInclude;
type SaleRow = Prisma.PosSaleGetPayload<{ include: typeof saleInclude }>;

interface StoredRefundLine {
  saleLineId: string;
  variantId: string;
  qty: string;
  unitPrice: string;
  unitCost: string;
  lineTotal: string;
}

function registerView(r: Prisma.PosRegisterGetPayload<object>) {
  return {
    id: r.id,
    branchId: r.branchId,
    warehouseId: r.warehouseId,
    code: r.code,
    name: r.name,
    isActive: r.isActive,
    version: r.version,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function templateView(t: Prisma.PosReceiptTemplateGetPayload<object>) {
  return {
    id: t.id,
    name: t.name,
    format: t.format,
    headerText: t.headerText,
    footerText: t.footerText,
    isDefault: t.isDefault,
    version: t.version,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

function shiftView(s: ShiftRow) {
  return {
    id: s.id,
    branchId: s.branchId,
    registerId: s.registerId,
    register: s.register,
    shiftNo: s.shiftNo,
    cashierId: s.cashierId,
    openedAt: s.openedAt,
    closedAt: s.closedAt,
    openingFloat: fmtMoney(s.openingFloat),
    expectedCash: s.expectedCash !== null ? fmtMoney(s.expectedCash) : null,
    actualCash: s.actualCash !== null ? fmtMoney(s.actualCash) : null,
    variance: s.variance !== null ? fmtMoney(s.variance) : null,
    status: s.status,
    notes: s.notes,
    version: s.version,
    cashMovements: s.cashMovements.map((m) => ({
      id: m.id,
      kind: m.kind,
      amount: fmtMoney(m.amount),
      reason: m.reason,
      createdBy: m.createdBy,
      createdAt: m.createdAt,
    })),
  };
}

function saleView(s: SaleRow) {
  const paySummary = calculatePaymentSummary(s.totalAmount, s.payments);
  return {
    id: s.id,
    branchId: s.branchId,
    warehouseId: s.warehouseId,
    shiftId: s.shiftId,
    receiptNo: s.receiptNo,
    customerId: s.customerId,
    deviceId: s.deviceId,
    isOffline: s.isOffline,
    syncStatus: s.syncStatus,
    conflictDetails: s.conflictDetails,
    currency: s.currency,
    subtotal: fmtMoney(s.subtotal),
    discountAmount: fmtMoney(s.discountAmount),
    taxAmount: fmtMoney(s.taxAmount),
    totalAmount: fmtMoney(s.totalAmount),
    cogsAmount: fmtMoney(s.cogsAmount),
    loyaltyEarned: fmtMoney(s.loyaltyEarned),
    changeDue: s.payments.length > 0 ? fmtMoney(paySummary.changeDue) : '0.0000',
    status: s.status,
    soldAt: s.soldAt,
    createdBy: s.createdBy,
    createdAt: s.createdAt,
    lines: s.lines.map((l) => ({
      id: l.id,
      variantId: l.variantId,
      qty: fmtQty(l.qty),
      unitPrice: fmtMoney(l.unitPrice),
      unitCost: fmtMoney(l.unitCost),
      discountPercent: fmtRate(l.discountPercent),
      taxRate: fmtRate(l.taxRate),
      lineTotal: fmtMoney(l.lineTotal),
    })),
    payments: s.payments.map((p) => ({
      id: p.id,
      method: p.method,
      amount: fmtMoney(p.amount),
      reference: p.reference,
      createdAt: p.createdAt,
    })),
  };
}

function refundView(r: Prisma.PosRefundGetPayload<object>) {
  return {
    id: r.id,
    branchId: r.branchId,
    refundNo: r.refundNo,
    saleId: r.saleId,
    shiftId: r.shiftId,
    reason: r.reason,
    refundMethod: r.refundMethod,
    totalAmount: fmtMoney(r.totalAmount),
    lines: r.lines,
    status: r.status,
    requestedBy: r.requestedBy,
    approvedBy: r.approvedBy,
    approvedAt: r.approvedAt,
    createdAt: r.createdAt,
  };
}

function summarizePaymentsByMethod(payments: readonly { method: string; amount: Prisma.Decimal | string }[]) {
  const totals: Record<string, Prisma.Decimal> = {
    cash: ZERO,
    card: ZERO,
    bank_transfer: ZERO,
    digital: ZERO,
  };
  for (const p of payments) {
    totals[p.method] = round4((totals[p.method] ?? ZERO).plus(D(p.amount)));
  }
  return {
    cash: fmtMoney(totals.cash!),
    card: fmtMoney(totals.card!),
    bank_transfer: fmtMoney(totals.bank_transfer!),
    digital: fmtMoney(totals.digital!),
  };
}

@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly settings: SettingsService,
    private readonly outbox: OutboxService,
    private readonly customers: CustomersService,
    private readonly stock: StockLedgerService,
  ) {}

  // ================================================================ Registers (POS-01)

  async listRegisters(ctx: RequestContext, q: ListRegistersDto) {
    const where: Prisma.PosRegisterWhereInput = {
      companyId: ctx.companyId,
      ...strictBranchScope(ctx),
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.branchId ? { branchId: q.branchId } : {}),
      ...(q.q
        ? { OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { name: { contains: q.q, mode: 'insensitive' } }] }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'code');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.posRegister.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.posRegister.count({ where }),
      ]);
      return toPage(rows.map(registerView), total, q);
    });
  }

  async getRegister(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.posRegister.findFirst({ where: { id, companyId: ctx.companyId, ...strictBranchScope(ctx) } });
      if (!row) throw notFound('POS register');
      return registerView(row);
    });
  }

  async createRegister(ctx: RequestContext, meta: RequestMetadata, dto: CreateRegisterDto) {
    const code = dto.code.trim().toUpperCase();
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await assertBranch(tx, ctx, dto.branchId);
      await assertActiveWarehouse(tx, ctx, dto.warehouseId);
      if (await tx.posRegister.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } })) {
        throw new BusinessRuleException('DUPLICATE_CODE', `POS register code "${code}" already exists`, 409);
      }

      const created = await tx.posRegister.create({
        data: {
          companyId: ctx.companyId,
          branchId: dto.branchId,
          warehouseId: dto.warehouseId,
          code,
          name: dto.name.trim(),
        },
      });
      const view = registerView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'create_register',
          entityType: 'pos_register',
          entityId: created.id,
          after: view,
        }),
      );
      return view;
    });
  }

  async updateRegister(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateRegisterDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.posRegister.findFirst({ where: { id, companyId: ctx.companyId, ...strictBranchScope(ctx) } });
      if (!before) throw notFound('POS register');
      if (dto.warehouseId) await assertActiveWarehouse(tx, ctx, dto.warehouseId);

      const res = await tx.posRegister.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.warehouseId !== undefined ? { warehouseId: dto.warehouseId } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.posRegister.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'update_register',
          entityType: 'pos_register',
          entityId: id,
          before: registerView(before),
          after: registerView(after),
        }),
      );
      return registerView(after);
    });
  }

  // ================================================================ Receipt Templates

  async listReceiptTemplates(ctx: RequestContext, q: ListReceiptTemplatesDto) {
    const where: Prisma.PosReceiptTemplateWhereInput = {
      companyId: ctx.companyId,
      ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['name', 'format', 'isDefault', 'createdAt'], 'name');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.posReceiptTemplate.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.posReceiptTemplate.count({ where }),
      ]);
      return toPage(rows.map(templateView), total, q);
    });
  }

  async getReceiptTemplate(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.posReceiptTemplate.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!row) throw notFound('Receipt template');
      return templateView(row);
    });
  }

  async createReceiptTemplate(ctx: RequestContext, meta: RequestMetadata, dto: CreateReceiptTemplateDto) {
    const name = dto.name.trim();
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      if (await tx.posReceiptTemplate.findFirst({ where: { companyId: ctx.companyId, name }, select: { id: true } })) {
        throw new BusinessRuleException('DUPLICATE_NAME', `Receipt template "${name}" already exists`, 409);
      }
      if (dto.isDefault) {
        await tx.posReceiptTemplate.updateMany({
          where: { companyId: ctx.companyId, isDefault: true },
          data: { isDefault: false },
        });
      }
      const created = await tx.posReceiptTemplate.create({
        data: {
          companyId: ctx.companyId,
          name,
          format: dto.format ?? 'thermal_80mm',
          headerText: dto.headerText ?? null,
          footerText: dto.footerText ?? null,
          isDefault: dto.isDefault ?? false,
        },
      });
      const view = templateView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'create_receipt_template',
          entityType: 'pos_receipt_template',
          entityId: created.id,
          after: view,
        }),
      );
      return view;
    });
  }

  async updateReceiptTemplate(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateReceiptTemplateDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.posReceiptTemplate.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Receipt template');

      if (dto.name !== undefined && dto.name.trim() !== before.name) {
        const dup = await tx.posReceiptTemplate.findFirst({
          where: { companyId: ctx.companyId, name: dto.name.trim(), NOT: { id } },
          select: { id: true },
        });
        if (dup) throw new BusinessRuleException('DUPLICATE_NAME', `Receipt template "${dto.name.trim()}" already exists`, 409);
      }
      if (dto.isDefault === true) {
        await tx.posReceiptTemplate.updateMany({
          where: { companyId: ctx.companyId, isDefault: true, NOT: { id } },
          data: { isDefault: false },
        });
      }

      const res = await tx.posReceiptTemplate.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.format !== undefined ? { format: dto.format } : {}),
          ...(dto.headerText !== undefined ? { headerText: dto.headerText } : {}),
          ...(dto.footerText !== undefined ? { footerText: dto.footerText } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.posReceiptTemplate.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'update_receipt_template',
          entityType: 'pos_receipt_template',
          entityId: id,
          before: templateView(before),
          after: templateView(after),
        }),
      );
      return templateView(after);
    });
  }

  // ================================================================ Shifts & Cash Movements (POS-02)

  async listShifts(ctx: RequestContext, q: ListShiftsDto) {
    const canSeeAll = ctx.permissions.has('pos.shifts.reconcile') || ctx.permissions.has('pos.config.manage');
    const where: Prisma.PosShiftWhereInput = {
      companyId: ctx.companyId,
      ...strictBranchScope(ctx),
      ...(canSeeAll ? (q.cashierId ? { cashierId: q.cashierId } : {}) : { cashierId: ctx.userId }),
      ...(q.registerId ? { registerId: q.registerId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { shiftNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['shiftNo', 'openedAt', 'closedAt', 'status'], '-openedAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.posShift.findMany({ where, include: shiftInclude, orderBy, ...pageArgs(q) }),
        tx.posShift.count({ where }),
      ]);
      return toPage(rows.map(shiftView), total, q);
    });
  }

  async getShift(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const shift = await tx.posShift.findFirst({
        where: { id, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: shiftInclude,
      });
      if (!shift) throw notFound('POS shift');
      if (shift.cashierId !== ctx.userId && !ctx.permissions.has('pos.shifts.reconcile') && !ctx.permissions.has('pos.config.manage')) {
        throw notFound('POS shift');
      }
      return shiftView(shift);
    });
  }

  async openShift(ctx: RequestContext, meta: RequestMetadata, dto: OpenShiftDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const reg = await tx.posRegister.findFirst({
        where: { id: dto.registerId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
      });
      if (!reg) throw notFound('POS register');
      if (!reg.isActive) throw new BusinessRuleException('REGISTER_INACTIVE', `Register "${reg.code}" is inactive`, 422);

      const openExisting = await tx.posShift.findFirst({
        where: { registerId: reg.id, status: 'open' },
        select: { id: true, shiftNo: true },
      });
      if (openExisting) {
        throw new BusinessRuleException(
          'SHIFT_ALREADY_OPEN',
          `Register "${reg.code}" already has an open shift (${openExisting.shiftNo})`,
          409,
        );
      }

      const { formatted: shiftNo } = await this.sequences.next(tx, ctx.companyId, 'pos_shift');
      let created: ShiftRow;
      try {
        created = await tx.posShift.create({
          data: {
            companyId: ctx.companyId,
            branchId: reg.branchId,
            registerId: reg.id,
            shiftNo,
            cashierId: ctx.userId,
            openingFloat: round4(D(dto.openingFloat)),
            status: 'open',
            notes: dto.notes?.trim() || null,
          },
          include: shiftInclude,
        });
      } catch (e) {
        if (String((e as Error)?.message ?? e).includes('pos_shifts_one_open_per_register')) {
          throw new BusinessRuleException('SHIFT_ALREADY_OPEN', `Register "${reg.code}" already has an open shift`, 409);
        }
        throw e;
      }

      const view = shiftView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'open_shift',
          entityType: 'pos_shift',
          entityId: created.id,
          after: { shiftNo: created.shiftNo, registerId: reg.id, openingFloat: view.openingFloat },
        }),
      );
      return view;
    });
  }

  async recordCashMovement(ctx: RequestContext, meta: RequestMetadata, shiftId: string, dto: CashMovementDto) {
    const amount = round4(D(dto.amount));
    if (amount.lte(ZERO)) throw invalid('amount', 'amount must be positive');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM pos_shifts WHERE id = ${shiftId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const shift = await tx.posShift.findFirst({
        where: { id: shiftId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
      });
      if (!shift) throw notFound('POS shift');
      if (shift.cashierId !== ctx.userId && !ctx.permissions.has('pos.shifts.reconcile')) {
        throw new BusinessRuleException('SHIFT_NOT_OWNED', 'You can only record cash movements on your own shift', 403);
      }
      if (shift.status !== 'open') {
        throw new BusinessRuleException('SHIFT_NOT_OPEN', `Shift ${shift.shiftNo} is ${shift.status}`, 409);
      }

      const mov = await tx.posCashMovement.create({
        data: {
          companyId: ctx.companyId,
          shiftId: shift.id,
          kind: dto.kind,
          amount,
          reason: dto.reason.trim(),
          createdBy: ctx.userId,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'cash_movement',
          entityType: 'pos_cash_movement',
          entityId: mov.id,
          after: { shiftId: shift.id, kind: mov.kind, amount: fmtMoney(mov.amount), reason: mov.reason },
        }),
      );

      return {
        id: mov.id,
        shiftId: mov.shiftId,
        kind: mov.kind,
        amount: fmtMoney(mov.amount),
        reason: mov.reason,
        createdBy: mov.createdBy,
        createdAt: mov.createdAt,
      };
    });
  }

  async closeShift(ctx: RequestContext, meta: RequestMetadata, shiftId: string, dto: CloseShiftDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM pos_shifts WHERE id = ${shiftId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const shift = await tx.posShift.findFirst({
        where: { id: shiftId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: shiftInclude,
      });
      if (!shift) throw notFound('POS shift');
      if (shift.cashierId !== ctx.userId && !ctx.permissions.has('pos.shifts.reconcile')) {
        throw new BusinessRuleException('SHIFT_NOT_OWNED', 'You can only close your own shift', 403);
      }
      if (dto.version !== undefined && shift.version !== dto.version) throw versionMismatch();
      if (shift.status !== 'open') {
        throw new BusinessRuleException('INVALID_STATE', `Shift ${shift.shiftNo} is already ${shift.status}`, 409);
      }

      const heldCount = await tx.posSale.count({
        where: { companyId: ctx.companyId, shiftId: shift.id, status: 'held' },
      });
      if (heldCount > 0) {
        throw new BusinessRuleException(
          'SHIFT_HAS_HELD_SALES',
          `Cannot close shift while ${heldCount} held sale(s) remain; complete or void them first`,
          409,
        );
      }

      const sales = await tx.posSale.findMany({
        where: { companyId: ctx.companyId, shiftId: shift.id, status: { in: ['completed', 'refunded', 'partially_refunded'] } },
        include: { payments: true },
      });
      let cashSales = ZERO;
      for (const s of sales) {
        const paySummary = calculatePaymentSummary(s.totalAmount, s.payments);
        cashSales = round4(cashSales.plus(paySummary.netCashInDrawer));
      }

      let cashIn = ZERO;
      let cashOut = ZERO;
      for (const m of shift.cashMovements) {
        if (m.kind === 'cash_in') cashIn = round4(cashIn.plus(m.amount));
        else if (m.kind === 'cash_out') cashOut = round4(cashOut.plus(m.amount));
      }

      const cashRefundAgg = await tx.posRefund.aggregate({
        where: { companyId: ctx.companyId, shiftId: shift.id, status: 'approved', refundMethod: 'cash' },
        _sum: { totalAmount: true },
      });
      const cashRefunds = cashRefundAgg._sum.totalAmount ?? ZERO;

      const calc = calculateShiftCash({
        openingFloat: shift.openingFloat,
        cashSales,
        cashIn,
        cashOut,
        cashRefunds,
        actualCash: dto.actualCash,
      });

      const after = await tx.posShift.update({
        where: { id: shift.id },
        data: {
          status: 'closed',
          closedAt: new Date(),
          expectedCash: calc.expectedCash,
          actualCash: calc.actualCash,
          variance: calc.variance,
          ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
          version: { increment: 1 },
        },
        include: shiftInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'close_shift',
          entityType: 'pos_shift',
          entityId: shift.id,
          before: { status: 'open' },
          after: {
            status: 'closed',
            expectedCash: fmtMoney(calc.expectedCash),
            actualCash: fmtMoney(calc.actualCash!),
            variance: fmtMoney(calc.variance!),
          },
        }),
      );

      return shiftView(after);
    });
  }

  async reconcileShift(ctx: RequestContext, meta: RequestMetadata, shiftId: string, dto: ReconcileShiftDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM pos_shifts WHERE id = ${shiftId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const shift = await tx.posShift.findFirst({
        where: { id: shiftId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: shiftInclude,
      });
      if (!shift) throw notFound('POS shift');
      if (dto.version !== undefined && shift.version !== dto.version) throw versionMismatch();
      if (shift.status !== 'closed') {
        throw new BusinessRuleException('INVALID_STATE', `Only closed shifts can be reconciled (current status: "${shift.status}")`, 409);
      }

      const after = await tx.posShift.update({
        where: { id: shift.id },
        data: {
          status: 'reconciled',
          ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
          version: { increment: 1 },
        },
        include: shiftInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'reconcile_shift',
          entityType: 'pos_shift',
          entityId: shift.id,
          before: { status: 'closed' },
          after: { status: 'reconciled', variance: after.variance !== null ? fmtMoney(after.variance) : null },
        }),
      );
      return shiftView(after);
    });
  }

  // ================================================================ POS Checkout & Hold/Resume (POS-03, Integration I10)

  private validatePayments(totalAmount: Prisma.Decimal, payments: readonly PosPaymentDto[]) {
    if (!payments.length) throw invalid('payments', 'at least one payment is required');
    for (const [idx, p] of payments.entries()) {
      if (D(p.amount).lte(ZERO)) throw invalid(`payments.${idx}.amount`, 'payment amount must be positive');
    }
    const summary = calculatePaymentSummary(totalAmount, payments);
    if (!summary.sufficient) {
      throw new BusinessRuleException(
        'INSUFFICIENT_PAYMENT',
        `Total payment ${fmtMoney(summary.paidTotal)} is less than sale total ${fmtMoney(totalAmount)}`,
        422,
      );
    }
    return summary;
  }

  private async prepareCart(
    tx: Tx,
    ctx: RequestContext,
    rawLines: readonly PosSaleLineDto[],
    cartDiscount: { amount?: string; percent?: string },
  ) {
    const variantMap = await loadActiveVariants(
      tx,
      ctx.companyId,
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
      return { variant: v, qty, unitPrice, discountPercent, taxRate };
    });

    let totals;
    try {
      totals = calculateDocumentTotals(calcInputs, cartDiscount);
    } catch (e) {
      throw new BusinessRuleException('INVALID_TOTALS', (e as Error).message, 422);
    }

    const maxDiscount = await this.settings.getInTx<number>(tx, ctx.companyId, 'pos.maxCashierDiscountPercent');
    const cap = checkCashierDiscountCap({
      maxCashierDiscountPercent: maxDiscount,
      lineDiscountPercents: calcInputs.map((c) => c.discountPercent),
      effectiveDiscountPercent: totals.effectiveDiscountPercent,
      hasOverridePermission: ctx.permissions.has('pos.discounts.override'),
    });
    if (!cap.allowed) {
      throw new BusinessRuleException(
        'DISCOUNT_LIMIT_EXCEEDED',
        `Discount of ${fmtRate(cap.highestDiscountPercent)}% exceeds cashier limit of ${fmtRate(cap.maxAllowedPercent)}% (requires pos.discounts.override)`,
        403,
      );
    }

    return { variantMap, calcInputs, totals };
  }

  async listSales(ctx: RequestContext, q: ListPosSalesDto) {
    const where: Prisma.PosSaleWhereInput = {
      companyId: ctx.companyId,
      ...strictBranchScope(ctx),
      ...(q.shiftId ? { shiftId: q.shiftId } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.syncStatus ? { syncStatus: q.syncStatus } : {}),
      ...(q.q ? { receiptNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['receiptNo', 'soldAt', 'totalAmount', 'status', 'createdAt'], '-soldAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.posSale.findMany({ where, include: saleInclude, orderBy, ...pageArgs(q) }),
        tx.posSale.count({ where }),
      ]);
      return toPage(rows.map(saleView), total, q);
    });
  }

  async getSale(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.posSale.findFirst({
        where: { id, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: saleInclude,
      });
      if (!row) throw notFound('POS sale');
      return saleView(row);
    });
  }

  /**
   * Integration I10 — Atomic POS Checkout (or Hold Cart):
   * In ONE DB transaction: validates open shift, customer, discount cap, split payments,
   * deducts stock via `StockLedgerService.issue` (recording COGS), writes sale/lines/payments,
   * appends `LoyaltyLedger` (`earn`), records audit, and publishes `pos.sale.completed` outbox event.
   */
  async createSale(ctx: RequestContext, meta: RequestMetadata, dto: CreatePosSaleDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const shift = await tx.posShift.findFirst({
        where: { id: dto.shiftId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: { register: true },
      });
      if (!shift) throw notFound('POS shift');
      if (shift.status !== 'open') {
        throw new BusinessRuleException('SHIFT_NOT_OPEN', `Shift ${shift.shiftNo} is ${shift.status}`, 409);
      }

      if (dto.customerId) {
        await this.customers.assertActive(tx, ctx.companyId, dto.customerId);
      }

      const { calcInputs, totals } = await this.prepareCart(tx, ctx, dto.lines, {
        amount: dto.cartDiscountAmount,
        percent: dto.cartDiscountPercent,
      });

      const saleId = randomUUID();
      const soldAt = new Date();
      const { formatted: receiptNo } = await this.sequences.next(tx, ctx.companyId, 'pos_receipt', soldAt);

      // Hold cart: persist without issuing stock, payments, loyalty, or outbox event
      if (dto.hold) {
        const held = await tx.posSale.create({
          data: {
            id: saleId,
            companyId: ctx.companyId,
            branchId: shift.branchId,
            warehouseId: shift.register.warehouseId,
            shiftId: shift.id,
            receiptNo,
            customerId: dto.customerId ?? null,
            deviceId: dto.deviceId?.trim() || null,
            isOffline: false,
            syncStatus: 'synced',
            currency: dto.currency,
            subtotal: totals.subtotal,
            discountAmount: totals.discountAmount,
            taxAmount: totals.taxAmount,
            totalAmount: totals.totalAmount,
            cogsAmount: ZERO,
            loyaltyEarned: ZERO,
            status: 'held',
            soldAt,
            createdBy: ctx.userId,
            lines: {
              create: calcInputs.map((c, idx) => ({
                companyId: ctx.companyId,
                variantId: c.variant.id,
                qty: c.qty,
                unitPrice: c.unitPrice,
                unitCost: ZERO,
                discountPercent: c.discountPercent,
                taxRate: c.taxRate,
                lineTotal: totals.lines[idx]!.lineTotal,
              })),
            },
          },
          include: saleInclude,
        });
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'pos',
            action: 'hold_sale',
            entityType: 'pos_sale',
            entityId: held.id,
            after: { receiptNo: held.receiptNo, status: 'held', totalAmount: fmtMoney(held.totalAmount) },
          }),
        );
        return saleView(held);
      }

      // Direct online checkout: validate payments, issue stock, earn loyalty, publish outbox
      const payments = dto.payments ?? [];
      this.validatePayments(totals.totalAmount, payments);

      let cogsAmount = ZERO;
      const saleLinesToCreate: {
        id: string;
        companyId: string;
        variantId: string;
        qty: Prisma.Decimal;
        unitPrice: Prisma.Decimal;
        unitCost: Prisma.Decimal;
        discountPercent: Prisma.Decimal;
        taxRate: Prisma.Decimal;
        lineTotal: Prisma.Decimal;
      }[] = [];

      for (const [idx, c] of calcInputs.entries()) {
        const lineId = randomUUID();
        let unitCost = effectiveVariantCost(c.variant);
        if (c.variant.product.isStockTracked) {
          const issued = await this.stock.issue(tx, {
            companyId: ctx.companyId,
            variantId: c.variant.id,
            warehouseId: shift.register.warehouseId,
            qty: c.qty,
            movementType: 'issue',
            refType: 'pos_sale',
            refId: saleId,
            refNo: receiptNo,
            lineRef: lineId,
            createdBy: ctx.userId,
          });
          unitCost = D(issued.ledger.unitCost);
        }
        cogsAmount = round4(cogsAmount.plus(round4(c.qty.mul(unitCost))));
        saleLinesToCreate.push({
          id: lineId,
          companyId: ctx.companyId,
          variantId: c.variant.id,
          qty: c.qty,
          unitPrice: c.unitPrice,
          unitCost,
          discountPercent: c.discountPercent,
          taxRate: c.taxRate,
          lineTotal: totals.lines[idx]!.lineTotal,
        });
      }

      let loyaltyEarned = ZERO;
      if (dto.customerId) {
        const pointsPerUnit = await this.settings.getInTx<number>(tx, ctx.companyId, 'pos.loyaltyPointsPerUnit');
        loyaltyEarned = calculateLoyaltyPoints(totals.totalAmount, pointsPerUnit);
      }

      const sale = await tx.posSale.create({
        data: {
          id: saleId,
          companyId: ctx.companyId,
          branchId: shift.branchId,
          warehouseId: shift.register.warehouseId,
          shiftId: shift.id,
          receiptNo,
          customerId: dto.customerId ?? null,
          deviceId: dto.deviceId?.trim() || null,
          isOffline: false,
          syncStatus: 'synced',
          currency: dto.currency,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          cogsAmount,
          loyaltyEarned,
          status: 'completed',
          soldAt,
          createdBy: ctx.userId,
          lines: { create: saleLinesToCreate },
          payments: {
            create: payments.map((p) => ({
              companyId: ctx.companyId,
              method: p.method,
              amount: round4(D(p.amount)),
              reference: p.reference?.trim() || null,
            })),
          },
        },
        include: saleInclude,
      });

      if (dto.customerId && loyaltyEarned.gt(ZERO)) {
        await tx.loyaltyLedger.create({
          data: {
            companyId: ctx.companyId,
            customerId: dto.customerId,
            kind: 'earn',
            points: loyaltyEarned,
            sourceType: 'pos_sale',
            sourceId: sale.id,
          },
        });
      }

      const netRevenue = round4(sale.subtotal.minus(sale.discountAmount));

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'create_sale',
          entityType: 'pos_sale',
          entityId: sale.id,
          after: {
            receiptNo: sale.receiptNo,
            shiftId: sale.shiftId,
            totalAmount: fmtMoney(sale.totalAmount),
            cogsAmount: fmtMoney(sale.cogsAmount),
            loyaltyEarned: fmtMoney(sale.loyaltyEarned),
          },
        }),
      );

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'pos.sale.completed',
        payload: {
          id: sale.id,
          sourceId: sale.id,
          saleId: sale.id,
          receiptNo: sale.receiptNo,
          shiftId: sale.shiftId,
          branchId: sale.branchId,
          warehouseId: sale.warehouseId,
          customerId: sale.customerId,
          date: sale.soldAt.toISOString().slice(0, 10),
          soldAt: sale.soldAt.toISOString(),
          currency: sale.currency,
          subtotal: fmtMoney(sale.subtotal),
          discountAmount: fmtMoney(sale.discountAmount),
          netRevenue: fmtMoney(netRevenue),
          taxAmount: fmtMoney(sale.taxAmount),
          totalAmount: fmtMoney(sale.totalAmount),
          cogsAmount: fmtMoney(sale.cogsAmount),
          loyaltyEarned: fmtMoney(sale.loyaltyEarned),
          isOffline: false,
          syncStatus: 'synced',
          payments: sale.payments.map((p) => ({ method: p.method, amount: fmtMoney(p.amount), reference: p.reference })),
          paymentTotals: summarizePaymentsByMethod(sale.payments),
        },
      });

      return saleView(sale);
    });
  }

  /** Resumes and completes a held POS cart in ONE atomic transaction. */
  async completeHeldSale(ctx: RequestContext, meta: RequestMetadata, saleId: string, dto: CompleteHeldSaleDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM pos_sales WHERE id = ${saleId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const held = await tx.posSale.findFirst({
        where: { id: saleId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: saleInclude,
      });
      if (!held) throw notFound('POS sale');
      if (held.status !== 'held') {
        throw new BusinessRuleException('INVALID_STATE', `POS sale ${held.receiptNo} is "${held.status}", not held`, 409);
      }

      const targetShiftId = dto.shiftId ?? held.shiftId;
      const shift = await tx.posShift.findFirst({
        where: { id: targetShiftId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: { register: true },
      });
      if (!shift) throw notFound('POS shift');
      if (shift.status !== 'open') {
        throw new BusinessRuleException('SHIFT_NOT_OPEN', `Shift ${shift.shiftNo} is ${shift.status}`, 409);
      }

      if (held.customerId) {
        await this.customers.assertActive(tx, ctx.companyId, held.customerId);
      }

      this.validatePayments(held.totalAmount, dto.payments);

      const variantMap = await loadActiveVariants(
        tx,
        ctx.companyId,
        held.lines.map((l) => l.variantId),
      );

      let cogsAmount = ZERO;
      for (const line of held.lines) {
        const v = variantMap.get(line.variantId)!;
        let unitCost = effectiveVariantCost(v);
        if (v.product.isStockTracked) {
          const issued = await this.stock.issue(tx, {
            companyId: ctx.companyId,
            variantId: line.variantId,
            warehouseId: shift.register.warehouseId,
            qty: line.qty,
            movementType: 'issue',
            refType: 'pos_sale',
            refId: held.id,
            refNo: held.receiptNo,
            lineRef: line.id,
            createdBy: ctx.userId,
          });
          unitCost = D(issued.ledger.unitCost);
        }
        cogsAmount = round4(cogsAmount.plus(round4(line.qty.mul(unitCost))));
        await tx.posSaleLine.update({ where: { id: line.id }, data: { unitCost } });
      }

      let loyaltyEarned = ZERO;
      if (held.customerId) {
        const pointsPerUnit = await this.settings.getInTx<number>(tx, ctx.companyId, 'pos.loyaltyPointsPerUnit');
        loyaltyEarned = calculateLoyaltyPoints(held.totalAmount, pointsPerUnit);
      }

      await tx.posPayment.createMany({
        data: dto.payments.map((p) => ({
          companyId: ctx.companyId,
          saleId: held.id,
          method: p.method,
          amount: round4(D(p.amount)),
          reference: p.reference?.trim() || null,
        })),
      });

      const completed = await tx.posSale.update({
        where: { id: held.id },
        data: {
          shiftId: shift.id,
          branchId: shift.branchId,
          warehouseId: shift.register.warehouseId,
          cogsAmount,
          loyaltyEarned,
          status: 'completed',
          soldAt: new Date(),
        },
        include: saleInclude,
      });

      if (held.customerId && loyaltyEarned.gt(ZERO)) {
        await tx.loyaltyLedger.create({
          data: {
            companyId: ctx.companyId,
            customerId: held.customerId,
            kind: 'earn',
            points: loyaltyEarned,
            sourceType: 'pos_sale',
            sourceId: completed.id,
          },
        });
      }

      const netRevenue = round4(completed.subtotal.minus(completed.discountAmount));
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'complete_held_sale',
          entityType: 'pos_sale',
          entityId: completed.id,
          before: { status: 'held' },
          after: { status: 'completed', totalAmount: fmtMoney(completed.totalAmount), cogsAmount: fmtMoney(cogsAmount) },
        }),
      );

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'pos.sale.completed',
        payload: {
          id: completed.id,
          sourceId: completed.id,
          saleId: completed.id,
          receiptNo: completed.receiptNo,
          shiftId: completed.shiftId,
          branchId: completed.branchId,
          warehouseId: completed.warehouseId,
          customerId: completed.customerId,
          date: completed.soldAt.toISOString().slice(0, 10),
          soldAt: completed.soldAt.toISOString(),
          currency: completed.currency,
          subtotal: fmtMoney(completed.subtotal),
          discountAmount: fmtMoney(completed.discountAmount),
          netRevenue: fmtMoney(netRevenue),
          taxAmount: fmtMoney(completed.taxAmount),
          totalAmount: fmtMoney(completed.totalAmount),
          cogsAmount: fmtMoney(completed.cogsAmount),
          loyaltyEarned: fmtMoney(completed.loyaltyEarned),
          isOffline: false,
          syncStatus: 'synced',
          payments: completed.payments.map((p) => ({ method: p.method, amount: fmtMoney(p.amount), reference: p.reference })),
          paymentTotals: summarizePaymentsByMethod(completed.payments),
        },
      });

      return saleView(completed);
    });
  }

  async voidHeldSale(ctx: RequestContext, meta: RequestMetadata, saleId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM pos_sales WHERE id = ${saleId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const held = await tx.posSale.findFirst({
        where: { id: saleId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: saleInclude,
      });
      if (!held) throw notFound('POS sale');
      if (held.status !== 'held') {
        throw new BusinessRuleException('INVALID_STATE', 'Only held POS carts can be voided; completed sales require a refund', 409);
      }

      const voided = await tx.posSale.update({
        where: { id: held.id },
        data: { status: 'voided' },
        include: saleInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'void_held_sale',
          entityType: 'pos_sale',
          entityId: held.id,
          before: { status: 'held' },
          after: { status: 'voided' },
        }),
      );
      return saleView(voided);
    });
  }

  // ================================================================ Offline Sync (POS-05)

  /**
   * Idempotent offline POS sync batch:
   * - Each sale is keyed by client-generated UUID `(companyId, id)`.
   * - Already-synced UUIDs return `{ id, status: 'duplicate', receiptNo }` without deducting stock twice.
   * - Insufficient stock at sync time NEVER drops a paid sale: the line's savepoint rolls back and the sale is
   *   recorded with `syncStatus: 'conflict'` and structured `conflictDetails`.
   */
  async syncOfflineSales(ctx: RequestContext, meta: RequestMetadata, dto: OfflineSyncBatchDto) {
    const results: {
      id: string;
      status: 'created' | 'duplicate' | 'conflict';
      receiptNo: string;
      syncStatus: string;
      conflictDetails: Prisma.JsonValue | null;
    }[] = [];

    for (const item of dto.sales) {
      const outcome = await this.syncSingleOfflineSale(ctx, meta, item);
      results.push(outcome);
    }

    return {
      processed: results.length,
      created: results.filter((r) => r.status === 'created').length,
      duplicates: results.filter((r) => r.status === 'duplicate').length,
      conflicts: results.filter((r) => r.status === 'conflict').length,
      results,
    };
  }

  private async syncSingleOfflineSale(ctx: RequestContext, meta: RequestMetadata, item: OfflineSyncSaleItemDto) {
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const existing = await tx.posSale.findFirst({
          where: { id: item.id, companyId: ctx.companyId },
          select: { id: true, receiptNo: true, syncStatus: true, conflictDetails: true },
        });
        if (existing) {
          return {
            id: existing.id,
            status: 'duplicate' as const,
            receiptNo: existing.receiptNo,
            syncStatus: existing.syncStatus,
            conflictDetails: existing.conflictDetails,
          };
        }

        const shift = await tx.posShift.findFirst({
          where: { id: item.shiftId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
          include: { register: true },
        });
        if (!shift) throw notFound('POS shift');
        if (shift.status === 'reconciled') {
          throw new BusinessRuleException('SHIFT_RECONCILED', `Shift ${shift.shiftNo} is already reconciled`, 409);
        }

        if (item.customerId) {
          const customer = await this.customers.findById(tx, ctx.companyId, item.customerId);
          if (!customer) throw notFound('Customer');
        }

        const { calcInputs, totals } = await this.prepareCart(tx, ctx, item.lines, {
          amount: item.cartDiscountAmount,
          percent: item.cartDiscountPercent,
        });
        this.validatePayments(totals.totalAmount, item.payments);

        const soldAt = new Date(item.soldAt);
        if (Number.isNaN(soldAt.getTime())) throw invalid('soldAt', 'invalid ISO-8601 timestamp');

        const { formatted: receiptNo } = await this.sequences.next(tx, ctx.companyId, 'pos_receipt', soldAt);

        let cogsAmount = ZERO;
        const conflicts: {
          variantId: string;
          sku: string;
          requestedQty: string;
          availableQty: string;
          code: string;
          message: string;
        }[] = [];

        const saleLinesToCreate: {
          id: string;
          companyId: string;
          variantId: string;
          qty: Prisma.Decimal;
          unitPrice: Prisma.Decimal;
          unitCost: Prisma.Decimal;
          discountPercent: Prisma.Decimal;
          taxRate: Prisma.Decimal;
          lineTotal: Prisma.Decimal;
        }[] = [];

        for (const [idx, c] of calcInputs.entries()) {
          const lineId = randomUUID();
          let unitCost = effectiveVariantCost(c.variant);

          if (c.variant.product.isStockTracked) {
            await tx.$executeRaw`SAVEPOINT pos_offline_stock_issue`;
            try {
              const issued = await this.stock.issue(tx, {
                companyId: ctx.companyId,
                variantId: c.variant.id,
                warehouseId: shift.register.warehouseId,
                qty: c.qty,
                movementType: 'issue',
                refType: 'pos_sale',
                refId: item.id,
                refNo: receiptNo,
                lineRef: lineId,
                note: `Offline sync from device ${item.deviceId}`,
                createdBy: ctx.userId,
              });
              await tx.$executeRaw`RELEASE SAVEPOINT pos_offline_stock_issue`;
              unitCost = D(issued.ledger.unitCost);
            } catch (err) {
              await tx.$executeRaw`ROLLBACK TO SAVEPOINT pos_offline_stock_issue`;
              await tx.$executeRaw`RELEASE SAVEPOINT pos_offline_stock_issue`;
              if (err instanceof BusinessRuleException && err.code === 'INSUFFICIENT_STOCK') {
                const bal = await this.stock.getBalance(tx, ctx.companyId, c.variant.id, shift.register.warehouseId);
                unitCost = D(bal.avgCost).gt(ZERO) ? D(bal.avgCost) : effectiveVariantCost(c.variant);
                conflicts.push({
                  variantId: c.variant.id,
                  sku: c.variant.sku,
                  requestedQty: fmtQty(c.qty),
                  availableQty: bal.qtyAvailable,
                  code: err.code,
                  message: err.message,
                });
              } else {
                throw err;
              }
            }
          }

          cogsAmount = round4(cogsAmount.plus(round4(c.qty.mul(unitCost))));
          saleLinesToCreate.push({
            id: lineId,
            companyId: ctx.companyId,
            variantId: c.variant.id,
            qty: c.qty,
            unitPrice: c.unitPrice,
            unitCost,
            discountPercent: c.discountPercent,
            taxRate: c.taxRate,
            lineTotal: totals.lines[idx]!.lineTotal,
          });
        }

        let loyaltyEarned = ZERO;
        if (item.customerId) {
          const pointsPerUnit = await this.settings.getInTx<number>(tx, ctx.companyId, 'pos.loyaltyPointsPerUnit');
          loyaltyEarned = calculateLoyaltyPoints(totals.totalAmount, pointsPerUnit);
        }

        const hasConflict = conflicts.length > 0;
        const syncStatus = hasConflict ? 'conflict' : 'synced';
        const conflictDetails = hasConflict
          ? ({ reason: 'INSUFFICIENT_STOCK', items: conflicts } as Prisma.InputJsonValue)
          : Prisma.JsonNull;

        const sale = await tx.posSale.create({
          data: {
            id: item.id,
            companyId: ctx.companyId,
            branchId: shift.branchId,
            warehouseId: shift.register.warehouseId,
            shiftId: shift.id,
            receiptNo,
            customerId: item.customerId ?? null,
            deviceId: item.deviceId.trim(),
            isOffline: true,
            syncStatus,
            conflictDetails,
            currency: item.currency,
            subtotal: totals.subtotal,
            discountAmount: totals.discountAmount,
            taxAmount: totals.taxAmount,
            totalAmount: totals.totalAmount,
            cogsAmount,
            loyaltyEarned,
            status: 'completed',
            soldAt,
            createdBy: ctx.userId,
            lines: { create: saleLinesToCreate },
            payments: {
              create: item.payments.map((p) => ({
                companyId: ctx.companyId,
                method: p.method,
                amount: round4(D(p.amount)),
                reference: p.reference?.trim() || null,
              })),
            },
          },
          include: saleInclude,
        });

        if (item.customerId && loyaltyEarned.gt(ZERO)) {
          await tx.loyaltyLedger.create({
            data: {
              companyId: ctx.companyId,
              customerId: item.customerId,
              kind: 'earn',
              points: loyaltyEarned,
              sourceType: 'pos_sale',
              sourceId: sale.id,
            },
          });
        }

        const netRevenue = round4(sale.subtotal.minus(sale.discountAmount));
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'pos',
            action: 'sync_offline_sale',
            entityType: 'pos_sale',
            entityId: sale.id,
            after: {
              receiptNo: sale.receiptNo,
              deviceId: sale.deviceId,
              syncStatus: sale.syncStatus,
              totalAmount: fmtMoney(sale.totalAmount),
              conflictCount: conflicts.length,
            },
          }),
        );

        await this.outbox.publishInTx(tx, {
          companyId: ctx.companyId,
          type: 'pos.sale.completed',
          payload: {
            id: sale.id,
            sourceId: sale.id,
            saleId: sale.id,
            receiptNo: sale.receiptNo,
            shiftId: sale.shiftId,
            branchId: sale.branchId,
            warehouseId: sale.warehouseId,
            customerId: sale.customerId,
            date: sale.soldAt.toISOString().slice(0, 10),
            soldAt: sale.soldAt.toISOString(),
            currency: sale.currency,
            subtotal: fmtMoney(sale.subtotal),
            discountAmount: fmtMoney(sale.discountAmount),
            netRevenue: fmtMoney(netRevenue),
            taxAmount: fmtMoney(sale.taxAmount),
            totalAmount: fmtMoney(sale.totalAmount),
            cogsAmount: fmtMoney(sale.cogsAmount),
            loyaltyEarned: fmtMoney(sale.loyaltyEarned),
            isOffline: true,
            syncStatus: sale.syncStatus,
            payments: sale.payments.map((p) => ({ method: p.method, amount: fmtMoney(p.amount), reference: p.reference })),
            paymentTotals: summarizePaymentsByMethod(sale.payments),
          },
        });

        return {
          id: sale.id,
          status: hasConflict ? ('conflict' as const) : ('created' as const),
          receiptNo: sale.receiptNo,
          syncStatus: sale.syncStatus,
          conflictDetails: sale.conflictDetails,
        };
      });
    } catch (e) {
      // Handle concurrent duplicate offline sync hitting primary key constraint cleanly
      if (String((e as Error)?.message ?? e).includes('pos_sales_pkey')) {
        const dup = await this.prisma.withTenant(toTenant(ctx), (tx) =>
          tx.posSale.findFirst({
            where: { id: item.id, companyId: ctx.companyId },
            select: { id: true, receiptNo: true, syncStatus: true, conflictDetails: true },
          }),
        );
        if (dup) {
          return {
            id: dup.id,
            status: 'duplicate' as const,
            receiptNo: dup.receiptNo,
            syncStatus: dup.syncStatus,
            conflictDetails: dup.conflictDetails,
          };
        }
      }
      throw e;
    }
  }

  // ================================================================ POS Refunds (PRFD-, Integration I11)

  async listRefunds(ctx: RequestContext, q: ListPosRefundsDto) {
    const where: Prisma.PosRefundWhereInput = {
      companyId: ctx.companyId,
      ...strictBranchScope(ctx),
      ...(q.saleId ? { saleId: q.saleId } : {}),
      ...(q.shiftId ? { shiftId: q.shiftId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { refundNo: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['refundNo', 'totalAmount', 'status', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.posRefund.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.posRefund.count({ where }),
      ]);
      return toPage(rows.map(refundView), total, q);
    });
  }

  async getRefund(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.posRefund.findFirst({
        where: { id, companyId: ctx.companyId, ...strictBranchScope(ctx) },
      });
      if (!row) throw notFound('POS refund');
      return refundView(row);
    });
  }

  async requestRefund(ctx: RequestContext, meta: RequestMetadata, dto: RequestPosRefundDto) {
    const seen = new Set<string>();
    for (const [idx, l] of dto.lines.entries()) {
      if (seen.has(l.saleLineId)) throw invalid(`lines.${idx}.saleLineId`, 'duplicate saleLineId in refund');
      seen.add(l.saleLineId);
      if (D(l.qty).lte(ZERO)) throw invalid(`lines.${idx}.qty`, 'qty must be positive');
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM pos_sales WHERE id = ${dto.saleId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const sale = await tx.posSale.findFirst({
        where: { id: dto.saleId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: { ...saleInclude, refunds: { where: { status: { in: ['pending', 'approved'] } } } },
      });
      if (!sale) throw notFound('POS sale');
      if (sale.status !== 'completed' && sale.status !== 'partially_refunded') {
        throw new BusinessRuleException('INVALID_STATE', `POS sale in status "${sale.status}" cannot be refunded`, 409);
      }

      const shift = await tx.posShift.findFirst({
        where: { id: dto.shiftId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
      });
      if (!shift) throw notFound('POS shift');
      if (shift.status !== 'open') {
        throw new BusinessRuleException('SHIFT_NOT_OPEN', `Shift ${shift.shiftNo} is ${shift.status}`, 409);
      }

      // Compute already-refunded / pending-refunded quantities per saleLineId
      const alreadyRefundedQty = new Map<string, Prisma.Decimal>();
      for (const existingRef of sale.refunds) {
        const lines = Array.isArray(existingRef.lines) ? (existingRef.lines as unknown as StoredRefundLine[]) : [];
        for (const rl of lines) {
          const prev = alreadyRefundedQty.get(rl.saleLineId) ?? ZERO;
          alreadyRefundedQty.set(rl.saleLineId, prev.plus(D(rl.qty)));
        }
      }

      const saleLineMap = new Map(sale.lines.map((l) => [l.id, l]));
      const refundLines: StoredRefundLine[] = [];
      let totalAmount = ZERO;

      for (const [idx, l] of dto.lines.entries()) {
        const sl = saleLineMap.get(l.saleLineId);
        if (!sl) throw invalid(`lines.${idx}.saleLineId`, 'saleLineId does not belong to this POS sale');
        const reqQty = D(l.qty);
        const prevQty = alreadyRefundedQty.get(sl.id) ?? ZERO;
        const maxQty = sl.qty.minus(prevQty);
        if (reqQty.gt(maxQty)) {
          throw new BusinessRuleException(
            'OVER_REFUND',
            `Refund quantity ${fmtQty(reqQty)} exceeds refundable quantity ${fmtQty(maxQty)}`,
            422,
          );
        }
        const lineRefundAmount = reqQty.eq(sl.qty)
          ? sl.lineTotal
          : round4(sl.lineTotal.mul(reqQty).div(sl.qty));
        totalAmount = round4(totalAmount.plus(lineRefundAmount));
        refundLines.push({
          saleLineId: sl.id,
          variantId: sl.variantId,
          qty: fmtQty(reqQty),
          unitPrice: fmtMoney(sl.unitPrice),
          unitCost: fmtMoney(sl.unitCost),
          lineTotal: fmtMoney(lineRefundAmount),
        });
      }

      const { formatted: refundNo } = await this.sequences.next(tx, ctx.companyId, 'pos_refund');
      const created = await tx.posRefund.create({
        data: {
          companyId: ctx.companyId,
          branchId: sale.branchId,
          refundNo,
          saleId: sale.id,
          shiftId: shift.id,
          reason: dto.reason.trim(),
          refundMethod: dto.refundMethod,
          totalAmount,
          lines: refundLines as unknown as Prisma.InputJsonValue,
          status: 'pending',
          requestedBy: ctx.userId,
        },
      });

      const view = refundView(created);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'request_refund',
          entityType: 'pos_refund',
          entityId: created.id,
          after: { refundNo: created.refundNo, saleId: sale.id, totalAmount: view.totalAmount, status: 'pending' },
        }),
      );
      return view;
    });
  }

  /**
   * Integration I11 — Atomic POS Refund approval:
   * Refuses self-approval, restocks via `StockLedgerService.receive` (`return_in`),
   * reverses proportional loyalty via append-only `LoyaltyLedger` (`reversal`),
   * updates sale status, audits, and publishes `pos.refund.completed` in ONE transaction.
   */
  async approveRefund(ctx: RequestContext, meta: RequestMetadata, refundId: string, dto: DecidePosRefundDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM pos_refunds WHERE id = ${refundId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const refund = await tx.posRefund.findFirst({
        where: { id: refundId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
      });
      if (!refund) throw notFound('POS refund');
      if (refund.status !== 'pending') {
        throw new BusinessRuleException('INVALID_STATE', `POS refund ${refund.refundNo} is already ${refund.status}`, 409);
      }
      if (refund.requestedBy === ctx.userId) {
        throw new BusinessRuleException('SELF_APPROVAL', 'You cannot approve your own POS refund request', 403);
      }

      await tx.$queryRaw`SELECT id FROM pos_sales WHERE id = ${refund.saleId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const sale = await tx.posSale.findUniqueOrThrow({
        where: { id: refund.saleId },
        include: { lines: true, refunds: { where: { status: 'approved' } } },
      });

      const refundLines = Array.isArray(refund.lines) ? (refund.lines as unknown as StoredRefundLine[]) : [];
      const variantMap = await loadActiveVariants(
        tx,
        ctx.companyId,
        refundLines.map((l) => l.variantId),
      );

      let restockedCost = ZERO;
      for (const rl of refundLines) {
        const v = variantMap.get(rl.variantId)!;
        if (v.product.isStockTracked) {
          const qty = D(rl.qty);
          const unitCost = D(rl.unitCost);
          await this.stock.receive(tx, {
            companyId: ctx.companyId,
            variantId: rl.variantId,
            warehouseId: sale.warehouseId,
            qty,
            unitCost,
            movementType: 'return_in',
            refType: 'pos_refund',
            refId: refund.id,
            refNo: refund.refundNo,
            lineRef: rl.saleLineId,
            note: dto.reason?.trim() || refund.reason,
            createdBy: ctx.userId,
          });
          restockedCost = round4(restockedCost.plus(round4(qty.mul(unitCost))));
        }
      }

      // Compute cumulative approved refunded quantities to determine full vs partial refund
      const approvedQtyByLine = new Map<string, Prisma.Decimal>();
      for (const prev of sale.refunds) {
        const pLines = Array.isArray(prev.lines) ? (prev.lines as unknown as StoredRefundLine[]) : [];
        for (const pl of pLines) {
          approvedQtyByLine.set(pl.saleLineId, (approvedQtyByLine.get(pl.saleLineId) ?? ZERO).plus(D(pl.qty)));
        }
      }
      for (const rl of refundLines) {
        approvedQtyByLine.set(rl.saleLineId, (approvedQtyByLine.get(rl.saleLineId) ?? ZERO).plus(D(rl.qty)));
      }
      const fullyRefunded = sale.lines.every((sl) => (approvedQtyByLine.get(sl.id) ?? ZERO).gte(sl.qty));
      const newSaleStatus = fullyRefunded ? 'refunded' : 'partially_refunded';

      // Reverse proportional loyalty points (append-only reversal row)
      let loyaltyReversed = ZERO;
      if (sale.customerId && sale.loyaltyEarned.gt(ZERO) && sale.totalAmount.gt(ZERO)) {
        const prevReversedAgg = await tx.loyaltyLedger.aggregate({
          where: {
            companyId: ctx.companyId,
            customerId: sale.customerId,
            kind: 'reversal',
            sourceType: 'pos_refund',
            sourceId: { in: sale.refunds.map((r) => r.id) },
          },
          _sum: { points: true },
        });
        const alreadyReversedAbs = (prevReversedAgg._sum.points ?? ZERO).abs();
        const remainingEarn = Prisma.Decimal.max(ZERO, sale.loyaltyEarned.minus(alreadyReversedAbs));
        loyaltyReversed = fullyRefunded
          ? remainingEarn
          : Prisma.Decimal.min(remainingEarn, round4(sale.loyaltyEarned.mul(refund.totalAmount).div(sale.totalAmount)));

        if (loyaltyReversed.gt(ZERO)) {
          await tx.loyaltyLedger.create({
            data: {
              companyId: ctx.companyId,
              customerId: sale.customerId,
              kind: 'reversal',
              points: loyaltyReversed.neg(),
              sourceType: 'pos_refund',
              sourceId: refund.id,
            },
          });
        }
      }

      const approvedAt = new Date();
      const updatedRefund = await tx.posRefund.update({
        where: { id: refund.id },
        data: {
          status: 'approved',
          approvedBy: ctx.userId,
          approvedAt,
        },
      });

      await tx.posSale.update({
        where: { id: sale.id },
        data: { status: newSaleStatus },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'approve_refund',
          entityType: 'pos_refund',
          entityId: refund.id,
          before: { status: 'pending' },
          after: {
            status: 'approved',
            saleStatus: newSaleStatus,
            totalAmount: fmtMoney(refund.totalAmount),
            restockedCost: fmtMoney(restockedCost),
            loyaltyReversed: fmtMoney(loyaltyReversed),
          },
        }),
      );

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'pos.refund.completed',
        payload: {
          id: updatedRefund.id,
          sourceId: updatedRefund.id,
          refundId: updatedRefund.id,
          refundNo: updatedRefund.refundNo,
          saleId: updatedRefund.saleId,
          receiptNo: sale.receiptNo,
          shiftId: updatedRefund.shiftId,
          branchId: updatedRefund.branchId,
          date: approvedAt.toISOString().slice(0, 10),
          currency: sale.currency,
          refundMethod: updatedRefund.refundMethod,
          totalAmount: fmtMoney(updatedRefund.totalAmount),
          restockedCost: fmtMoney(restockedCost),
          loyaltyReversed: fmtMoney(loyaltyReversed),
          reason: updatedRefund.reason,
        },
      });

      return refundView(updatedRefund);
    });
  }

  async rejectRefund(ctx: RequestContext, meta: RequestMetadata, refundId: string, dto: DecidePosRefundDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM pos_refunds WHERE id = ${refundId}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const refund = await tx.posRefund.findFirst({
        where: { id: refundId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
      });
      if (!refund) throw notFound('POS refund');
      if (refund.status !== 'pending') {
        throw new BusinessRuleException('INVALID_STATE', `POS refund ${refund.refundNo} is already ${refund.status}`, 409);
      }

      const updated = await tx.posRefund.update({
        where: { id: refund.id },
        data: {
          status: 'rejected',
          approvedBy: ctx.userId,
          approvedAt: new Date(),
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'reject_refund',
          entityType: 'pos_refund',
          entityId: refund.id,
          before: { status: 'pending' },
          after: { status: 'rejected', reason: dto.reason?.trim() || null },
        }),
      );
      return refundView(updated);
    });
  }

  // ================================================================ Receipt Reprint (POS-06)

  async reprintReceipt(ctx: RequestContext, meta: RequestMetadata, saleId: string, dto: ReprintReceiptDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const sale = await tx.posSale.findFirst({
        where: { id: saleId, companyId: ctx.companyId, ...strictBranchScope(ctx) },
        include: {
          ...saleInclude,
          shift: { include: { register: { select: { id: true, code: true, name: true } } } },
        },
      });
      if (!sale) throw notFound('POS sale');
      if (sale.status === 'held' || sale.status === 'voided') {
        throw new BusinessRuleException('INVALID_STATE', `Cannot reprint receipt for sale in status "${sale.status}"`, 409);
      }

      const template = dto.templateId
        ? await tx.posReceiptTemplate.findFirst({ where: { id: dto.templateId, companyId: ctx.companyId } })
        : await tx.posReceiptTemplate.findFirst({
            where: { companyId: ctx.companyId, isDefault: true },
            orderBy: { createdAt: 'asc' },
          });
      if (dto.templateId && !template) throw notFound('Receipt template');

      const [company, branch, variants, customer] = await Promise.all([
        tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { name: true } }),
        tx.branch.findUnique({ where: { id: sale.branchId }, select: { code: true, name: true } }),
        tx.productVariant.findMany({
          where: { companyId: ctx.companyId, id: { in: sale.lines.map((l) => l.variantId) } },
          select: { id: true, sku: true, name: true },
        }),
        sale.customerId ? this.customers.findById(tx, ctx.companyId, sale.customerId) : Promise.resolve(null),
      ]);

      const variantById = new Map(variants.map((v) => [v.id, v]));
      const paySummary = calculatePaymentSummary(sale.totalAmount, sale.payments);
      const reprintedAt = new Date();

      const headerText = template?.headerText ?? company.name;
      const footerText = template?.footerText ?? 'Thank you for your business!';
      const format = template?.format ?? 'thermal_80mm';

      const receiptLines = sale.lines.map((l) => {
        const v = variantById.get(l.variantId);
        return {
          variantId: l.variantId,
          sku: v?.sku ?? l.variantId,
          name: v?.name ?? 'Item',
          qty: fmtQty(l.qty),
          unitPrice: fmtMoney(l.unitPrice),
          discountPercent: fmtRate(l.discountPercent),
          taxRate: fmtRate(l.taxRate),
          lineTotal: fmtMoney(l.lineTotal),
        };
      });

      const renderedLines = [
        headerText,
        `*** REPRINT ***`,
        `Receipt: ${sale.receiptNo}`,
        `Branch: ${branch?.name ?? sale.branchId} | Register: ${sale.shift.register.code}`,
        `Date: ${sale.soldAt.toISOString()}`,
        ...(customer ? [`Customer: ${customer.name} (${customer.customerCode})`] : []),
        '--------------------------------',
        ...receiptLines.map((l) => `${l.name} (${l.sku}) x ${l.qty} @ ${l.unitPrice} = ${l.lineTotal}`),
        '--------------------------------',
        `Subtotal: ${fmtMoney(sale.subtotal)} ${sale.currency}`,
        `Discount: ${fmtMoney(sale.discountAmount)} ${sale.currency}`,
        `Tax:      ${fmtMoney(sale.taxAmount)} ${sale.currency}`,
        `TOTAL:    ${fmtMoney(sale.totalAmount)} ${sale.currency}`,
        `Change:   ${fmtMoney(paySummary.changeDue)} ${sale.currency}`,
        footerText,
      ];

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'pos',
          action: 'reprint',
          entityType: 'pos_sale',
          entityId: sale.id,
          after: {
            receiptNo: sale.receiptNo,
            templateId: template?.id ?? null,
            format,
            reason: dto.reason?.trim() || null,
          },
        }),
      );

      return {
        saleId: sale.id,
        receiptNo: sale.receiptNo,
        reprint: true,
        reprintedAt,
        template: {
          id: template?.id ?? null,
          name: template?.name ?? 'System Default',
          format,
          headerText,
          footerText,
        },
        company: company.name,
        branch: branch ? { code: branch.code, name: branch.name } : null,
        register: sale.shift.register,
        soldAt: sale.soldAt,
        customer: customer ? { id: customer.id, code: customer.customerCode, name: customer.name } : null,
        currency: sale.currency,
        lines: receiptLines,
        subtotal: fmtMoney(sale.subtotal),
        discountAmount: fmtMoney(sale.discountAmount),
        taxAmount: fmtMoney(sale.taxAmount),
        totalAmount: fmtMoney(sale.totalAmount),
        payments: sale.payments.map((p) => ({ method: p.method, amount: fmtMoney(p.amount), reference: p.reference })),
        changeDue: fmtMoney(paySummary.changeDue),
        loyaltyEarned: fmtMoney(sale.loyaltyEarned),
        renderedText: renderedLines.join('\n'),
      };
    });
  }

  // ================================================================ Loyalty Balance (POS-07)

  async getCustomerLoyalty(ctx: RequestContext, customerId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const customer = await this.customers.findById(tx, ctx.companyId, customerId);
      if (!customer) throw notFound('Customer');

      const [sumAgg, entries] = await Promise.all([
        tx.loyaltyLedger.aggregate({
          where: { companyId: ctx.companyId, customerId },
          _sum: { points: true },
        }),
        tx.loyaltyLedger.findMany({
          where: { companyId: ctx.companyId, customerId },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      ]);

      return {
        customerId: customer.id,
        customerCode: customer.customerCode,
        customerName: customer.name,
        balance: fmtMoney(sumAgg._sum.points ?? ZERO),
        entries: entries.map((e) => ({
          id: e.id,
          kind: e.kind,
          points: fmtMoney(e.points),
          sourceType: e.sourceType,
          sourceId: e.sourceId,
          createdAt: e.createdAt,
        })),
      };
    });
  }
}
