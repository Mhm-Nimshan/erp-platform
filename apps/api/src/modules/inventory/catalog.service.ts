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
  CreateBarcodeDto,
  CreateCategoryDto,
  CreateProductDto,
  CreateUnitConversionDto,
  CreateUnitDto,
  CreateVariantDto,
  ListCategoriesDto,
  ListProductsDto,
  ListUnitsDto,
  UpdateCategoryDto,
  UpdateProductDto,
  UpdateUnitDto,
  UpdateVariantDto,
} from './dto/catalog.dto';
import { D, fmtCost, hasCategoryCycle } from './inventory.logic';
import { Tx } from './inventory.shared';

export interface CategoryTreeNode {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
  version: number;
  children: CategoryTreeNode[];
}

const catView = (c: {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
  version: number;
  createdAt: Date;
}) => ({
  id: c.id,
  code: c.code,
  name: c.name,
  parentId: c.parentId,
  isActive: c.isActive,
  version: c.version,
  createdAt: c.createdAt,
});

const unitView = (u: {
  id: string;
  code: string;
  name: string;
  decimals: number;
  isActive: boolean;
  version: number;
  createdAt: Date;
}) => ({
  id: u.id,
  code: u.code,
  name: u.name,
  decimals: u.decimals,
  isActive: u.isActive,
  version: u.version,
  createdAt: u.createdAt,
});

