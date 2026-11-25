import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { notFound, versionMismatch } from '../rbac/guards';
import {
  CreateReorderLevelDto,
  ListReorderLevelsDto,
  LowStockReportDto,
  UpdateReorderLevelDto,
  ValuationReportDto,
} from './dto/stock.dto';
import { computeStockValue, D, fmtCost, fmtQty, isLowStock, validateUnitDecimals, ZERO } from './inventory.logic';
import { loadVisibleWarehouse, warehouseBranchScope } from './inventory.shared';

const reorderInclude = {
  warehouse: { select: { id: true, code: true, name: true } },
  variant: {
    select: {
      id: true,
      sku: true,
      name: true,
      product: { select: { id: true, code: true, name: true, unit: { select: { code: true, decimals: true } } } },
    },
  },
} satisfies Prisma.ReorderLevelInclude;

type ReorderRow = Prisma.ReorderLevelGetPayload<{ include: typeof reorderInclude }>;

const reorderView = (r: ReorderRow) => ({
  id: r.id,
  warehouse: r.warehouse,
  variant: { id: r.variant.id, sku: r.variant.sku, name: r.variant.name },
  product: { id: r.variant.product.id, code: r.variant.product.code, name: r.variant.product.name },
  unit: r.variant.product.unit.code,
  reorderLevel: fmtQty(r.reorderLevel),
  reorderQty: fmtQty(r.reorderQty),
  version: r.version,
  createdAt: r.createdAt,
});

