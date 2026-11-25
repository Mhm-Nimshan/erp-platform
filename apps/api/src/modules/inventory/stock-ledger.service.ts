import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound } from '../rbac/guards';
import { SettingsService } from '../settings/settings.service';
import {
  ConsumeReservationDto,
  IssueStockDto,
  ListBalancesDto,
  ListLedgerDto,
  ListReservationsDto,
  ReceiveStockDto,
  ReleaseReservationDto,
  ReserveStockDto,
} from './dto/stock.dto';
import {
  computeReconciliationDrifts,
  D,
  DecimalInput,
  fmtCost,
  fmtQty,
  shouldTriggerLowStockAlert,
  validateUnitDecimals,
  weightedAverageCost,
  ZERO,
} from './inventory.logic';
import { InboundMovementType, loadVisibleWarehouse, OutboundMovementType, Tx, warehouseBranchScope } from './inventory.shared';

// ------------------------------------------------------------------ Public transactional contracts

export interface ReceiveStockInput {
  companyId: string;
  variantId: string;
  warehouseId: string;
  locationId?: string | null;
  qty: DecimalInput;
  unitCost: DecimalInput;
  movementType?: InboundMovementType;
  refType: string;
  refId: string;
  refNo?: string | null;
  lineRef?: string | null;
  note?: string | null;
  createdBy?: string | null;
}

export interface IssueStockInput {
  companyId: string;
  variantId: string;
  warehouseId: string;
  locationId?: string | null;
  qty: DecimalInput;
  movementType?: OutboundMovementType;
  refType: string;
  refId: string;
  refNo?: string | null;
  lineRef?: string | null;
  note?: string | null;
  createdBy?: string | null;
}

export interface AdjustStockLineInput {
  companyId: string;
  variantId: string;
  warehouseId: string;
  locationId?: string | null;
  qtyChange: DecimalInput;
  unitCost?: DecimalInput | null;
  refType: string;
  refId: string;
  refNo?: string | null;
  lineRef?: string | null;
  note?: string | null;
  createdBy?: string | null;
}

export interface ReserveStockInput {
  companyId: string;
  variantId: string;
  warehouseId: string;
  qty: DecimalInput;
  refType: string;
  refId: string;
  createdBy?: string | null;
}

export interface ReleaseReservationInput {
  companyId: string;
  reservationId: string;
  qty?: DecimalInput;
}

export interface ConsumeReservationInput {
  companyId: string;
  reservationId: string;
  qty?: DecimalInput;
  locationId?: string | null;
  refNo?: string | null;
  lineRef?: string | null;
  note?: string | null;
  createdBy?: string | null;
}

export interface StockBalanceView {
  variantId: string;
  warehouseId: string;
  qtyOnHand: string;
  qtyReserved: string;
  qtyAvailable: string;
  avgCost: string;
}

export interface StockLedgerView {
  id: string;
  seq: number;
  variantId: string;
  warehouseId: string;
  locationId: string | null;
  movementType: string;
  qtyChange: string;
  unitCost: string;
  balanceAfter: string;
  refType: string;
  refId: string;
  refNo: string | null;
  lineRef: string | null;
  note: string | null;
  createdBy: string | null;
  createdAt: Date;
}

export interface StockReservationView {
  id: string;
  variantId: string;
  warehouseId: string;
  qtyReserved: string;
  qtyOpen: string;
  status: string;
  refType: string;
  refId: string;
  createdBy: string | null;
  createdAt: Date;
  closedAt: Date | null;
}

interface LockedBalanceRow {
  id: string;
  qty_on_hand: Prisma.Decimal | string;
  qty_reserved: Prisma.Decimal | string;
  avg_cost: Prisma.Decimal | string;
}

const formatLedger = (r: Prisma.StockLedgerGetPayload<object>): StockLedgerView => ({
  id: r.id,
  seq: r.seq,
  variantId: r.variantId,
  warehouseId: r.warehouseId,
  locationId: r.locationId,
  movementType: r.movementType,
  qtyChange: fmtQty(r.qtyChange),
  unitCost: fmtCost(r.unitCost),
  balanceAfter: fmtQty(r.balanceAfter),
  refType: r.refType,
  refId: r.refId,
  refNo: r.refNo,
  lineRef: r.lineRef,
  note: r.note,
  createdBy: r.createdBy,
  createdAt: r.createdAt,
});

const formatReservation = (r: Prisma.StockReservationGetPayload<object>): StockReservationView => ({
  id: r.id,
  variantId: r.variantId,
  warehouseId: r.warehouseId,
  qtyReserved: fmtQty(r.qtyReserved),
  qtyOpen: fmtQty(r.qtyOpen),
  status: r.status,
  refType: r.refType,
  refId: r.refId,
  createdBy: r.createdBy,
  createdAt: r.createdAt,
  closedAt: r.closedAt,
});

