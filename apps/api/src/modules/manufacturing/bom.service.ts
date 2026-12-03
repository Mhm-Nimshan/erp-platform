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
import { SettingsService } from '../settings/settings.service';
import { BomCostItemInputDto, BomLineInputDto, CreateBomDto, ListBomsDto, UpdateBomDto } from './dto/manufacturing.dto';
import {
  computeAdditionalCostTotal,
  computeMargin,
  D,
  fmtCost,
  fmtPercent,
  fmtQty,
  HUNDRED,
  ONE,
  ZERO,
} from './manufacturing.logic';
import {
  assertActiveVariants,
  CostBasis,
  invalid,
  loadVariantMetaMap,
  MarginType,
  Tx,
  VariantMeta,
} from './manufacturing.shared';

const bomInclude = {
  lines: { orderBy: { id: 'asc' as const } },
  costItems: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.BillOfMaterialInclude;

type BomRow = Prisma.BillOfMaterialGetPayload<{ include: typeof bomInclude }>;

@Injectable()
export class BomService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly settings: SettingsService,
  ) {}

  private async loadEstimatedUnitCosts(
    tx: Tx,
    companyId: string,
    variantIds: readonly string[],
    variantMeta: ReadonlyMap<string, VariantMeta>,
  ): Promise<Map<string, Prisma.Decimal>> {
    const unique = [...new Set(variantIds)];
    const result = new Map<string, Prisma.Decimal>();
    if (unique.length === 0) return result;

    const balances = await tx.stockBalance.findMany({
      where: { companyId, variantId: { in: unique }, qtyOnHand: { gt: 0 } },
      select: { variantId: true, qtyOnHand: true, avgCost: true },
    });

    const totals = new Map<string, { qty: Prisma.Decimal; val: Prisma.Decimal }>();
    for (const b of balances) {
      const cur = totals.get(b.variantId) ?? { qty: ZERO, val: ZERO };
      cur.qty = cur.qty.plus(b.qtyOnHand);
      cur.val = cur.val.plus(b.qtyOnHand.mul(b.avgCost));
      totals.set(b.variantId, cur);
    }

    for (const vid of unique) {
      const agg = totals.get(vid);
      if (agg && agg.qty.gt(0)) {
        result.set(vid, agg.val.div(agg.qty).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP));
      } else {
        const meta = variantMeta.get(vid);
        result.set(vid, meta ? meta.costPrice.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : ZERO);
      }
    }
    return result;
  }

  private formatBom(
    bom: BomRow,
    variantMeta: ReadonlyMap<string, VariantMeta>,
    estimatedCosts: ReadonlyMap<string, Prisma.Decimal>,
  ) {
    const finished = variantMeta.get(bom.finishedVariantId);
    let batchMaterialCost = ZERO;

    const lines = bom.lines.map((l) => {
      const comp = variantMeta.get(l.componentVariantId);
      const estUnitCost = estimatedCosts.get(l.componentVariantId) ?? ZERO;
      const effectiveQty = l.qtyRequired.mul(ONE.plus(l.scrapPercent.div(HUNDRED)));
      const lineEstCost = effectiveQty.mul(estUnitCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
      batchMaterialCost = batchMaterialCost.plus(lineEstCost);

      return {
        id: l.id,
        componentVariantId: l.componentVariantId,
        sku: comp?.sku ?? null,
        name: comp?.name ?? null,
        productName: comp?.productName ?? null,
        unitCode: comp?.unitCode ?? null,
        qtyRequired: fmtQty(l.qtyRequired),
        scrapPercent: fmtPercent(l.scrapPercent, 6),
        estimatedUnitCost: fmtCost(estUnitCost),
        estimatedLineCost: fmtCost(lineEstCost),
        notes: l.notes,
      };
    });

    const costItems = bom.costItems.map((c) => ({
      id: c.id,
      costType: c.costType,
      description: c.description,
      amount: fmtCost(c.amount),
      basis: c.basis,
    }));

    const materialCostPerUnit = bom.outputQty.gt(0)
      ? batchMaterialCost.div(bom.outputQty).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
      : ZERO;
    const additionalCostPerUnit = computeAdditionalCostTotal(
      bom.costItems.map((c) => ({ amount: c.amount, basis: c.basis as CostBasis })),
      ONE,
      bom.outputQty,
    );
    const totalUnitCost = materialCostPerUnit.plus(additionalCostPerUnit).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    const margin = computeMargin(totalUnitCost, bom.marginType as MarginType, bom.marginValue);

    return {
      id: bom.id,
      code: bom.code,
      name: bom.name,
      finishedVariantId: bom.finishedVariantId,
      finishedVariant: finished
        ? {
            id: finished.id,
            sku: finished.sku,
            name: finished.name,
            productId: finished.productId,
            productName: finished.productName,
            unitCode: finished.unitCode,
          }
        : null,
      outputQty: fmtQty(bom.outputQty),
      marginType: bom.marginType,
      marginValue: fmtCost(bom.marginValue),
      isActive: bom.isActive,
      notes: bom.notes,
      version: bom.version,
      createdBy: bom.createdBy,
      createdAt: bom.createdAt,
      updatedAt: bom.updatedAt,
      lines,
      costItems,
      estimate: {
        materialCostPerUnit: fmtCost(materialCostPerUnit),
        additionalCostPerUnit: fmtCost(additionalCostPerUnit),
        totalUnitCost: fmtCost(totalUnitCost),
        unitMargin: fmtCost(margin.unitMargin),
        suggestedSellingPrice: fmtCost(margin.unitSellingPrice),
        effectiveMarginPercent: fmtPercent(margin.effectiveMarginPercent),
        markupPercent: fmtPercent(margin.markupPercent),
      },
    };
  }

  private async validateLinesAndCosts(
    tx: Tx,
    companyId: string,
    finishedVariantId: string,
    lines: readonly BomLineInputDto[],
    costItems?: readonly BomCostItemInputDto[],
  ) {
    const seen = new Set<string>();
    for (const [i, l] of lines.entries()) {
      if (l.componentVariantId === finishedVariantId) {
        throw new BusinessRuleException(
          'SELF_COMPONENT',
          'Finished product variant cannot be a component of its own Bill of Materials',
          422,
        );
      }
      if (seen.has(l.componentVariantId)) {
        throw invalid(`lines.${i}.componentVariantId`, 'duplicate component variant in BOM');
      }
      seen.add(l.componentVariantId);

      const qty = D(l.qtyRequired);
      if (qty.lte(0)) throw invalid(`lines.${i}.qtyRequired`, 'qtyRequired must be positive');

      if (l.scrapPercent !== undefined) {
        const scrap = D(l.scrapPercent);
        if (scrap.lt(0) || scrap.gte(100)) {
          throw invalid(`lines.${i}.scrapPercent`, 'scrapPercent must be >= 0 and < 100');
        }
      }
    }

    if (costItems) {
      for (const [i, c] of costItems.entries()) {
        if (D(c.amount).lt(0)) throw invalid(`costItems.${i}.amount`, 'amount cannot be negative');
      }
    }

    const variants = await assertActiveVariants(tx, companyId, [finishedVariantId, ...seen]);

    const finished = variants.get(finishedVariantId);
    if (finished && finished.productType !== 'finished_good') {
      throw new BusinessRuleException(
        'INVALID_FINISHED_PRODUCT',
        `Finished product "${finished.sku}" must be a complete/finished product, not a raw material`,
        422,
      );
    }

    for (const componentId of seen) {
      const comp = variants.get(componentId);
      if (comp && comp.productType !== 'raw_material') {
        throw new BusinessRuleException(
          'INVALID_BOM_COMPONENT',
          `Component "${comp.sku}" is a complete product; only raw material products can be added to a Bill of Materials`,
          422,
        );
      }
    }
  }

  async list(ctx: RequestContext, q: ListBomsDto) {
    const search = (q.search ?? q.q)?.trim();
    const where: Prisma.BillOfMaterialWhereInput = {
      companyId: ctx.companyId,
      ...(q.finishedVariantId ? { finishedVariantId: q.finishedVariantId } : {}),
      ...(q.isActive !== undefined ? { isActive: q.isActive } : {}),
      ...(search
        ? {
            OR: [
              { code: { contains: search, mode: 'insensitive' } },
              { name: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'isActive', 'createdAt', 'updatedAt'], '-createdAt');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.billOfMaterial.findMany({ where, include: bomInclude, orderBy, ...pageArgs(q) }),
        tx.billOfMaterial.count({ where }),
      ]);

      const allVariantIds: string[] = [];
      for (const r of rows) {
        allVariantIds.push(r.finishedVariantId);
        for (const l of r.lines) allVariantIds.push(l.componentVariantId);
      }
      const variantMeta = await loadVariantMetaMap(tx, ctx.companyId, allVariantIds);
      const estimatedCosts = await this.loadEstimatedUnitCosts(tx, ctx.companyId, allVariantIds, variantMeta);

      return toPage(
        rows.map((r) => this.formatBom(r, variantMeta, estimatedCosts)),
        total,
        q,
      );
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const bom = await tx.billOfMaterial.findFirst({
        where: { id, companyId: ctx.companyId },
        include: bomInclude,
      });
      if (!bom) throw notFound('Bill of materials');

      const variantIds = [bom.finishedVariantId, ...bom.lines.map((l) => l.componentVariantId)];
      const variantMeta = await loadVariantMetaMap(tx, ctx.companyId, variantIds);
      const estimatedCosts = await this.loadEstimatedUnitCosts(tx, ctx.companyId, variantIds, variantMeta);
      return this.formatBom(bom, variantMeta, estimatedCosts);
    });
  }

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateBomDto) {
    const outputQty = dto.outputQty !== undefined ? D(dto.outputQty) : ONE;
    if (outputQty.lte(0)) throw invalid('outputQty', 'outputQty must be positive');

    const marginType: MarginType = dto.marginType ?? 'percent';
    if (dto.marginValue !== undefined && D(dto.marginValue).lt(0)) {
      throw invalid('marginValue', 'marginValue cannot be negative');
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await this.validateLinesAndCosts(tx, ctx.companyId, dto.finishedVariantId, dto.lines, dto.costItems);

      let code: string;
      if (dto.code?.trim()) {
        code = dto.code.trim();
        const dup = await tx.billOfMaterial.findFirst({
          where: { companyId: ctx.companyId, code: { equals: code, mode: 'insensitive' } },
          select: { id: true },
        });
        if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `BOM code "${code}" already exists`, 409);
      } else {
        code = (await this.sequences.next(tx, ctx.companyId, 'bom')).formatted;
      }

      let marginValue: Prisma.Decimal;
      if (dto.marginValue !== undefined) {
        marginValue = D(dto.marginValue);
      } else if (marginType === 'percent') {
        const defaultPct = await this.settings.getInTx<number>(tx, ctx.companyId, 'manufacturing.defaultMarginPercent');
        marginValue = D(defaultPct);
      } else {
        marginValue = ZERO;
      }

      const created = await tx.billOfMaterial.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          finishedVariantId: dto.finishedVariantId,
          outputQty,
          marginType,
          marginValue,
          isActive: dto.isActive ?? true,
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          lines: {
            create: dto.lines.map((l) => ({
              companyId: ctx.companyId,
              componentVariantId: l.componentVariantId,
              qtyRequired: D(l.qtyRequired),
              scrapPercent: l.scrapPercent !== undefined ? D(l.scrapPercent) : ZERO,
              notes: l.notes?.trim() || null,
            })),
          },
          costItems: dto.costItems?.length
            ? {
                create: dto.costItems.map((c) => ({
                  companyId: ctx.companyId,
                  costType: c.costType,
                  description: c.description.trim(),
                  amount: D(c.amount),
                  basis: c.basis ?? 'per_unit',
                })),
              }
            : undefined,
        },
        include: bomInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'create_bom',
          entityType: 'bom',
          entityId: created.id,
          after: {
            code: created.code,
            name: created.name,
            finishedVariantId: created.finishedVariantId,
            outputQty: fmtQty(created.outputQty),
            marginType: created.marginType,
            marginValue: fmtCost(created.marginValue),
            lineCount: created.lines.length,
            costItemCount: created.costItems.length,
          },
        }),
      );

      const variantIds = [created.finishedVariantId, ...created.lines.map((l) => l.componentVariantId)];
      const variantMeta = await loadVariantMetaMap(tx, ctx.companyId, variantIds);
      const estimatedCosts = await this.loadEstimatedUnitCosts(tx, ctx.companyId, variantIds, variantMeta);
      return this.formatBom(created, variantMeta, estimatedCosts);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateBomDto) {
    if (dto.outputQty !== undefined && D(dto.outputQty).lte(0)) {
      throw invalid('outputQty', 'outputQty must be positive');
    }
    if (dto.marginValue !== undefined && D(dto.marginValue).lt(0)) {
      throw invalid('marginValue', 'marginValue cannot be negative');
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM boms WHERE id = ${id}::uuid AND company_id = ${ctx.companyId}::uuid FOR UPDATE`;
      const existing = await tx.billOfMaterial.findFirst({
        where: { id, companyId: ctx.companyId },
        include: bomInclude,
      });
      if (!existing) throw notFound('Bill of materials');
      if (existing.version !== dto.version) throw versionMismatch();

      const nextFinishedId = dto.finishedVariantId ?? existing.finishedVariantId;
      const linesToCheck: BomLineInputDto[] = dto.lines
        ? dto.lines
        : existing.lines.map((l) => ({
            componentVariantId: l.componentVariantId,
            qtyRequired: l.qtyRequired.toString(),
            scrapPercent: l.scrapPercent.toString(),
            notes: l.notes ?? undefined,
          }));

      await this.validateLinesAndCosts(tx, ctx.companyId, nextFinishedId, linesToCheck, dto.costItems);

      let nextCode = existing.code;
      if (dto.code !== undefined) {
        const trimmed = dto.code.trim();
        if (!trimmed) throw invalid('code', 'code cannot be empty');
        if (trimmed.toLowerCase() !== existing.code.toLowerCase()) {
          const dup = await tx.billOfMaterial.findFirst({
            where: { companyId: ctx.companyId, id: { not: id }, code: { equals: trimmed, mode: 'insensitive' } },
            select: { id: true },
          });
          if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `BOM code "${trimmed}" already exists`, 409);
        }
        nextCode = trimmed;
      }

      if (dto.lines) {
        await tx.bomLine.deleteMany({ where: { bomId: id, companyId: ctx.companyId } });
        await tx.bomLine.createMany({
          data: dto.lines.map((l) => ({
            companyId: ctx.companyId,
            bomId: id,
            componentVariantId: l.componentVariantId,
            qtyRequired: D(l.qtyRequired),
            scrapPercent: l.scrapPercent !== undefined ? D(l.scrapPercent) : ZERO,
            notes: l.notes?.trim() || null,
          })),
        });
      }

      if (dto.costItems) {
        await tx.bomCostItem.deleteMany({ where: { bomId: id, companyId: ctx.companyId } });
        if (dto.costItems.length > 0) {
          await tx.bomCostItem.createMany({
            data: dto.costItems.map((c) => ({
              companyId: ctx.companyId,
              bomId: id,
              costType: c.costType,
              description: c.description.trim(),
              amount: D(c.amount),
              basis: c.basis ?? 'per_unit',
            })),
          });
        }
      }

      const updated = await tx.billOfMaterial.update({
        where: { id },
        data: {
          code: nextCode,
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          finishedVariantId: nextFinishedId,
          ...(dto.outputQty !== undefined ? { outputQty: D(dto.outputQty) } : {}),
          ...(dto.marginType !== undefined ? { marginType: dto.marginType } : {}),
          ...(dto.marginValue !== undefined ? { marginValue: D(dto.marginValue) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          version: { increment: 1 },
        },
        include: bomInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'update_bom',
          entityType: 'bom',
          entityId: id,
          before: {
            code: existing.code,
            name: existing.name,
            outputQty: fmtQty(existing.outputQty),
            marginType: existing.marginType,
            marginValue: fmtCost(existing.marginValue),
            isActive: existing.isActive,
          },
          after: {
            code: updated.code,
            name: updated.name,
            outputQty: fmtQty(updated.outputQty),
            marginType: updated.marginType,
            marginValue: fmtCost(updated.marginValue),
            isActive: updated.isActive,
            lineCount: updated.lines.length,
            costItemCount: updated.costItems.length,
          },
        }),
      );

      const variantIds = [updated.finishedVariantId, ...updated.lines.map((l) => l.componentVariantId)];
      const variantMeta = await loadVariantMetaMap(tx, ctx.companyId, variantIds);
      const estimatedCosts = await this.loadEstimatedUnitCosts(tx, ctx.companyId, variantIds, variantMeta);
      return this.formatBom(updated, variantMeta, estimatedCosts);
    });
  }
}