@Injectable()
export class InventoryReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ================================================================ Reorder Levels CRUD

  async listReorderLevels(ctx: RequestContext, q: ListReorderLevelsDto) {
    const where: Prisma.ReorderLevelWhereInput = {
      companyId: ctx.companyId,
      warehouse: warehouseBranchScope(ctx),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.variantId ? { variantId: q.variantId } : {}),
      ...(q.q
        ? {
            variant: {
              OR: [
                { sku: { contains: q.q, mode: 'insensitive' } },
                { product: { name: { contains: q.q, mode: 'insensitive' } } },
              ],
            },
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['reorderLevel', 'reorderQty', 'createdAt'], '-createdAt');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.reorderLevel.findMany({ where, include: reorderInclude, orderBy, ...pageArgs(q) }),
        tx.reorderLevel.count({ where }),
      ]);
      return toPage(rows.map(reorderView), total, q);
    });
  }

  async createReorderLevel(ctx: RequestContext, meta: RequestMetadata, dto: CreateReorderLevelDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleWarehouse(tx, ctx, dto.warehouseId);
      const variant = await tx.productVariant.findFirst({
        where: { id: dto.variantId, companyId: ctx.companyId, deletedAt: null, product: { deletedAt: null } },
        include: { product: { include: { unit: { select: { code: true, decimals: true } } } } },
      });
      if (!variant) throw new BusinessRuleException('VARIANT_NOT_FOUND', 'Product variant not found', 422);
      if (!variant.product.isStockTracked) {
        throw new BusinessRuleException('PRODUCT_NOT_STOCK_TRACKED', 'Reorder levels apply only to stock-tracked products', 422);
      }

      const level = D(dto.reorderLevel);
      const qty = D(dto.reorderQty ?? '0');
      if (!validateUnitDecimals(level, variant.product.unit.decimals) || !validateUnitDecimals(qty, variant.product.unit.decimals)) {
        throw new BusinessRuleException(
          'INVALID_QUANTITY_PRECISION',
          `Quantities for "${variant.sku}" allow at most ${variant.product.unit.decimals} decimal place(s)`,
          422,
        );
      }

      const exists = await tx.reorderLevel.findUnique({
        where: { variantId_warehouseId: { variantId: dto.variantId, warehouseId: dto.warehouseId } },
      });
      if (exists) {
        throw new BusinessRuleException('DUPLICATE_REORDER_LEVEL', 'A reorder level is already configured for this variant and warehouse', 409);
      }

      const created = await tx.reorderLevel.create({
        data: {
          companyId: ctx.companyId,
          variantId: dto.variantId,
          warehouseId: dto.warehouseId,
          reorderLevel: level,
          reorderQty: qty,
        },
        include: reorderInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_reorder_level',
          entityType: 'reorder_level',
          entityId: created.id,
          after: { variantId: dto.variantId, warehouseId: dto.warehouseId, reorderLevel: fmtQty(level), reorderQty: fmtQty(qty) },
        }),
      );
      return reorderView(created);
    });
  }

  async updateReorderLevel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateReorderLevelDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.reorderLevel.findFirst({
        where: { id, companyId: ctx.companyId, warehouse: warehouseBranchScope(ctx) },
        include: { variant: { include: { product: { include: { unit: { select: { decimals: true } } } } } } },
      });
      if (!before) throw notFound('Reorder level');

      const dec = before.variant.product.unit.decimals;
      if (dto.reorderLevel !== undefined && !validateUnitDecimals(dto.reorderLevel, dec)) {
        throw new BusinessRuleException('INVALID_QUANTITY_PRECISION', `reorderLevel allows at most ${dec} decimal place(s)`, 422);
      }
      if (dto.reorderQty !== undefined && !validateUnitDecimals(dto.reorderQty, dec)) {
        throw new BusinessRuleException('INVALID_QUANTITY_PRECISION', `reorderQty allows at most ${dec} decimal place(s)`, 422);
      }

      const res = await tx.reorderLevel.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(dto.reorderLevel !== undefined ? { reorderLevel: D(dto.reorderLevel) } : {}),
          ...(dto.reorderQty !== undefined ? { reorderQty: D(dto.reorderQty) } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.reorderLevel.findUniqueOrThrow({ where: { id }, include: reorderInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'update_reorder_level',
          entityType: 'reorder_level',
          entityId: id,
          before: { reorderLevel: fmtQty(before.reorderLevel), reorderQty: fmtQty(before.reorderQty) },
          after: { reorderLevel: fmtQty(after.reorderLevel), reorderQty: fmtQty(after.reorderQty) },
        }),
      );
      return reorderView(after);
    });
  }

  async deleteReorderLevel(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.reorderLevel.findFirst({
        where: { id, companyId: ctx.companyId, warehouse: warehouseBranchScope(ctx) },
      });
      if (!existing) throw notFound('Reorder level');
      await tx.reorderLevel.delete({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'delete_reorder_level',
          entityType: 'reorder_level',
          entityId: id,
          before: { variantId: existing.variantId, warehouseId: existing.warehouseId, reorderLevel: fmtQty(existing.reorderLevel) },
        }),
      );
      return { id };
    });
  }

  // ================================================================ Valuation Report

  /**
   * Weighted-average inventory valuation per variant & warehouse, plus per-warehouse and grand totals.
   * Respects caller branch scope.
   */
  async valuationReport(ctx: RequestContext, q: ValuationReportDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const where: Prisma.StockBalanceWhereInput = {
        companyId: ctx.companyId,
        warehouse: warehouseBranchScope(ctx),
        ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
        ...(q.categoryId ? { variant: { product: { categoryId: q.categoryId } } } : {}),
      };

      const rows = await tx.stockBalance.findMany({
        where,
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          variant: {
            select: {
              id: true,
              sku: true,
              name: true,
              product: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  category: { select: { id: true, code: true, name: true } },
                  unit: { select: { code: true } },
                },
              },
            },
          },
        },
        orderBy: [{ warehouse: { code: 'asc' } }, { variant: { sku: 'asc' } }],
      });

      let grandQty = ZERO;
      let grandValue = ZERO;
      const whTotals = new Map<
        string,
        { warehouse: { id: string; code: string; name: string }; totalQty: Prisma.Decimal; totalValue: Prisma.Decimal; itemCount: number }
      >();

      const items = rows.map((r) => {
        const lineValue = computeStockValue(r.qtyOnHand, r.avgCost);
        grandQty = grandQty.plus(r.qtyOnHand);
        grandValue = grandValue.plus(lineValue);

        const existing = whTotals.get(r.warehouseId);
        if (existing) {
          existing.totalQty = existing.totalQty.plus(r.qtyOnHand);
          existing.totalValue = existing.totalValue.plus(lineValue);
          existing.itemCount += 1;
        } else {
          whTotals.set(r.warehouseId, {
            warehouse: r.warehouse,
            totalQty: r.qtyOnHand,
            totalValue: lineValue,
            itemCount: 1,
          });
        }

        return {
          warehouse: r.warehouse,
          variant: { id: r.variant.id, sku: r.variant.sku, name: r.variant.name },
          product: {
            id: r.variant.product.id,
            code: r.variant.product.code,
            name: r.variant.product.name,
            category: r.variant.product.category,
            unit: r.variant.product.unit.code,
          },
          qtyOnHand: fmtQty(r.qtyOnHand),
          qtyReserved: fmtQty(r.qtyReserved),
          qtyAvailable: fmtQty(r.qtyOnHand.minus(r.qtyReserved)),
          avgCost: fmtCost(r.avgCost),
          totalValue: fmtCost(lineValue),
        };
      });

      return {
        asOf: new Date().toISOString(),
        totalQty: fmtQty(grandQty),
        totalValue: fmtCost(grandValue),
        byWarehouse: [...whTotals.values()].map((w) => ({
          warehouse: w.warehouse,
          itemCount: w.itemCount,
          totalQty: fmtQty(w.totalQty),
          totalValue: fmtCost(w.totalValue),
        })),
        items,
      };
    });
  }

  // ================================================================ Low-Stock Alerts Report

  async lowStockReport(ctx: RequestContext, q: LowStockReportDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const levels = await tx.reorderLevel.findMany({
        where: {
          companyId: ctx.companyId,
          warehouse: warehouseBranchScope(ctx),
          ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
          variant: { deletedAt: null, isActive: true, product: { deletedAt: null, isActive: true } },
        },
        include: reorderInclude,
        orderBy: [{ warehouse: { code: 'asc' } }, { variant: { sku: 'asc' } }],
      });

      if (levels.length === 0) return toPage([], 0, q);

      const balances = await tx.stockBalance.findMany({
        where: {
          companyId: ctx.companyId,
          variantId: { in: levels.map((l) => l.variantId) },
          warehouseId: { in: levels.map((l) => l.warehouseId) },
        },
      });
      const balMap = new Map(balances.map((b) => [`${b.variantId}::${b.warehouseId}`, b]));

      const alerts = levels
        .map((l) => {
          const b = balMap.get(`${l.variantId}::${l.warehouseId}`);
          const qtyOnHand = b?.qtyOnHand ?? ZERO;
          const qtyReserved = b?.qtyReserved ?? ZERO;
          return { level: l, qtyOnHand, qtyReserved };
        })
        .filter((x) => isLowStock(x.qtyOnHand, x.level.reorderLevel))
        .map((x) => ({
          reorderLevelId: x.level.id,
          warehouse: x.level.warehouse,
          variant: { id: x.level.variant.id, sku: x.level.variant.sku, name: x.level.variant.name },
          product: { id: x.level.variant.product.id, code: x.level.variant.product.code, name: x.level.variant.product.name },
          unit: x.level.variant.product.unit.code,
          qtyOnHand: fmtQty(x.qtyOnHand),
          qtyReserved: fmtQty(x.qtyReserved),
          qtyAvailable: fmtQty(x.qtyOnHand.minus(x.qtyReserved)),
          reorderLevel: fmtQty(x.level.reorderLevel),
          reorderQty: fmtQty(x.level.reorderQty),
          deficit: fmtQty(Prisma.Decimal.max(ZERO, x.level.reorderLevel.minus(x.qtyOnHand))),
        }));

      const { skip, take } = pageArgs(q);
      return toPage(alerts.slice(skip, skip + take), alerts.length, q);
    });
  }
}