const formatBalance = (
  variantId: string,
  warehouseId: string,
  qtyOnHand: Prisma.Decimal,
  qtyReserved: Prisma.Decimal,
  avgCost: Prisma.Decimal,
): StockBalanceView => ({
  variantId,
  warehouseId,
  qtyOnHand: fmtQty(qtyOnHand),
  qtyReserved: fmtQty(qtyReserved),
  qtyAvailable: fmtQty(qtyOnHand.minus(qtyReserved)),
  avgCost: fmtCost(avgCost),
});

/**
 * Core transactional stock ledger & balance engine.
 * Exported from InventoryModule for Procurement (GRN), Sales (reservations & dispatch), and POS (sales & returns).
 */
@Injectable()
export class StockLedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly outbox: OutboxService,
  ) {}

  // ================================================================ Internal locking & validation helpers

  private async validateVariantAndQty(tx: Tx, companyId: string, variantId: string, qty: Prisma.Decimal) {
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, companyId, deletedAt: null, product: { deletedAt: null } },
      include: { product: { include: { unit: { select: { id: true, code: true, decimals: true } } } } },
    });
    if (!variant) throw new BusinessRuleException('VARIANT_NOT_FOUND', 'Product variant not found', 422);
    if (!variant.product.isStockTracked) {
      throw new BusinessRuleException('PRODUCT_NOT_STOCK_TRACKED', `Product "${variant.product.code}" is not stock-tracked`, 422);
    }
    if (!validateUnitDecimals(qty, variant.product.unit.decimals)) {
      throw new BusinessRuleException(
        'INVALID_QUANTITY_PRECISION',
        `Quantity for unit "${variant.product.unit.code}" allows at most ${variant.product.unit.decimals} decimal place(s)`,
        422,
      );
    }
    return variant;
  }

  private async validateWarehouseAndLocation(tx: Tx, companyId: string, warehouseId: string, locationId?: string | null) {
    const warehouse = await tx.warehouse.findFirst({
      where: { id: warehouseId, companyId },
      select: { id: true, code: true, name: true, isActive: true },
    });
    if (!warehouse) throw new BusinessRuleException('WAREHOUSE_NOT_FOUND', 'Warehouse not found', 422);
    if (!warehouse.isActive) throw new BusinessRuleException('WAREHOUSE_INACTIVE', `Warehouse "${warehouse.code}" is inactive`, 422);
    if (locationId) {
      const loc = await tx.warehouseLocation.findFirst({
        where: { id: locationId, warehouseId, companyId, isActive: true },
        select: { id: true },
      });
      if (!loc) throw new BusinessRuleException('LOCATION_NOT_FOUND', 'Warehouse location not found or inactive', 422);
    }
    return warehouse;
  }

  /**
   * Race-proof balance row lock: ensures the (variant, warehouse) balance row exists via INSERT ON CONFLICT DO NOTHING,
   * then acquires a PostgreSQL FOR UPDATE row lock so concurrent movements/reservations serialise cleanly.
   */
  private async lockBalance(tx: Tx, companyId: string, variantId: string, warehouseId: string) {
    await tx.$executeRaw`
      INSERT INTO stock_balances (id, company_id, variant_id, warehouse_id, qty_on_hand, qty_reserved, avg_cost, updated_at)
      VALUES (${randomUUID()}::uuid, ${companyId}::uuid, ${variantId}::uuid, ${warehouseId}::uuid, 0, 0, 0, NOW())
      ON CONFLICT (variant_id, warehouse_id) DO NOTHING
    `;
    const rows = await tx.$queryRaw<LockedBalanceRow[]>`
      SELECT id, qty_on_hand, qty_reserved, avg_cost
      FROM stock_balances
      WHERE company_id = ${companyId}::uuid AND variant_id = ${variantId}::uuid AND warehouse_id = ${warehouseId}::uuid
      FOR UPDATE
    `;
    const row = rows[0];
    if (!row) throw new BusinessRuleException('BALANCE_LOCK_FAILED', 'Unable to lock stock balance row', 500);
    return {
      id: row.id,
      qtyOnHand: D(row.qty_on_hand),
      qtyReserved: D(row.qty_reserved),
      avgCost: D(row.avg_cost),
    };
  }

  private async findIdempotentLedger(tx: Tx, companyId: string, refType: string, refId: string, lineRef?: string | null) {
    if (!lineRef) return null;
    return tx.stockLedger.findFirst({ where: { companyId, refType, refId, lineRef } });
  }

  private async maybeEmitLowStock(
    tx: Tx,
    companyId: string,
    variant: { id: string; sku: string; product: { id: string; code: string; name: string } },
    warehouse: { id: string; code: string; name: string },
    oldQtyOnHand: Prisma.Decimal,
    newQtyOnHand: Prisma.Decimal,
  ): Promise<void> {
    const rl = await tx.reorderLevel.findUnique({
      where: { variantId_warehouseId: { variantId: variant.id, warehouseId: warehouse.id } },
    });
    if (!rl || !shouldTriggerLowStockAlert(oldQtyOnHand, newQtyOnHand, rl.reorderLevel)) return;

    const notifyUserIds = await this.settings.getInTx<string[]>(tx, companyId, 'inventory.lowStockNotifyUserIds');
    const qtyStr = fmtQty(newQtyOnHand);
    const levelStr = fmtQty(rl.reorderLevel);

    for (const userId of notifyUserIds) {
      await this.notifications.notifyInTx(tx, {
        companyId,
        userId,
        type: 'inventory.low_stock',
        vars: {
          productName: variant.product.name,
          sku: variant.sku,
          qtyOnHand: qtyStr,
          warehouse: warehouse.name,
          reorderLevel: levelStr,
        },
        data: { variantId: variant.id, productId: variant.product.id, warehouseId: warehouse.id },
      });
    }

    await this.outbox.publishInTx(tx, {
      companyId,
      type: 'inventory.low_stock',
      payload: {
        variantId: variant.id,
        productId: variant.product.id,
        productCode: variant.product.code,
        productName: variant.product.name,
        sku: variant.sku,
        warehouseId: warehouse.id,
        warehouseCode: warehouse.code,
        warehouseName: warehouse.name,
        qtyOnHand: qtyStr,
        reorderLevel: levelStr,
        reorderQty: fmtQty(rl.reorderQty),
      },
    });
  }

  // ================================================================ Exported Transactional API (accepting `tx`)

  /**
   * Receives stock into a warehouse, recalculating weighted-average cost and writing an append-only ledger row
   * inside the caller's transaction. Idempotent when `lineRef` is supplied.
   */
  async receive(
    tx: Tx,
    input: ReceiveStockInput,
  ): Promise<{ ledger: StockLedgerView; balance: StockBalanceView; idempotent: boolean }> {
    const qty = D(input.qty);
    const unitCost = D(input.unitCost);
    if (qty.lte(0)) throw new BusinessRuleException('INVALID_QUANTITY', 'Received quantity must be positive', 422);
    if (unitCost.lt(0)) throw new BusinessRuleException('INVALID_COST', 'Unit cost cannot be negative', 422);

    const existing = await this.findIdempotentLedger(tx, input.companyId, input.refType, input.refId, input.lineRef);
    if (existing) {
      const bal = await this.getBalance(tx, input.companyId, input.variantId, input.warehouseId);
      return { ledger: formatLedger(existing), balance: bal, idempotent: true };
    }

    await this.validateVariantAndQty(tx, input.companyId, input.variantId, qty);
    await this.validateWarehouseAndLocation(tx, input.companyId, input.warehouseId, input.locationId);

    const bal = await this.lockBalance(tx, input.companyId, input.variantId, input.warehouseId);
    const newQty = bal.qtyOnHand.plus(qty);
    const newAvgCost = weightedAverageCost(bal.qtyOnHand, bal.avgCost, qty, unitCost);

    const ledger = await tx.stockLedger.create({
      data: {
        companyId: input.companyId,
        variantId: input.variantId,
        warehouseId: input.warehouseId,
        locationId: input.locationId ?? null,
        movementType: input.movementType ?? 'receipt',
        qtyChange: qty,
        unitCost: unitCost.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP),
        balanceAfter: newQty,
        refType: input.refType,
        refId: input.refId,
        refNo: input.refNo ?? null,
        lineRef: input.lineRef ?? null,
        note: input.note?.trim() || null,
        createdBy: input.createdBy ?? null,
      },
    });

    await tx.stockBalance.update({
      where: { id: bal.id },
      data: { qtyOnHand: newQty, avgCost: newAvgCost, updatedAt: new Date() },
    });

    return {
      ledger: formatLedger(ledger),
      balance: formatBalance(input.variantId, input.warehouseId, newQty, bal.qtyReserved, newAvgCost),
      idempotent: false,
    };
  }

  /**
   * Issues stock from a warehouse at the current weighted-average cost inside the caller's transaction.
   * Refuses if available stock (`qtyOnHand - qtyReserved`) is insufficient unless `inventory.allowNegativeStock` is true.
   */
  async issue(
    tx: Tx,
    input: IssueStockInput,
  ): Promise<{ ledger: StockLedgerView; balance: StockBalanceView; idempotent: boolean }> {
    const qty = D(input.qty);
    if (qty.lte(0)) throw new BusinessRuleException('INVALID_QUANTITY', 'Issued quantity must be positive', 422);

    const existing = await this.findIdempotentLedger(tx, input.companyId, input.refType, input.refId, input.lineRef);
    if (existing) {
      const bal = await this.getBalance(tx, input.companyId, input.variantId, input.warehouseId);
      return { ledger: formatLedger(existing), balance: bal, idempotent: true };
    }

    const variant = await this.validateVariantAndQty(tx, input.companyId, input.variantId, qty);
    const warehouse = await this.validateWarehouseAndLocation(tx, input.companyId, input.warehouseId, input.locationId);

    const bal = await this.lockBalance(tx, input.companyId, input.variantId, input.warehouseId);
    const available = bal.qtyOnHand.minus(bal.qtyReserved);
    const allowNegative = await this.settings.getInTx<boolean>(tx, input.companyId, 'inventory.allowNegativeStock');
    if (!allowNegative && available.lt(qty)) {
      throw new BusinessRuleException(
        'INSUFFICIENT_STOCK',
        `Insufficient available stock for "${variant.sku}" at "${warehouse.code}": ${fmtQty(available)} available, ${fmtQty(qty)} requested`,
        409,
      );
    }

    const newQty = bal.qtyOnHand.minus(qty);
    const ledger = await tx.stockLedger.create({
      data: {
        companyId: input.companyId,
        variantId: input.variantId,
        warehouseId: input.warehouseId,
        locationId: input.locationId ?? null,
        movementType: input.movementType ?? 'issue',
        qtyChange: qty.neg(),
        unitCost: bal.avgCost,
        balanceAfter: newQty,
        refType: input.refType,
        refId: input.refId,
        refNo: input.refNo ?? null,
        lineRef: input.lineRef ?? null,
        note: input.note?.trim() || null,
        createdBy: input.createdBy ?? null,
      },
    });

    await tx.stockBalance.update({
      where: { id: bal.id },
      data: { qtyOnHand: newQty, updatedAt: new Date() },
    });

    await this.maybeEmitLowStock(tx, input.companyId, variant, warehouse, bal.qtyOnHand, newQty);

    return {
      ledger: formatLedger(ledger),
      balance: formatBalance(input.variantId, input.warehouseId, newQty, bal.qtyReserved, bal.avgCost),
      idempotent: false,
    };
  }

  /**
   * Posts a signed stock adjustment ledger entry (`movementType = 'adjustment'`).
   * Positive changes recalculate weighted average cost; negative changes post at current `avgCost` and enforce negative-stock rules.
   */
  async adjustLine(
    tx: Tx,
    input: AdjustStockLineInput,
  ): Promise<{ ledger: StockLedgerView; balance: StockBalanceView; idempotent: boolean }> {
    const qtyChange = D(input.qtyChange);
    if (qtyChange.eq(0)) throw new BusinessRuleException('INVALID_QUANTITY', 'Adjustment quantity change cannot be zero', 422);

    const existing = await this.findIdempotentLedger(tx, input.companyId, input.refType, input.refId, input.lineRef);
    if (existing) {
      const bal = await this.getBalance(tx, input.companyId, input.variantId, input.warehouseId);
      return { ledger: formatLedger(existing), balance: bal, idempotent: true };
    }

    const variant = await this.validateVariantAndQty(tx, input.companyId, input.variantId, qtyChange.abs());
    const warehouse = await this.validateWarehouseAndLocation(tx, input.companyId, input.warehouseId, input.locationId);

    const bal = await this.lockBalance(tx, input.companyId, input.variantId, input.warehouseId);

    if (qtyChange.gt(0)) {
      const unitCost =
        input.unitCost !== undefined && input.unitCost !== null
          ? D(input.unitCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
          : bal.avgCost;
      if (unitCost.lt(0)) throw new BusinessRuleException('INVALID_COST', 'Unit cost cannot be negative', 422);

      const newQty = bal.qtyOnHand.plus(qtyChange);
      const newAvgCost = weightedAverageCost(bal.qtyOnHand, bal.avgCost, qtyChange, unitCost);

      const ledger = await tx.stockLedger.create({
        data: {
          companyId: input.companyId,
          variantId: input.variantId,
          warehouseId: input.warehouseId,
          locationId: input.locationId ?? null,
          movementType: 'adjustment',
          qtyChange,
          unitCost,
          balanceAfter: newQty,
          refType: input.refType,
          refId: input.refId,
          refNo: input.refNo ?? null,
          lineRef: input.lineRef ?? null,
          note: input.note?.trim() || null,
          createdBy: input.createdBy ?? null,
        },
      });
      await tx.stockBalance.update({
        where: { id: bal.id },
        data: { qtyOnHand: newQty, avgCost: newAvgCost, updatedAt: new Date() },
      });
      return {
        ledger: formatLedger(ledger),
        balance: formatBalance(input.variantId, input.warehouseId, newQty, bal.qtyReserved, newAvgCost),
        idempotent: false,
      };
    }

    // Negative adjustment
    const absQty = qtyChange.abs();
    const available = bal.qtyOnHand.minus(bal.qtyReserved);
    const allowNegative = await this.settings.getInTx<boolean>(tx, input.companyId, 'inventory.allowNegativeStock');
    if (!allowNegative && available.lt(absQty)) {
      throw new BusinessRuleException(
        'INSUFFICIENT_STOCK',
        `Insufficient available stock for "${variant.sku}" at "${warehouse.code}": ${fmtQty(available)} available, ${fmtQty(absQty)} requested`,
        409,
      );
    }

    const newQty = bal.qtyOnHand.minus(absQty);
    const ledger = await tx.stockLedger.create({
      data: {
        companyId: input.companyId,
        variantId: input.variantId,
        warehouseId: input.warehouseId,
        locationId: input.locationId ?? null,
        movementType: 'adjustment',
        qtyChange,
        unitCost: bal.avgCost,
        balanceAfter: newQty,
        refType: input.refType,
        refId: input.refId,
        refNo: input.refNo ?? null,
        lineRef: input.lineRef ?? null,
        note: input.note?.trim() || null,
        createdBy: input.createdBy ?? null,
      },
    });
    await tx.stockBalance.update({
      where: { id: bal.id },
      data: { qtyOnHand: newQty, updatedAt: new Date() },
    });

    await this.maybeEmitLowStock(tx, input.companyId, variant, warehouse, bal.qtyOnHand, newQty);

    return {
      ledger: formatLedger(ledger),
      balance: formatBalance(input.variantId, input.warehouseId, newQty, bal.qtyReserved, bal.avgCost),
      idempotent: false,
    };
  }

  /**
   * Reserves stock against a warehouse balance inside the caller's transaction (e.g. Sales Order confirmation).
   * Enforces available stock check (`qtyOnHand - qtyReserved >= qty`) under `FOR UPDATE` unless negative stock is allowed.
   */
  async reserve(
    tx: Tx,
    input: ReserveStockInput,
  ): Promise<{ reservation: StockReservationView; balance: StockBalanceView }> {
    const qty = D(input.qty);
    if (qty.lte(0)) throw new BusinessRuleException('INVALID_QUANTITY', 'Reserved quantity must be positive', 422);

    const variant = await this.validateVariantAndQty(tx, input.companyId, input.variantId, qty);
    const warehouse = await this.validateWarehouseAndLocation(tx, input.companyId, input.warehouseId);

    const bal = await this.lockBalance(tx, input.companyId, input.variantId, input.warehouseId);
    const available = bal.qtyOnHand.minus(bal.qtyReserved);
    const allowNegative = await this.settings.getInTx<boolean>(tx, input.companyId, 'inventory.allowNegativeStock');
    if (!allowNegative && available.lt(qty)) {
      throw new BusinessRuleException(
        'INSUFFICIENT_STOCK',
        `Insufficient available stock to reserve "${variant.sku}" at "${warehouse.code}": ${fmtQty(available)} available, ${fmtQty(qty)} requested`,
        409,
      );
    }

    const newReserved = bal.qtyReserved.plus(qty);
    await tx.stockBalance.update({
      where: { id: bal.id },
      data: { qtyReserved: newReserved, updatedAt: new Date() },
    });

    const reservation = await tx.stockReservation.create({
      data: {
        companyId: input.companyId,
        variantId: input.variantId,
        warehouseId: input.warehouseId,
        qtyReserved: qty,
        qtyOpen: qty,
        status: 'active',
        refType: input.refType,
        refId: input.refId,
        createdBy: input.createdBy ?? null,
      },
    });

    return {
      reservation: formatReservation(reservation),
      balance: formatBalance(input.variantId, input.warehouseId, bal.qtyOnHand, newReserved, bal.avgCost),
    };
  }

  /** Releases all or part of an active stock reservation inside the caller's transaction. */
  async releaseReservation(
    tx: Tx,
    input: ReleaseReservationInput,
  ): Promise<{ reservation: StockReservationView; balance: StockBalanceView }> {
    await tx.$queryRaw`SELECT id FROM stock_reservations WHERE id = ${input.reservationId}::uuid AND company_id = ${input.companyId}::uuid FOR UPDATE`;
    const resRow = await tx.stockReservation.findFirst({ where: { id: input.reservationId, companyId: input.companyId } });
    if (!resRow) throw notFound('Stock reservation');
    if (resRow.status !== 'active') {
      throw new BusinessRuleException('INVALID_STATE', `Reservation is already ${resRow.status}`, 409);
    }

    const releaseQty = input.qty !== undefined ? D(input.qty) : resRow.qtyOpen;
    if (releaseQty.lte(0) || releaseQty.gt(resRow.qtyOpen)) {
      throw new BusinessRuleException(
        'INVALID_QUANTITY',
        `Release quantity must be positive and at most ${fmtQty(resRow.qtyOpen)}`,
        422,
      );
    }

    const bal = await this.lockBalance(tx, input.companyId, resRow.variantId, resRow.warehouseId);
    const newReserved = Prisma.Decimal.max(ZERO, bal.qtyReserved.minus(releaseQty));
    const newOpen = resRow.qtyOpen.minus(releaseQty);
    const isClosed = newOpen.eq(0);

    await tx.stockBalance.update({
      where: { id: bal.id },
      data: { qtyReserved: newReserved, updatedAt: new Date() },
    });

    const updated = await tx.stockReservation.update({
      where: { id: resRow.id },
      data: {
        qtyOpen: newOpen,
        status: isClosed ? 'released' : 'active',
        closedAt: isClosed ? new Date() : null,
      },
    });

    return {
      reservation: formatReservation(updated),
      balance: formatBalance(resRow.variantId, resRow.warehouseId, bal.qtyOnHand, newReserved, bal.avgCost),
    };
  }

  /**
   * Consumes all or part of an active reservation by converting the hold into an outbound stock ledger issue
   * in a single atomic transaction.
   */
  async consumeReservation(
    tx: Tx,
    input: ConsumeReservationInput,
  ): Promise<{ reservation: StockReservationView; ledger: StockLedgerView; balance: StockBalanceView }> {
    await tx.$queryRaw`SELECT id FROM stock_reservations WHERE id = ${input.reservationId}::uuid AND company_id = ${input.companyId}::uuid FOR UPDATE`;
    const resRow = await tx.stockReservation.findFirst({ where: { id: input.reservationId, companyId: input.companyId } });
    if (!resRow) throw notFound('Stock reservation');
    if (resRow.status !== 'active') {
      throw new BusinessRuleException('INVALID_STATE', `Reservation is already ${resRow.status}`, 409);
    }

    const consumeQty = input.qty !== undefined ? D(input.qty) : resRow.qtyOpen;
    if (consumeQty.lte(0) || consumeQty.gt(resRow.qtyOpen)) {
      throw new BusinessRuleException(
        'INVALID_QUANTITY',
        `Consume quantity must be positive and at most ${fmtQty(resRow.qtyOpen)}`,
        422,
      );
    }

    const variant = await this.validateVariantAndQty(tx, input.companyId, resRow.variantId, consumeQty);
    const warehouse = await this.validateWarehouseAndLocation(tx, input.companyId, resRow.warehouseId, input.locationId);

    const bal = await this.lockBalance(tx, input.companyId, resRow.variantId, resRow.warehouseId);
    const allowNegative = await this.settings.getInTx<boolean>(tx, input.companyId, 'inventory.allowNegativeStock');
    if (!allowNegative && bal.qtyOnHand.lt(consumeQty)) {
      throw new BusinessRuleException(
        'INSUFFICIENT_STOCK',
        `Insufficient on-hand stock to fulfil reservation: ${fmtQty(bal.qtyOnHand)} on hand, ${fmtQty(consumeQty)} requested`,
        409,
      );
    }

    const newOnHand = bal.qtyOnHand.minus(consumeQty);
    const newReserved = Prisma.Decimal.max(ZERO, bal.qtyReserved.minus(consumeQty));
    const newOpen = resRow.qtyOpen.minus(consumeQty);
    const isClosed = newOpen.eq(0);

    const ledger = await tx.stockLedger.create({
      data: {
        companyId: input.companyId,
        variantId: resRow.variantId,
        warehouseId: resRow.warehouseId,
        locationId: input.locationId ?? null,
        movementType: 'issue',
        qtyChange: consumeQty.neg(),
        unitCost: bal.avgCost,
        balanceAfter: newOnHand,
        refType: resRow.refType,
        refId: resRow.refId,
        refNo: input.refNo ?? null,
        lineRef: input.lineRef ?? null,
        note: input.note?.trim() || null,
        createdBy: input.createdBy ?? null,
      },
    });

    await tx.stockBalance.update({
      where: { id: bal.id },
      data: { qtyOnHand: newOnHand, qtyReserved: newReserved, updatedAt: new Date() },
    });

    const updatedRes = await tx.stockReservation.update({
      where: { id: resRow.id },
      data: {
        qtyOpen: newOpen,
        status: isClosed ? 'fulfilled' : 'active',
        closedAt: isClosed ? new Date() : null,
      },
    });

    await this.maybeEmitLowStock(tx, input.companyId, variant, warehouse, bal.qtyOnHand, newOnHand);

    return {
      reservation: formatReservation(updatedRes),
      ledger: formatLedger(ledger),
      balance: formatBalance(resRow.variantId, resRow.warehouseId, newOnHand, newReserved, bal.avgCost),
    };
  }

  /** Returns the current stock balance for one variant at one warehouse inside the caller's transaction. */
  async getBalance(tx: Tx, companyId: string, variantId: string, warehouseId: string): Promise<StockBalanceView> {
    const row = await tx.stockBalance.findFirst({ where: { companyId, variantId, warehouseId } });
    if (!row) return formatBalance(variantId, warehouseId, ZERO, ZERO, ZERO);
    return formatBalance(variantId, warehouseId, row.qtyOnHand, row.qtyReserved, row.avgCost);
  }

  // ================================================================ HTTP-facing wrappers & queries

  async receiveHttp(ctx: RequestContext, meta: RequestMetadata, dto: ReceiveStockDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleWarehouse(tx, ctx, dto.warehouseId);
      const result = await this.receive(tx, {
        companyId: ctx.companyId,
        variantId: dto.variantId,
        warehouseId: dto.warehouseId,
        locationId: dto.locationId,
        qty: dto.qty,
        unitCost: dto.unitCost,
        movementType: dto.movementType ?? 'receipt',
        refType: dto.refType.trim(),
        refId: dto.refId.trim(),
        refNo: dto.refNo?.trim() || null,
        lineRef: dto.lineRef?.trim() || null,
        note: dto.note,
        createdBy: ctx.userId,
      });
      if (!result.idempotent) {
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'inventory',
            action: 'stock_receive',
            entityType: 'stock_ledger',
            entityId: result.ledger.id,
            after: {
              variantId: dto.variantId,
              warehouseId: dto.warehouseId,
              qty: result.ledger.qtyChange,
              unitCost: result.ledger.unitCost,
              balanceAfter: result.ledger.balanceAfter,
              avgCost: result.balance.avgCost,
              refType: result.ledger.refType,
              refId: result.ledger.refId,
            },
          }),
        );
      }
      return result;
    });
  }

  async issueHttp(ctx: RequestContext, meta: RequestMetadata, dto: IssueStockDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleWarehouse(tx, ctx, dto.warehouseId);
      const result = await this.issue(tx, {
        companyId: ctx.companyId,
        variantId: dto.variantId,
        warehouseId: dto.warehouseId,
        locationId: dto.locationId,
        qty: dto.qty,
        movementType: dto.movementType ?? 'issue',
        refType: dto.refType.trim(),
        refId: dto.refId.trim(),
        refNo: dto.refNo?.trim() || null,
        lineRef: dto.lineRef?.trim() || null,
        note: dto.note,
        createdBy: ctx.userId,
      });
      if (!result.idempotent) {
        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'inventory',
            action: 'stock_issue',
            entityType: 'stock_ledger',
            entityId: result.ledger.id,
            after: {
              variantId: dto.variantId,
              warehouseId: dto.warehouseId,
              qtyChange: result.ledger.qtyChange,
              unitCost: result.ledger.unitCost,
              balanceAfter: result.ledger.balanceAfter,
              refType: result.ledger.refType,
              refId: result.ledger.refId,
            },
          }),
        );
      }
      return result;
    });
  }

  async reserveHttp(ctx: RequestContext, meta: RequestMetadata, dto: ReserveStockDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleWarehouse(tx, ctx, dto.warehouseId);
      const result = await this.reserve(tx, {
        companyId: ctx.companyId,
        variantId: dto.variantId,
        warehouseId: dto.warehouseId,
        qty: dto.qty,
        refType: dto.refType.trim(),
        refId: dto.refId.trim(),
        createdBy: ctx.userId,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'stock_reserve',
          entityType: 'stock_reservation',
          entityId: result.reservation.id,
          after: {
            variantId: dto.variantId,
            warehouseId: dto.warehouseId,
            qty: result.reservation.qtyReserved,
            refType: result.reservation.refType,
            refId: result.reservation.refId,
          },
        }),
      );
      return result;
    });
  }

  async releaseReservationHttp(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ReleaseReservationDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.stockReservation.findFirst({
        where: { id, companyId: ctx.companyId, warehouse: warehouseBranchScope(ctx) },
        select: { id: true },
      });
      if (!existing) throw notFound('Stock reservation');
      const result = await this.releaseReservation(tx, { companyId: ctx.companyId, reservationId: id, qty: dto.qty });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'stock_reservation_release',
          entityType: 'stock_reservation',
          entityId: id,
          after: { status: result.reservation.status, qtyOpen: result.reservation.qtyOpen },
        }),
      );
      return result;
    });
  }

  async consumeReservationHttp(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ConsumeReservationDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.stockReservation.findFirst({
        where: { id, companyId: ctx.companyId, warehouse: warehouseBranchScope(ctx) },
        select: { id: true },
      });
      if (!existing) throw notFound('Stock reservation');
      const result = await this.consumeReservation(tx, {
        companyId: ctx.companyId,
        reservationId: id,
        qty: dto.qty,
        locationId: dto.locationId,
        refNo: dto.refNo?.trim() || null,
        lineRef: dto.lineRef?.trim() || null,
        note: dto.note,
        createdBy: ctx.userId,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'stock_reservation_consume',
          entityType: 'stock_reservation',
          entityId: id,
          after: {
            status: result.reservation.status,
            qtyOpen: result.reservation.qtyOpen,
            ledgerId: result.ledger.id,
            balanceAfter: result.ledger.balanceAfter,
          },
        }),
      );
      return result;
    });
  }

  async listBalances(ctx: RequestContext, q: ListBalancesDto) {
    const where: Prisma.StockBalanceWhereInput = {
      companyId: ctx.companyId,
      warehouse: warehouseBranchScope(ctx),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.variantId ? { variantId: q.variantId } : {}),
      ...(q.productId ? { variant: { productId: q.productId } } : {}),
      ...(q.q
        ? {
            variant: {
              OR: [
                { sku: { contains: q.q, mode: 'insensitive' } },
                { name: { contains: q.q, mode: 'insensitive' } },
                { product: { name: { contains: q.q, mode: 'insensitive' } } },
              ],
            },
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['qtyOnHand', 'qtyReserved', 'avgCost', 'updatedAt'], '-updatedAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.stockBalance.findMany({
          where,
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            variant: {
              select: {
                id: true,
                sku: true,
                name: true,
                product: { select: { id: true, code: true, name: true, unit: { select: { code: true, decimals: true } } } },
              },
            },
          },
          orderBy,
          ...pageArgs(q),
        }),
        tx.stockBalance.count({ where }),
      ]);
      return toPage(
        rows.map((r) => ({
          id: r.id,
          warehouse: r.warehouse,
          variant: { id: r.variant.id, sku: r.variant.sku, name: r.variant.name },
          product: r.variant.product,
          qtyOnHand: fmtQty(r.qtyOnHand),
          qtyReserved: fmtQty(r.qtyReserved),
          qtyAvailable: fmtQty(r.qtyOnHand.minus(r.qtyReserved)),
          avgCost: fmtCost(r.avgCost),
          updatedAt: r.updatedAt,
        })),
        total,
        q,
      );
    });
  }

  async listLedger(ctx: RequestContext, q: ListLedgerDto) {
    const where: Prisma.StockLedgerWhereInput = {
      companyId: ctx.companyId,
      warehouse: warehouseBranchScope(ctx),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.variantId ? { variantId: q.variantId } : {}),
      ...(q.movementType ? { movementType: q.movementType } : {}),
      ...(q.refType ? { refType: q.refType } : {}),
      ...(q.refId ? { refId: q.refId } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['seq', 'createdAt', 'movementType'], '-seq');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.stockLedger.findMany({
          where,
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            location: { select: { id: true, code: true, name: true } },
            variant: { select: { id: true, sku: true, name: true, product: { select: { id: true, code: true, name: true } } } },
          },
          orderBy,
          ...pageArgs(q),
        }),
        tx.stockLedger.count({ where }),
      ]);
      return toPage(
        rows.map((r) => ({
          ...formatLedger(r),
          warehouse: r.warehouse,
          location: r.location,
          variant: { id: r.variant.id, sku: r.variant.sku, name: r.variant.name },
          product: r.variant.product,
        })),
        total,
        q,
      );
    });
  }

  async listReservations(ctx: RequestContext, q: ListReservationsDto) {
    const where: Prisma.StockReservationWhereInput = {
      companyId: ctx.companyId,
      warehouse: warehouseBranchScope(ctx),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.variantId ? { variantId: q.variantId } : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['createdAt', 'status'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.stockReservation.findMany({
          where,
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            variant: { select: { id: true, sku: true, name: true } },
          },
          orderBy,
          ...pageArgs(q),
        }),
        tx.stockReservation.count({ where }),
      ]);
      return toPage(
        rows.map((r) => ({ ...formatReservation(r), warehouse: r.warehouse, variant: r.variant })),
        total,
        q,
      );
    });
  }

  /**
   * Recomputes on-hand balances from the append-only `stock_ledger` and reserved quantities from active
   * `stock_reservations`, comparing against `stock_balances`. Returns `{ ok, checked, drifts }`.
   */
  async reconcile(ctx: RequestContext) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const scopeFilter = { warehouse: warehouseBranchScope(ctx) };
      const [ledgerAgg, resAgg, balances] = await Promise.all([
        tx.stockLedger.groupBy({
          by: ['variantId', 'warehouseId'],
          where: { companyId: ctx.companyId, ...scopeFilter },
          _sum: { qtyChange: true },
        }),
        tx.stockReservation.groupBy({
          by: ['variantId', 'warehouseId'],
          where: { companyId: ctx.companyId, status: 'active', ...scopeFilter },
          _sum: { qtyOpen: true },
        }),
        tx.stockBalance.findMany({
          where: { companyId: ctx.companyId, ...scopeFilter },
          select: { variantId: true, warehouseId: true, qtyOnHand: true, qtyReserved: true },
        }),
      ]);

      return computeReconciliationDrifts(
        ledgerAgg.map((l) => ({
          variantId: l.variantId,
          warehouseId: l.warehouseId,
          sumQtyChange: l._sum.qtyChange ?? ZERO,
        })),
        resAgg.map((r) => ({
          variantId: r.variantId,
          warehouseId: r.warehouseId,
          sumQtyOpen: r._sum.qtyOpen ?? ZERO,
        })),
        balances,
      );
    });
  }
}