const productInclude = {
  category: { select: { id: true, code: true, name: true } },
  unit: { select: { id: true, code: true, name: true, decimals: true } },
  variants: {
    where: { deletedAt: null },
    orderBy: [{ isDefault: 'desc' as const }, { sku: 'asc' as const }],
    include: { barcodes: { orderBy: [{ isPrimary: 'desc' as const }, { code: 'asc' as const }] } },
  },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

function variantView(
  v: {
    id: string;
    productId: string;
    sku: string;
    name: string;
    attributes: Prisma.JsonValue;
    isDefault: boolean;
    costPrice: Prisma.Decimal | null;
    sellingPrice: Prisma.Decimal | null;
    isActive: boolean;
    version: number;
    createdAt: Date;
    barcodes?: { id: string; code: string; isPrimary: boolean }[];
  },
  productPrices?: { costPrice: Prisma.Decimal; sellingPrice: Prisma.Decimal },
) {
  return {
    id: v.id,
    productId: v.productId,
    sku: v.sku,
    name: v.name,
    attributes: v.attributes,
    isDefault: v.isDefault,
    costPrice: v.costPrice ? fmtCost(v.costPrice) : null,
    sellingPrice: v.sellingPrice ? fmtCost(v.sellingPrice) : null,
    ...(productPrices
      ? {
          effectiveCostPrice: fmtCost(v.costPrice ?? productPrices.costPrice),
          effectiveSellingPrice: fmtCost(v.sellingPrice ?? productPrices.sellingPrice),
        }
      : {}),
    isActive: v.isActive,
    version: v.version,
    createdAt: v.createdAt,
    ...(v.barcodes ? { barcodes: v.barcodes.map((b) => ({ id: b.id, code: b.code, isPrimary: b.isPrimary })) } : {}),
  };
}

function productView(p: ProductRow) {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    description: p.description,
    category: p.category,
    unit: p.unit,
    productType: p.productType,
    isStockTracked: p.isStockTracked,
    costPrice: fmtCost(p.costPrice),
    sellingPrice: fmtCost(p.sellingPrice),
    isActive: p.isActive,
    version: p.version,
    createdAt: p.createdAt,
    variants: p.variants.map((v) => variantView(v, { costPrice: p.costPrice, sellingPrice: p.sellingPrice })),
  };
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ================================================================ Categories

  async listCategories(ctx: RequestContext, q: ListCategoriesDto) {
    const where: Prisma.ProductCategoryWhereInput = {
      companyId: ctx.companyId,
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.parentId ? { parentId: q.parentId } : {}),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q } },
              { name: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'name');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.productCategory.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.productCategory.count({ where }),
      ]);
      return toPage(rows.map(catView), total, q);
    });
  }

  async categoryTree(ctx: RequestContext, includeInactive = false): Promise<CategoryTreeNode[]> {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.productCategory.findMany({
        where: { companyId: ctx.companyId, ...(includeInactive ? {} : { isActive: true }) },
        orderBy: [{ name: 'asc' }, { code: 'asc' }],
      }),
    );
    const byId = new Map<string, CategoryTreeNode>();
    for (const r of rows) {
      byId.set(r.id, {
        id: r.id,
        code: r.code,
        name: r.name,
        parentId: r.parentId,
        isActive: r.isActive,
        version: r.version,
        children: [],
      });
    }
    const roots: CategoryTreeNode[] = [];
    for (const node of byId.values()) {
      const parent = node.parentId ? byId.get(node.parentId) : undefined;
      if (parent) parent.children.push(node);
      else roots.push(node);
    }
    return roots;
  }

  async getCategory(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const row = await tx.productCategory.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!row) throw notFound('Category');
      return catView(row);
    });
  }

  async createCategory(ctx: RequestContext, meta: RequestMetadata, dto: CreateCategoryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      if (await tx.productCategory.findFirst({ where: { companyId: ctx.companyId, code } })) {
        throw new BusinessRuleException('DUPLICATE_CODE', `Category code "${code}" already exists`, 409);
      }
      if (dto.parentId) {
        const parent = await tx.productCategory.findFirst({
          where: { id: dto.parentId, companyId: ctx.companyId, isActive: true },
          select: { id: true },
        });
        if (!parent) throw new BusinessRuleException('CATEGORY_NOT_FOUND', 'Parent category not found or inactive', 422);
      }
      const created = await tx.productCategory.create({
        data: { companyId: ctx.companyId, code, name: dto.name.trim(), parentId: dto.parentId ?? null },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_category',
          entityType: 'product_category',
          entityId: created.id,
          after: catView(created),
        }),
      );
      return catView(created);
    });
  }

  async updateCategory(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateCategoryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.productCategory.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Category');

      if (dto.parentId !== undefined && dto.parentId !== null) {
        const parent = await tx.productCategory.findFirst({
          where: { id: dto.parentId, companyId: ctx.companyId },
          select: { id: true },
        });
        if (!parent) throw new BusinessRuleException('CATEGORY_NOT_FOUND', 'Parent category not found', 422);

        const all = await tx.productCategory.findMany({
          where: { companyId: ctx.companyId },
          select: { id: true, parentId: true },
        });
        const parentMap = new Map(all.map((c) => [c.id, c.parentId]));
        if (hasCategoryCycle(id, dto.parentId, parentMap)) {
          throw new BusinessRuleException('CATEGORY_CYCLE', 'Category cannot be its own ancestor or descendant', 422);
        }
      }

      let nextCode: string | undefined;
      if (dto.code !== undefined) {
        nextCode = dto.code.trim().toUpperCase();
        if (nextCode !== before.code) {
          const dup = await tx.productCategory.findFirst({
            where: { companyId: ctx.companyId, code: nextCode, id: { not: id } },
            select: { id: true },
          });
          if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `Category code "${nextCode}" already exists`, 409);
        }
      }

      const res = await tx.productCategory.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(nextCode !== undefined ? { code: nextCode } : {}),
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.productCategory.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'update_category',
          entityType: 'product_category',
          entityId: id,
          before: catView(before),
          after: catView(after),
        }),
      );
      return catView(after);
    });
  }

  async deleteCategory(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.productCategory.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Category');

      const [productCount, childCount] = await Promise.all([
        tx.product.count({ where: { companyId: ctx.companyId, categoryId: id, deletedAt: null } }),
        tx.productCategory.count({ where: { companyId: ctx.companyId, parentId: id } }),
      ]);
      if (productCount > 0) {
        throw new BusinessRuleException(
          'CATEGORY_IN_USE',
          `Cannot delete category "${before.name}" because it is assigned to ${productCount} product(s)`,
          409,
        );
      }
      if (childCount > 0) {
        throw new BusinessRuleException(
          'CATEGORY_HAS_CHILDREN',
          `Cannot delete category "${before.name}" because it has ${childCount} child categor${childCount === 1 ? 'y' : 'ies'}`,
          409,
        );
      }

      // Clear categoryId on any soft-deleted products before hard-deleting the category
      await tx.product.updateMany({
        where: { companyId: ctx.companyId, categoryId: id, deletedAt: { not: null } },
        data: { categoryId: null },
      });
      await tx.productCategory.delete({ where: { id } });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'delete_category',
          entityType: 'product_category',
          entityId: id,
          before: catView(before),
        }),
      );
      return { id, deleted: true };
    });
  }

  // ================================================================ Units & Conversions

  async listUnits(ctx: RequestContext, q: ListUnitsDto) {
    const where: Prisma.UnitWhereInput = {
      companyId: ctx.companyId,
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q } },
              { name: { contains: q.q } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'code');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.unit.findMany({ where, orderBy, ...pageArgs(q) }),
        tx.unit.count({ where }),
      ]);
      return toPage(rows.map(unitView), total, q);
    });
  }

  async createUnit(ctx: RequestContext, meta: RequestMetadata, dto: CreateUnitDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      if (await tx.unit.findFirst({ where: { companyId: ctx.companyId, code } })) {
        throw new BusinessRuleException('DUPLICATE_CODE', `Unit code "${code}" already exists`, 409);
      }
      const created = await tx.unit.create({
        data: { companyId: ctx.companyId, code, name: dto.name.trim(), decimals: dto.decimals ?? 0 },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_unit',
          entityType: 'unit',
          entityId: created.id,
          after: unitView(created),
        }),
      );
      return unitView(created);
    });
  }

  async updateUnit(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateUnitDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.unit.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Unit');

      let nextCode: string | undefined;
      if (dto.code !== undefined) {
        nextCode = dto.code.trim().toUpperCase();
        if (nextCode !== before.code) {
          const dup = await tx.unit.findFirst({
            where: { companyId: ctx.companyId, code: nextCode, id: { not: id } },
            select: { id: true },
          });
          if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `Unit code "${nextCode}" already exists`, 409);
        }
      }

      const res = await tx.unit.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: {
          ...(nextCode !== undefined ? { code: nextCode } : {}),
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.decimals !== undefined ? { decimals: dto.decimals } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();
      const after = await tx.unit.findUniqueOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'update_unit',
          entityType: 'unit',
          entityId: id,
          before: unitView(before),
          after: unitView(after),
        }),
      );
      return unitView(after);
    });
  }

  async deleteUnit(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.unit.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!before) throw notFound('Unit');

      const [productCount, convCount] = await Promise.all([
        tx.product.count({ where: { companyId: ctx.companyId, unitId: id } }),
        tx.unitConversion.count({
          where: { companyId: ctx.companyId, OR: [{ fromUnitId: id }, { toUnitId: id }] },
        }),
      ]);
      if (productCount > 0) {
        throw new BusinessRuleException(
          'UNIT_IN_USE',
          `Cannot delete unit "${before.code}" because it is used by ${productCount} product(s)`,
          409,
        );
      }
      if (convCount > 0) {
        throw new BusinessRuleException(
          'UNIT_HAS_CONVERSIONS',
          `Cannot delete unit "${before.code}" because it is used in ${convCount} unit conversion(s)`,
          409,
        );
      }

      await tx.unit.delete({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'delete_unit',
          entityType: 'unit',
          entityId: id,
          before: unitView(before),
        }),
      );
      return { id, deleted: true };
    });
  }

  async listUnitConversions(ctx: RequestContext) {
    const rows = await this.prisma.withTenant(toTenant(ctx), (tx) =>
      tx.unitConversion.findMany({
        where: { companyId: ctx.companyId },
        include: {
          fromUnit: { select: { id: true, code: true, name: true } },
          toUnit: { select: { id: true, code: true, name: true } },
        },
        orderBy: [{ createdAt: 'asc' }],
      }),
    );
    return rows.map((r) => ({
      id: r.id,
      fromUnit: r.fromUnit,
      toUnit: r.toUnit,
      factor: r.factor.toFixed(6),
      createdAt: r.createdAt,
    }));
  }

  async createUnitConversion(ctx: RequestContext, meta: RequestMetadata, dto: CreateUnitConversionDto) {
    if (dto.fromUnitId === dto.toUnitId) {
      throw new BusinessRuleException('SAME_UNIT', 'Cannot define a conversion between the same unit', 422);
    }
    const factor = D(dto.factor);
    if (factor.lte(0)) {
      throw new BusinessRuleException('INVALID_FACTOR', 'Conversion factor must be positive', 422);
    }
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [fromUnit, toUnit] = await Promise.all([
        tx.unit.findFirst({ where: { id: dto.fromUnitId, companyId: ctx.companyId }, select: { id: true, code: true, name: true } }),
        tx.unit.findFirst({ where: { id: dto.toUnitId, companyId: ctx.companyId }, select: { id: true, code: true, name: true } }),
      ]);
      if (!fromUnit || !toUnit) throw new BusinessRuleException('UNIT_NOT_FOUND', 'One or both units were not found', 422);
      const exists = await tx.unitConversion.findFirst({
        where: { companyId: ctx.companyId, fromUnitId: dto.fromUnitId, toUnitId: dto.toUnitId },
      });
      if (exists) throw new BusinessRuleException('DUPLICATE_CONVERSION', 'Conversion between these units already exists', 409);

      const created = await tx.unitConversion.create({
        data: { companyId: ctx.companyId, fromUnitId: dto.fromUnitId, toUnitId: dto.toUnitId, factor },
      });
      const out = { id: created.id, fromUnit, toUnit, factor: created.factor.toFixed(6), createdAt: created.createdAt };
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_unit_conversion',
          entityType: 'unit_conversion',
          entityId: created.id,
          after: { fromUnitId: dto.fromUnitId, toUnitId: dto.toUnitId, factor: created.factor.toFixed(6) },
        }),
      );
      return out;
    });
  }

  async deleteUnitConversion(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.unitConversion.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Unit conversion');
      await tx.unitConversion.delete({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'delete_unit_conversion',
          entityType: 'unit_conversion',
          entityId: id,
          before: { fromUnitId: existing.fromUnitId, toUnitId: existing.toUnitId, factor: existing.factor.toFixed(6) },
        }),
      );
      return { id };
    });
  }

  /** Exported helper for other modules (Procurement/Sales): returns multiplier converting fromUnit -> toUnit. */
  async getConversionFactor(tx: Tx, companyId: string, fromUnitId: string, toUnitId: string): Promise<Prisma.Decimal | null> {
    if (fromUnitId === toUnitId) return D(1);
    const direct = await tx.unitConversion.findFirst({
      where: { companyId, fromUnitId, toUnitId },
      select: { factor: true },
    });
    if (direct) return direct.factor;
    const inverse = await tx.unitConversion.findFirst({
      where: { companyId, fromUnitId: toUnitId, toUnitId: fromUnitId },
      select: { factor: true },
    });
    if (inverse) return D(1).div(inverse.factor).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
    return null;
  }

  // ================================================================ Products

  async listProducts(ctx: RequestContext, q: ListProductsDto) {
    const where: Prisma.ProductWhereInput = {
      companyId: ctx.companyId,
      deletedAt: null,
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.productType ? { productType: q.productType } : {}),
      ...(q.stockTrackedOnly ? { isStockTracked: true } : {}),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q } },
              { name: { contains: q.q } },
              { variants: { some: { deletedAt: null, sku: { contains: q.q } } } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt', 'sellingPrice'], 'name');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.product.findMany({ where, include: productInclude, orderBy, ...pageArgs(q) }),
        tx.product.count({ where }),
      ]);
      return toPage(rows.map(productView), total, q);
    });
  }

  async getProduct(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const p = await tx.product.findFirst({ where: { id, companyId: ctx.companyId, deletedAt: null }, include: productInclude });
      if (!p) throw notFound('Product');
      return productView(p);
    });
  }

  async createProduct(ctx: RequestContext, meta: RequestMetadata, dto: CreateProductDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      const defaultSku = (dto.defaultSku ?? code).trim().toUpperCase();
      const barcodeCode = dto.barcode?.trim();

      if (await tx.product.findFirst({ where: { companyId: ctx.companyId, code, deletedAt: null }, select: { id: true } })) {
        throw new BusinessRuleException('DUPLICATE_CODE', `Product code "${code}" already exists`, 409);
      }
      if (await tx.productVariant.findFirst({ where: { companyId: ctx.companyId, sku: defaultSku, deletedAt: null }, select: { id: true } })) {
        throw new BusinessRuleException('DUPLICATE_SKU', `Variant SKU "${defaultSku}" already exists`, 409);
      }
      if (barcodeCode) {
        if (await tx.barcode.findFirst({ where: { companyId: ctx.companyId, code: barcodeCode }, select: { id: true } })) {
          throw new BusinessRuleException('DUPLICATE_BARCODE', `Barcode "${barcodeCode}" is already assigned`, 409);
        }
      }

      const unit = await tx.unit.findFirst({ where: { id: dto.unitId, companyId: ctx.companyId, isActive: true }, select: { id: true } });
      if (!unit) throw new BusinessRuleException('UNIT_NOT_FOUND', 'Unit not found or inactive', 422);

      if (dto.categoryId) {
        const cat = await tx.productCategory.findFirst({
          where: { id: dto.categoryId, companyId: ctx.companyId, isActive: true },
          select: { id: true },
        });
        if (!cat) throw new BusinessRuleException('CATEGORY_NOT_FOUND', 'Category not found or inactive', 422);
      }

      const created = await tx.product.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          categoryId: dto.categoryId ?? null,
          unitId: dto.unitId,
          productType: dto.productType ?? 'finished_good',
          isStockTracked: dto.isStockTracked ?? true,
          costPrice: D(dto.costPrice ?? '0'),
          sellingPrice: D(dto.sellingPrice ?? '0'),
          createdBy: ctx.userId,
        },
      });

      const defaultVariant = await tx.productVariant.create({
        data: {
          companyId: ctx.companyId,
          productId: created.id,
          sku: defaultSku,
          name: created.name,
          isDefault: true,
        },
      });

      if (barcodeCode) {
        await tx.barcode.create({
          data: { companyId: ctx.companyId, variantId: defaultVariant.id, code: barcodeCode, isPrimary: true },
        });
      }

      const full = await tx.product.findUniqueOrThrow({ where: { id: created.id }, include: productInclude });
      const view = productView(full);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_product',
          entityType: 'product',
          entityId: created.id,
          after: { code: view.code, name: view.name, productType: view.productType, isStockTracked: view.isStockTracked, defaultSku },
        }),
      );
      return view;
    });
  }

  async updateProduct(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateProductDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.product.findFirst({
        where: { id, companyId: ctx.companyId, deletedAt: null },
        include: {
          variants: {
            where: { deletedAt: null },
            orderBy: [{ isDefault: 'desc' }, { sku: 'asc' }],
            include: { barcodes: { orderBy: [{ isPrimary: 'desc' }, { code: 'asc' }] } },
          },
        },
      });
      if (!before) throw notFound('Product');

      const variantIds = before.variants.map((v) => v.id);

      let nextCode: string | undefined;
      if (dto.code !== undefined) {
        nextCode = dto.code.trim().toUpperCase();
        if (!nextCode) {
          throw new BusinessRuleException('INVALID_CODE', 'Product code cannot be empty', 422);
        }
        if (nextCode !== before.code) {
          const dup = await tx.product.findFirst({
            where: { companyId: ctx.companyId, code: nextCode, deletedAt: null, id: { not: id } },
            select: { id: true },
          });
          if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `Product code "${nextCode}" already exists`, 409);
        }
      }

      if (dto.unitId !== undefined && dto.unitId !== before.unitId) {
        const unit = await tx.unit.findFirst({
          where: { id: dto.unitId, companyId: ctx.companyId, isActive: true },
          select: { id: true },
        });
        if (!unit) throw new BusinessRuleException('UNIT_NOT_FOUND', 'Unit not found or inactive', 422);
      }

      if (dto.isStockTracked === false && before.isStockTracked && variantIds.length > 0) {
        const nonZero = await tx.stockBalance.findFirst({
          where: {
            companyId: ctx.companyId,
            variantId: { in: variantIds },
            OR: [{ qtyOnHand: { not: 0 } }, { qtyReserved: { not: 0 } }],
          },
          select: { id: true },
        });
        if (nonZero) {
          throw new BusinessRuleException(
            'PRODUCT_HAS_STOCK',
            'Cannot disable stock tracking while any variant has stock on hand or reservations',
            409,
          );
        }
        const [openTransfers, openAdjustments] = await Promise.all([
          tx.stockTransferLine.count({
            where: { variantId: { in: variantIds }, transfer: { status: { in: ['draft', 'in_transit'] } } },
          }),
          tx.stockAdjustmentLine.count({
            where: { variantId: { in: variantIds }, adjustment: { status: { in: ['draft', 'pending_approval'] } } },
          }),
        ]);
        if (openTransfers > 0 || openAdjustments > 0) {
          throw new BusinessRuleException(
            'PRODUCT_IN_USE',
            'Cannot disable stock tracking while product is referenced by open transfers or adjustments',
            409,
          );
        }
      }

      if (dto.productType !== undefined && dto.productType !== before.productType) {
        if (variantIds.length > 0) {
          if (dto.productType !== 'raw_material') {
            const usedAsComponent = await tx.bomLine.count({
              where: { companyId: ctx.companyId, componentVariantId: { in: variantIds } },
            });
            if (usedAsComponent > 0) {
              throw new BusinessRuleException(
                'PRODUCT_TYPE_IN_USE',
                'Cannot change product type from raw material while it is used as a component in a Bill of Materials',
                409,
              );
            }
          }
          if (dto.productType !== 'finished_good') {
            const usedAsFinished = await tx.billOfMaterial.count({
              where: { companyId: ctx.companyId, finishedVariantId: { in: variantIds } },
            });
            if (usedAsFinished > 0) {
              throw new BusinessRuleException(
                'PRODUCT_TYPE_IN_USE',
                'Cannot change product type from finished product while it has a Bill of Materials',
                409,
              );
            }
          }
        }
      }

      if (dto.categoryId !== undefined && dto.categoryId !== null && dto.categoryId !== before.categoryId) {
        const cat = await tx.productCategory.findFirst({
          where: { id: dto.categoryId, companyId: ctx.companyId, isActive: true },
          select: { id: true },
        });
        if (!cat) throw new BusinessRuleException('CATEGORY_NOT_FOUND', 'Category not found or inactive', 422);
      }

      const nextName = dto.name !== undefined ? dto.name.trim() : undefined;
      const res = await tx.product.updateMany({
        where: { id, companyId: ctx.companyId, deletedAt: null, version: dto.version },
        data: {
          ...(nextCode !== undefined ? { code: nextCode } : {}),
          ...(nextName !== undefined ? { name: nextName } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(dto.unitId !== undefined ? { unitId: dto.unitId } : {}),
          ...(dto.productType !== undefined ? { productType: dto.productType } : {}),
          ...(dto.isStockTracked !== undefined ? { isStockTracked: dto.isStockTracked } : {}),
          ...(dto.costPrice !== undefined ? { costPrice: D(dto.costPrice) } : {}),
          ...(dto.sellingPrice !== undefined ? { sellingPrice: D(dto.sellingPrice) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const defaultVariant = before.variants.find((v) => v.isDefault) ?? before.variants[0];
      if (defaultVariant) {
        const variantUpdates: Prisma.ProductVariantUpdateInput = {};
        if (nextCode !== undefined && nextCode !== before.code && defaultVariant.sku === before.code) {
          const dupSku = await tx.productVariant.findFirst({
            where: { companyId: ctx.companyId, sku: nextCode, deletedAt: null, id: { not: defaultVariant.id } },
            select: { id: true },
          });
          if (!dupSku) {
            variantUpdates.sku = nextCode;
          }
        }
        if (nextName !== undefined && nextName !== before.name && defaultVariant.name === before.name) {
          variantUpdates.name = nextName;
        }
        if (Object.keys(variantUpdates).length > 0) {
          await tx.productVariant.update({
            where: { id: defaultVariant.id },
            data: { ...variantUpdates, version: { increment: 1 } },
          });
        }

        if (dto.barcode !== undefined) {
          const nextBarcode = dto.barcode?.trim() || null;
          const primaryBarcode = defaultVariant.barcodes.find((b) => b.isPrimary) ?? defaultVariant.barcodes[0] ?? null;

          if (nextBarcode === null) {
            if (primaryBarcode) {
              await tx.barcode.delete({ where: { id: primaryBarcode.id } });
            }
          } else if (!primaryBarcode || primaryBarcode.code !== nextBarcode) {
            const existingSameVariant = defaultVariant.barcodes.find((b) => b.code === nextBarcode);
            if (existingSameVariant) {
              await tx.barcode.updateMany({
                where: { variantId: defaultVariant.id, isPrimary: true },
                data: { isPrimary: false },
              });
              await tx.barcode.update({
                where: { id: existingSameVariant.id },
                data: { isPrimary: true },
              });
            } else {
              const dupBarcode = await tx.barcode.findFirst({
                where: { companyId: ctx.companyId, code: nextBarcode },
                select: { id: true },
              });
              if (dupBarcode) {
                throw new BusinessRuleException('DUPLICATE_BARCODE', `Barcode "${nextBarcode}" is already assigned`, 409);
              }
              if (primaryBarcode) {
                await tx.barcode.update({
                  where: { id: primaryBarcode.id },
                  data: { code: nextBarcode, isPrimary: true },
                });
              } else {
                await tx.barcode.create({
                  data: { companyId: ctx.companyId, variantId: defaultVariant.id, code: nextBarcode, isPrimary: true },
                });
              }
            }
          }
        }
      }

      const full = await tx.product.findUniqueOrThrow({ where: { id }, include: productInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'update_product',
          entityType: 'product',
          entityId: id,
          before: {
            code: before.code,
            name: before.name,
            categoryId: before.categoryId,
            unitId: before.unitId,
            productType: before.productType,
            isStockTracked: before.isStockTracked,
            costPrice: fmtCost(before.costPrice),
            sellingPrice: fmtCost(before.sellingPrice),
            isActive: before.isActive,
          },
          after: {
            code: full.code,
            name: full.name,
            categoryId: full.categoryId,
            unitId: full.unitId,
            productType: full.productType,
            isStockTracked: full.isStockTracked,
            costPrice: fmtCost(full.costPrice),
            sellingPrice: fmtCost(full.sellingPrice),
            isActive: full.isActive,
          },
        }),
      );
      return productView(full);
    });
  }

  async deleteProduct(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const product = await tx.product.findFirst({
        where: { id, companyId: ctx.companyId, deletedAt: null },
        include: { variants: { where: { deletedAt: null }, select: { id: true } } },
      });
      if (!product) throw notFound('Product');

      const variantIds = product.variants.map((v) => v.id);
      if (variantIds.length > 0) {
        const nonZero = await tx.stockBalance.findFirst({
          where: {
            companyId: ctx.companyId,
            variantId: { in: variantIds },
            OR: [{ qtyOnHand: { not: 0 } }, { qtyReserved: { not: 0 } }],
          },
          select: { id: true },
        });
        if (nonZero) {
          throw new BusinessRuleException('PRODUCT_HAS_STOCK', 'Cannot delete a product while any variant has stock or reservations', 409);
        }
        const [openTransfers, openAdjustments] = await Promise.all([
          tx.stockTransferLine.count({
            where: { variantId: { in: variantIds }, transfer: { status: { in: ['draft', 'in_transit'] } } },
          }),
          tx.stockAdjustmentLine.count({
            where: { variantId: { in: variantIds }, adjustment: { status: { in: ['draft', 'pending_approval'] } } },
          }),
        ]);
        if (openTransfers > 0 || openAdjustments > 0) {
          throw new BusinessRuleException('PRODUCT_IN_USE', 'Cannot delete a product referenced by open transfers or adjustments', 409);
        }
      }

      const now = new Date();
      await tx.productVariant.updateMany({
        where: { productId: id, companyId: ctx.companyId, deletedAt: null },
        data: { deletedAt: now, isActive: false, version: { increment: 1 } },
      });
      await tx.product.update({
        where: { id },
        data: { deletedAt: now, isActive: false, version: { increment: 1 } },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'delete_product',
          entityType: 'product',
          entityId: id,
          before: { code: product.code, name: product.name },
          after: { deletedAt: now.toISOString() },
        }),
      );
      return { id, deletedAt: now };
    });
  }

  // ================================================================ Variants

  async getVariant(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const v = await tx.productVariant.findFirst({
        where: { id, companyId: ctx.companyId, deletedAt: null, product: { deletedAt: null } },
        include: {
          barcodes: { orderBy: [{ isPrimary: 'desc' }, { code: 'asc' }] },
          product: { include: { unit: { select: { id: true, code: true, name: true, decimals: true } } } },
        },
      });
      if (!v) throw notFound('Product variant');
      return {
        ...variantView(v, { costPrice: v.product.costPrice, sellingPrice: v.product.sellingPrice }),
        product: {
          id: v.product.id,
          code: v.product.code,
          name: v.product.name,
          isStockTracked: v.product.isStockTracked,
          unit: v.product.unit,
        },
      };
    });
  }

  async createVariant(ctx: RequestContext, meta: RequestMetadata, productId: string, dto: CreateVariantDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const product = await tx.product.findFirst({ where: { id: productId, companyId: ctx.companyId, deletedAt: null } });
      if (!product) throw notFound('Product');

      const sku = dto.sku.trim().toUpperCase();
      if (await tx.productVariant.findFirst({ where: { companyId: ctx.companyId, sku, deletedAt: null }, select: { id: true } })) {
        throw new BusinessRuleException('DUPLICATE_SKU', `Variant SKU "${sku}" already exists`, 409);
      }

      const barcodeCode = dto.barcode?.trim();
      if (barcodeCode) {
        if (await tx.barcode.findFirst({ where: { companyId: ctx.companyId, code: barcodeCode }, select: { id: true } })) {
          throw new BusinessRuleException('DUPLICATE_BARCODE', `Barcode "${barcodeCode}" is already assigned`, 409);
        }
      }

      const created = await tx.productVariant.create({
        data: {
          companyId: ctx.companyId,
          productId,
          sku,
          name: dto.name.trim(),
          attributes: (dto.attributes ?? {}) as Prisma.InputJsonValue,
          isDefault: false,
          costPrice: dto.costPrice !== undefined ? D(dto.costPrice) : null,
          sellingPrice: dto.sellingPrice !== undefined ? D(dto.sellingPrice) : null,
        },
      });

      if (barcodeCode) {
        await tx.barcode.create({
          data: { companyId: ctx.companyId, variantId: created.id, code: barcodeCode, isPrimary: true },
        });
      }

      const full = await tx.productVariant.findUniqueOrThrow({
        where: { id: created.id },
        include: { barcodes: { orderBy: [{ isPrimary: 'desc' }, { code: 'asc' }] } },
      });
      const view = variantView(full, { costPrice: product.costPrice, sellingPrice: product.sellingPrice });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'create_variant',
          entityType: 'product_variant',
          entityId: created.id,
          after: { productId, sku, name: created.name },
        }),
      );
      return view;
    });
  }

  async updateVariant(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateVariantDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.productVariant.findFirst({
        where: { id, companyId: ctx.companyId, deletedAt: null },
        include: { product: { select: { costPrice: true, sellingPrice: true } } },
      });
      if (!before) throw notFound('Product variant');

      const res = await tx.productVariant.updateMany({
        where: { id, companyId: ctx.companyId, deletedAt: null, version: dto.version },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.attributes !== undefined ? { attributes: dto.attributes as Prisma.InputJsonValue } : {}),
          ...(dto.costPrice !== undefined ? { costPrice: dto.costPrice === null ? null : D(dto.costPrice) } : {}),
          ...(dto.sellingPrice !== undefined ? { sellingPrice: dto.sellingPrice === null ? null : D(dto.sellingPrice) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.productVariant.findUniqueOrThrow({
        where: { id },
        include: { barcodes: { orderBy: [{ isPrimary: 'desc' }, { code: 'asc' }] } },
      });
      const view = variantView(after, before.product);
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'update_variant',
          entityType: 'product_variant',
          entityId: id,
          before: { name: before.name, isActive: before.isActive },
          after: { name: after.name, isActive: after.isActive },
        }),
      );
      return view;
    });
  }

  async deleteVariant(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const variant = await tx.productVariant.findFirst({ where: { id, companyId: ctx.companyId, deletedAt: null } });
      if (!variant) throw notFound('Product variant');
      if (variant.isDefault) {
        throw new BusinessRuleException('CANNOT_DELETE_DEFAULT_VARIANT', 'Cannot delete the default variant; delete the product instead', 422);
      }

      const nonZero = await tx.stockBalance.findFirst({
        where: { companyId: ctx.companyId, variantId: id, OR: [{ qtyOnHand: { not: 0 } }, { qtyReserved: { not: 0 } }] },
        select: { id: true },
      });
      if (nonZero) {
        throw new BusinessRuleException('VARIANT_HAS_STOCK', 'Cannot delete a variant with non-zero stock or reservations', 409);
      }
      const [openTransfers, openAdjustments] = await Promise.all([
        tx.stockTransferLine.count({ where: { variantId: id, transfer: { status: { in: ['draft', 'in_transit'] } } } }),
        tx.stockAdjustmentLine.count({ where: { variantId: id, adjustment: { status: { in: ['draft', 'pending_approval'] } } } }),
      ]);
      if (openTransfers > 0 || openAdjustments > 0) {
        throw new BusinessRuleException('VARIANT_IN_USE', 'Cannot delete a variant referenced by open transfers or adjustments', 409);
      }

      const now = new Date();
      await tx.productVariant.update({
        where: { id },
        data: { deletedAt: now, isActive: false, version: { increment: 1 } },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'delete_variant',
          entityType: 'product_variant',
          entityId: id,
          before: { sku: variant.sku, name: variant.name },
          after: { deletedAt: now.toISOString() },
        }),
      );
      return { id, deletedAt: now };
    });
  }

  // ================================================================ Barcodes

  async addBarcode(ctx: RequestContext, meta: RequestMetadata, variantId: string, dto: CreateBarcodeDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const variant = await tx.productVariant.findFirst({
        where: { id: variantId, companyId: ctx.companyId, deletedAt: null, product: { deletedAt: null } },
        select: { id: true },
      });
      if (!variant) throw notFound('Product variant');

      const code = dto.code.trim();
      if (await tx.barcode.findFirst({ where: { companyId: ctx.companyId, code }, select: { id: true } })) {
        throw new BusinessRuleException('DUPLICATE_BARCODE', `Barcode "${code}" is already assigned`, 409);
      }

      const existingCount = await tx.barcode.count({ where: { variantId } });
      const isPrimary = dto.isPrimary ?? existingCount === 0;
      if (isPrimary) {
        await tx.barcode.updateMany({ where: { variantId, isPrimary: true }, data: { isPrimary: false } });
      }

      const created = await tx.barcode.create({
        data: { companyId: ctx.companyId, variantId, code, isPrimary },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'add_barcode',
          entityType: 'barcode',
          entityId: created.id,
          after: { variantId, code, isPrimary },
        }),
      );
      return { id: created.id, variantId: created.variantId, code: created.code, isPrimary: created.isPrimary, createdAt: created.createdAt };
    });
  }

  async deleteBarcode(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.barcode.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Barcode');
      await tx.barcode.delete({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'inventory',
          action: 'delete_barcode',
          entityType: 'barcode',
          entityId: id,
          before: { variantId: existing.variantId, code: existing.code },
        }),
      );
      return { id };
    });
  }

  /** Exported transactional lookup for POS / scanners. */
  async findVariantByBarcode(tx: Tx, companyId: string, rawCode: string) {
    const code = rawCode.trim();
    const row = await tx.barcode.findFirst({
      where: {
        companyId,
        code,
        variant: { deletedAt: null, product: { deletedAt: null } },
      },
      include: {
        variant: {
          include: {
            product: {
              include: {
                unit: { select: { id: true, code: true, name: true, decimals: true } },
                category: { select: { id: true, code: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!row) return null;
    const v = row.variant;
    const p = v.product;
    return {
      barcode: { id: row.id, code: row.code, isPrimary: row.isPrimary },
      variant: {
        id: v.id,
        sku: v.sku,
        name: v.name,
        attributes: v.attributes,
        isDefault: v.isDefault,
        isActive: v.isActive,
        effectiveCostPrice: fmtCost(v.costPrice ?? p.costPrice),
        effectiveSellingPrice: fmtCost(v.sellingPrice ?? p.sellingPrice),
      },
      product: {
        id: p.id,
        code: p.code,
        name: p.name,
        isStockTracked: p.isStockTracked,
        isActive: p.isActive,
        category: p.category,
        unit: p.unit,
      },
    };
  }

  async lookupBarcode(ctx: RequestContext, code: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const found = await this.findVariantByBarcode(tx, ctx.companyId, code);
      if (!found) throw notFound('Barcode');
      return found;
    });
  }
}
