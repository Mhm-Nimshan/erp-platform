import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import {
  AddMaterialGroupMemberDto,
  CreateConversionRuleDto,
  CreateMaterialConversionDto,
  CreateMaterialGroupDto,
  ListConversionRulesDto,
  ListFifoLayersDto,
  ListMaterialConversionsDto,
  ListMaterialGroupsDto,
  UpdateConversionRuleDto,
  UpdateMaterialGroupDto,
  UpdateMaterialGroupMemberDto,
} from './dto/material-groups.dto';
import {
  computeConsolidatedStock,
  computeConversionCosting,
  computeFifoConsumption,
  D,
  r4,
} from './material-groups.logic';
import {
  isoDate,
  loadVariantMetaMap,
  loadVisibleActiveWarehouse,
  parseDate,
  Tx,
} from './manufacturing.shared';

const ZERO = new Prisma.Decimal(0);

@Injectable()
export class MaterialGroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stockLedger: StockLedgerService,
    private readonly sequences: SequencesService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  // =========================================================================
  // Material Groups & Consolidated Stock
  // =========================================================================

  async listGroups(ctx: RequestContext, q: ListMaterialGroupsDto) {
    const where: Prisma.MaterialGroupWhereInput = {
      companyId: ctx.companyId,
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.isActive !== undefined ? { isActive: q.isActive === 'true' } : {}),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q } },
              { name: { contains: q.q } },
              { subcategoryName: { contains: q.q } },
            ],
          }
        : {}),
    };

    const { skip, take } = pageArgs(q);
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt', 'updatedAt'], 'name');

    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.materialGroup.findMany({
          where,
          include: { members: { where: { isActive: true }, orderBy: { createdAt: 'asc' } } },
          orderBy,
          skip,
          take,
        }),
        tx.materialGroup.count({ where }),
      ]);

      const enriched = await this.enrichGroupsWithStock(tx, ctx.companyId, rows, q.warehouseId);
      return toPage(enriched, total, q);
    });
  }

  async getGroup(ctx: RequestContext, id: string, warehouseId?: string) {
    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const row = await tx.materialGroup.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { members: { orderBy: { createdAt: 'asc' } } },
      });
      if (!row) throw notFound('Material group');
      const [enriched] = await this.enrichGroupsWithStock(tx, ctx.companyId, [row], warehouseId);
      return enriched!;
    });
  }

  async createGroup(ctx: RequestContext, meta: RequestMetadata, dto: CreateMaterialGroupDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const code = dto.code.trim().toUpperCase();
      const dup = await tx.materialGroup.findFirst({
        where: { companyId: ctx.companyId, code },
        select: { id: true },
      });
      if (dup) throw new ConflictException({ code: 'CONFLICT', message: `Material group code "${code}" already exists` });

      const unit = await tx.unit.findFirst({
        where: { id: dto.baseUnitId, companyId: ctx.companyId, isActive: true },
        select: { id: true },
      });
      if (!unit) throw new BusinessRuleException('UNIT_NOT_FOUND', 'Base unit not found or inactive', 422);

      if (dto.categoryId) {
        const cat = await tx.productCategory.findFirst({
          where: { id: dto.categoryId, companyId: ctx.companyId },
          select: { id: true },
        });
        if (!cat) throw new BusinessRuleException('CATEGORY_NOT_FOUND', 'Category not found', 422);
      }

      const memberInputs = dto.members ?? [];
      if (memberInputs.length > 0) {
        const seen = new Set<string>();
        for (const m of memberInputs) {
          if (seen.has(m.variantId)) {
            throw new BusinessRuleException('DUPLICATE_MEMBER', 'Duplicate variant in material group members', 422);
          }
          seen.add(m.variantId);
          if (D(m.conversionFactor ?? '1').lte(ZERO)) {
            throw new BusinessRuleException('INVALID_FACTOR', 'conversionFactor must be greater than zero', 422);
          }
        }
        const variants = await tx.productVariant.findMany({
          where: { companyId: ctx.companyId, id: { in: [...seen] }, deletedAt: null },
          select: { id: true },
        });
        if (variants.length !== seen.size) {
          throw new BusinessRuleException('VARIANT_NOT_FOUND', 'One or more member product variants were not found', 422);
        }
      }

      const created = await tx.materialGroup.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          categoryId: dto.categoryId ?? null,
          subcategoryName: dto.subcategoryName?.trim() || null,
          dimensionsJson: (dto.dimensionsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          baseUnitId: dto.baseUnitId,
          valuationMethod: dto.valuationMethod ?? 'fifo',
          mergeRuleJson: (dto.mergeRuleJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          members:
            memberInputs.length > 0
              ? {
                  create: memberInputs.map((m) => ({
                    companyId: ctx.companyId,
                    variantId: m.variantId,
                    conversionFactor: D(m.conversionFactor ?? '1'),
                    notes: m.notes?.trim() || null,
                  })),
                }
              : undefined,
        },
        include: { members: true },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.material_group.created',
          entityType: 'material_group',
          entityId: created.id,
          after: { code: created.code, name: created.name, valuationMethod: created.valuationMethod, membersCount: created.members.length },
        }),
      );

      const [enriched] = await this.enrichGroupsWithStock(tx, ctx.companyId, [created]);
      return enriched!;
    });
  }

  async updateGroup(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateMaterialGroupDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.materialGroup.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Material group');
      if (existing.version !== dto.version) {
        throw new ConflictException({ code: 'VERSION_CONFLICT', message: 'Material group was modified by another user' });
      }

      if (dto.baseUnitId) {
        const unit = await tx.unit.findFirst({
          where: { id: dto.baseUnitId, companyId: ctx.companyId, isActive: true },
          select: { id: true },
        });
        if (!unit) throw new BusinessRuleException('UNIT_NOT_FOUND', 'Base unit not found or inactive', 422);
      }

      const updated = await tx.materialGroup.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(dto.subcategoryName !== undefined ? { subcategoryName: dto.subcategoryName?.trim() || null } : {}),
          ...(dto.dimensionsJson !== undefined
            ? { dimensionsJson: (dto.dimensionsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue }
            : {}),
          ...(dto.baseUnitId !== undefined ? { baseUnitId: dto.baseUnitId } : {}),
          ...(dto.valuationMethod !== undefined ? { valuationMethod: dto.valuationMethod } : {}),
          ...(dto.mergeRuleJson !== undefined
            ? { mergeRuleJson: (dto.mergeRuleJson ?? Prisma.JsonNull) as Prisma.InputJsonValue }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          version: { increment: 1 },
        },
        include: { members: true },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.material_group.updated',
          entityType: 'material_group',
          entityId: id,
          before: { name: existing.name, valuationMethod: existing.valuationMethod, isActive: existing.isActive },
          after: { name: updated.name, valuationMethod: updated.valuationMethod, isActive: updated.isActive },
        }),
      );

      const [enriched] = await this.enrichGroupsWithStock(tx, ctx.companyId, [updated]);
      return enriched!;
    });
  }

  async addMember(ctx: RequestContext, meta: RequestMetadata, groupId: string, dto: AddMaterialGroupMemberDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const group = await tx.materialGroup.findFirst({ where: { id: groupId, companyId: ctx.companyId } });
      if (!group) throw notFound('Material group');

      const factor = D(dto.conversionFactor ?? '1');
      if (factor.lte(ZERO)) {
        throw new BusinessRuleException('INVALID_FACTOR', 'conversionFactor must be greater than zero', 422);
      }

      const variant = await tx.productVariant.findFirst({
        where: { id: dto.variantId, companyId: ctx.companyId, deletedAt: null },
        select: { id: true, sku: true },
      });
      if (!variant) throw new BusinessRuleException('VARIANT_NOT_FOUND', 'Product variant not found', 422);

      const dup = await tx.materialGroupMember.findFirst({
        where: { companyId: ctx.companyId, materialGroupId: groupId, variantId: dto.variantId },
        select: { id: true },
      });
      if (dup) {
        throw new ConflictException({ code: 'CONFLICT', message: `Variant ${variant.sku} is already in this material group` });
      }

      const member = await tx.materialGroupMember.create({
        data: {
          companyId: ctx.companyId,
          materialGroupId: groupId,
          variantId: dto.variantId,
          conversionFactor: factor,
          notes: dto.notes?.trim() || null,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.material_group.member_added',
          entityType: 'material_group',
          entityId: groupId,
          after: { memberId: member.id, variantId: dto.variantId, conversionFactor: factor.toFixed(6) },
        }),
      );

      return this.getGroupInTx(tx, ctx.companyId, groupId);
    });
  }

  async updateMember(
    ctx: RequestContext,
    meta: RequestMetadata,
    groupId: string,
    memberId: string,
    dto: UpdateMaterialGroupMemberDto,
  ) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.materialGroupMember.findFirst({
        where: { id: memberId, materialGroupId: groupId, companyId: ctx.companyId },
      });
      if (!existing) throw notFound('Material group member');

      if (dto.conversionFactor !== undefined && D(dto.conversionFactor).lte(ZERO)) {
        throw new BusinessRuleException('INVALID_FACTOR', 'conversionFactor must be greater than zero', 422);
      }

      await tx.materialGroupMember.update({
        where: { id: memberId },
        data: {
          ...(dto.conversionFactor !== undefined ? { conversionFactor: D(dto.conversionFactor) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.material_group.member_updated',
          entityType: 'material_group',
          entityId: groupId,
          after: { memberId, ...dto },
        }),
      );

      return this.getGroupInTx(tx, ctx.companyId, groupId);
    });
  }

  async removeMember(ctx: RequestContext, meta: RequestMetadata, groupId: string, memberId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.materialGroupMember.findFirst({
        where: { id: memberId, materialGroupId: groupId, companyId: ctx.companyId },
      });
      if (!existing) throw notFound('Material group member');

      await tx.materialGroupMember.delete({ where: { id: memberId } });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.material_group.member_removed',
          entityType: 'material_group',
          entityId: groupId,
          before: { memberId, variantId: existing.variantId },
        }),
      );

      return this.getGroupInTx(tx, ctx.companyId, groupId);
    });
  }

  // =========================================================================
  // Conversion Rules
  // =========================================================================

  async listConversionRules(ctx: RequestContext, q: ListConversionRulesDto) {
    const where: Prisma.MaterialConversionRuleWhereInput = {
      companyId: ctx.companyId,
      ...(q.isActive !== undefined ? { isActive: q.isActive === 'true' } : {}),
      ...(q.q ? { OR: [{ code: { contains: q.q } }, { name: { contains: q.q } }] } : {}),
    };
    const { skip, take } = pageArgs(q);
    const orderBy = buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'name');

    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.materialConversionRule.findMany({
          where,
          include: {
            sourceGroup: { select: { id: true, code: true, name: true } },
            targetGroup: { select: { id: true, code: true, name: true } },
          },
          orderBy,
          skip,
          take,
        }),
        tx.materialConversionRule.count({ where }),
      ]);

      const variantIds = rows.flatMap((r) => [r.sourceVariantId, r.targetVariantId].filter((x): x is string => !!x));
      const vMap = await loadVariantMetaMap(tx, ctx.companyId, variantIds);

      return toPage(
        rows.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          sourceGroup: r.sourceGroup,
          sourceVariant: r.sourceVariantId ? vMap.get(r.sourceVariantId) ?? null : null,
          targetGroup: r.targetGroup,
          targetVariant: r.targetVariantId ? vMap.get(r.targetVariantId) ?? null : null,
          yieldFactor: r.yieldFactor.toFixed(6),
          maxWastagePct: r.maxWastagePct.toFixed(4),
          isActive: r.isActive,
          notes: r.notes,
          version: r.version,
          createdAt: r.createdAt.toISOString(),
        })),
        total,
        q,
      );
    });
  }

  async createConversionRule(ctx: RequestContext, meta: RequestMetadata, dto: CreateConversionRuleDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      if (!dto.sourceGroupId && !dto.sourceVariantId) {
        throw new BusinessRuleException('SOURCE_REQUIRED', 'Specify either sourceGroupId or sourceVariantId', 422);
      }
      if (!dto.targetGroupId && !dto.targetVariantId) {
        throw new BusinessRuleException('TARGET_REQUIRED', 'Specify either targetGroupId or targetVariantId', 422);
      }
      const code = dto.code.trim().toUpperCase();
      const dup = await tx.materialConversionRule.findFirst({
        where: { companyId: ctx.companyId, code },
        select: { id: true },
      });
      if (dup) throw new ConflictException({ code: 'CONFLICT', message: `Conversion rule code "${code}" already exists` });

      if (D(dto.yieldFactor).lte(ZERO)) {
        throw new BusinessRuleException('INVALID_YIELD', 'yieldFactor must be greater than zero', 422);
      }

      const created = await tx.materialConversionRule.create({
        data: {
          companyId: ctx.companyId,
          code,
          name: dto.name.trim(),
          sourceGroupId: dto.sourceGroupId ?? null,
          sourceVariantId: dto.sourceVariantId ?? null,
          targetGroupId: dto.targetGroupId ?? null,
          targetVariantId: dto.targetVariantId ?? null,
          yieldFactor: D(dto.yieldFactor),
          maxWastagePct: D(dto.maxWastagePct ?? '10'),
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.conversion_rule.created',
          entityType: 'material_conversion_rule',
          entityId: created.id,
          after: { code: created.code, name: created.name, yieldFactor: created.yieldFactor.toFixed(6) },
        }),
      );

      return {
        ...created,
        yieldFactor: created.yieldFactor.toFixed(6),
        maxWastagePct: created.maxWastagePct.toFixed(4),
      };
    });
  }

  async updateConversionRule(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateConversionRuleDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await tx.materialConversionRule.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw notFound('Conversion rule');
      if (existing.version !== dto.version) {
        throw new ConflictException({ code: 'VERSION_CONFLICT', message: 'Conversion rule was modified by another user' });
      }

      const updated = await tx.materialConversionRule.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.yieldFactor !== undefined ? { yieldFactor: D(dto.yieldFactor) } : {}),
          ...(dto.maxWastagePct !== undefined ? { maxWastagePct: D(dto.maxWastagePct) } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
          version: { increment: 1 },
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.conversion_rule.updated',
          entityType: 'material_conversion_rule',
          entityId: id,
          after: { name: updated.name, isActive: updated.isActive },
        }),
      );

      return {
        ...updated,
        yieldFactor: updated.yieldFactor.toFixed(6),
        maxWastagePct: updated.maxWastagePct.toFixed(4),
      };
    });
  }

  // =========================================================================
  // Physical Material Conversions (Input -> Output + Wastage)
  // =========================================================================

  async listConversions(ctx: RequestContext, q: ListMaterialConversionsDto) {
    const where: Prisma.MaterialConversionWhereInput = {
      companyId: ctx.companyId,
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    const { skip, take } = pageArgs(q);
    const orderBy = buildOrderBy(q.sort, ['conversionNo', 'conversionDate', 'createdAt', 'status'], '-createdAt');

    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.materialConversion.findMany({
          where,
          include: {
            rule: { select: { id: true, code: true, name: true, maxWastagePct: true } },
            lines: true,
          },
          orderBy,
          skip,
          take,
        }),
        tx.materialConversion.count({ where }),
      ]);

      const variantIds = rows.flatMap((r) => r.lines.map((l) => l.variantId));
      const whIds = [...new Set(rows.map((r) => r.warehouseId))];
      const [vMap, warehouses] = await Promise.all([
        loadVariantMetaMap(tx, ctx.companyId, variantIds),
        whIds.length > 0
          ? tx.warehouse.findMany({
              where: { companyId: ctx.companyId, id: { in: whIds } },
              select: { id: true, code: true, name: true },
            })
          : [],
      ]);
      const whMap = new Map(warehouses.map((w) => [w.id, w]));

      return toPage(
        rows.map((r) => ({
          id: r.id,
          conversionNo: r.conversionNo,
          warehouse: whMap.get(r.warehouseId) ?? { id: r.warehouseId, code: '?', name: '?' },
          rule: r.rule ? { ...r.rule, maxWastagePct: r.rule.maxWastagePct.toFixed(4) } : null,
          conversionDate: isoDate(r.conversionDate),
          status: r.status,
          totalInputCost: r.totalInputCost.toFixed(4),
          totalOutputCost: r.totalOutputCost.toFixed(4),
          totalWastageCost: r.totalWastageCost.toFixed(4),
          notes: r.notes,
          version: r.version,
          postedAt: r.postedAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
          lines: r.lines.map((l) => {
            const vm = vMap.get(l.variantId);
            return {
              id: l.id,
              direction: l.direction,
              variantId: l.variantId,
              sku: vm?.sku ?? '',
              productName: vm?.productName ?? '',
              unitCode: vm?.unitCode ?? '',
              qty: l.qty.toFixed(4),
              unitCost: l.unitCost.toFixed(4),
              totalCost: l.totalCost.toFixed(4),
              notes: l.notes,
            };
          }),
        })),
        total,
        q,
      );
    });
  }

  async createConversion(ctx: RequestContext, meta: RequestMetadata, dto: CreateMaterialConversionDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await loadVisibleActiveWarehouse(tx, ctx, dto.warehouseId, 'Warehouse');

      const inputs = dto.lines.filter((l) => l.direction === 'input');
      const outputs = dto.lines.filter((l) => l.direction === 'output');
      if (inputs.length === 0 || outputs.length === 0) {
        throw new BusinessRuleException(
          'INVALID_CONVERSION_LINES',
          'A physical material conversion requires at least one input line and one output line',
          422,
        );
      }

      if (dto.ruleId) {
        const rule = await tx.materialConversionRule.findFirst({
          where: { id: dto.ruleId, companyId: ctx.companyId, isActive: true },
          select: { id: true },
        });
        if (!rule) throw new BusinessRuleException('RULE_NOT_FOUND', 'Conversion rule not found or inactive', 422);
      }

      const variantIds = [...new Set(dto.lines.map((l) => l.variantId))];
      const foundVariants = await tx.productVariant.findMany({
        where: { companyId: ctx.companyId, id: { in: variantIds }, deletedAt: null },
        select: { id: true },
      });
      if (foundVariants.length !== variantIds.length) {
        throw new BusinessRuleException('VARIANT_NOT_FOUND', 'One or more variants in conversion lines were not found', 422);
      }

      const { formatted: conversionNo } = await this.sequences.next(tx, ctx.companyId, 'material_conversion');
      const conversionDate = dto.conversionDate ? parseDate(dto.conversionDate, 'conversionDate') : new Date();

      const created = await tx.materialConversion.create({
        data: {
          companyId: ctx.companyId,
          conversionNo,
          warehouseId: dto.warehouseId,
          ruleId: dto.ruleId ?? null,
          conversionDate,
          status: 'draft',
          notes: dto.notes?.trim() || null,
          createdBy: ctx.userId,
          lines: {
            create: dto.lines.map((l) => ({
              companyId: ctx.companyId,
              direction: l.direction,
              variantId: l.variantId,
              qty: D(l.qty),
              notes: l.notes?.trim() || null,
            })),
          },
        },
        include: { lines: true },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.material_conversion.created',
          entityType: 'material_conversion',
          entityId: created.id,
          after: { conversionNo, warehouseId: dto.warehouseId, lineCount: created.lines.length },
        }),
      );

      return created;
    });
  }

  /**
   * Atomically posts a draft physical material conversion:
   * 1. Deducts input variants from StockLedger (and FIFO layers when open).
   * 2. Validates wastage % against the conversion rule's maxWastagePct (if linked).
   * 3. Receives output variants into StockLedger and opens fresh FIFO cost layers.
   */
  async postConversion(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const conv = await tx.materialConversion.findFirst({
        where: { id, companyId: ctx.companyId },
        include: { lines: true, rule: true },
      });
      if (!conv) throw notFound('Material conversion');
      if (conv.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATUS', `Cannot post conversion in status "${conv.status}"`, 422);
      }

      await loadVisibleActiveWarehouse(tx, ctx, conv.warehouseId, 'Warehouse');

      const inputLines = conv.lines
        .filter((l) => l.direction === 'input')
        .sort((a, b) => a.variantId.localeCompare(b.variantId));
      const outputLines = conv.lines
        .filter((l) => l.direction === 'output')
        .sort((a, b) => a.variantId.localeCompare(b.variantId));
      const wastageLines = conv.lines.filter((l) => l.direction === 'wastage');

      let totalInputCost = ZERO;
      for (const line of inputLines) {
        // Consume FIFO layers if present, otherwise use StockLedger weighted-avg cost
        const fifoCost = await this.consumeFifoLayersInTx(tx, ctx.companyId, line.variantId, conv.warehouseId, line.qty);
        const { ledger } = await this.stockLedger.issue(tx, {
          companyId: ctx.companyId,
          variantId: line.variantId,
          warehouseId: conv.warehouseId,
          qty: line.qty,
          movementType: 'issue',
          refType: 'material_conversion',
          refId: conv.id,
          refNo: conv.conversionNo,
          lineRef: line.id,
          note: `Material conversion ${conv.conversionNo} input`,
          createdBy: ctx.userId,
        });
        const unitCost = fifoCost ?? D(ledger.unitCost);
        const lineTotal = r4(D(line.qty).mul(unitCost));
        totalInputCost = r4(totalInputCost.add(lineTotal));
        await tx.materialConversionLine.update({
          where: { id: line.id },
          data: { unitCost, totalCost: lineTotal },
        });
      }

      const totalOutputQty = outputLines.reduce((acc, l) => acc.add(l.qty), ZERO);
      const totalWastageQty = wastageLines.reduce((acc, l) => acc.add(l.qty), ZERO);
      const costing = computeConversionCosting(totalInputCost, totalOutputQty, totalWastageQty);

      if (conv.rule && costing.actualWastagePct.gt(conv.rule.maxWastagePct)) {
        throw new BusinessRuleException(
          'WASTAGE_EXCEEDS_RULE',
          `Recorded wastage (${costing.actualWastagePct.toFixed(2)}%) exceeds rule "${conv.rule.code}" maximum (${conv.rule.maxWastagePct.toFixed(2)}%)`,
          422,
        );
      }

      for (const line of outputLines) {
        const lineTotal = r4(D(line.qty).mul(costing.outputUnitCost));
        await this.stockLedger.receive(tx, {
          companyId: ctx.companyId,
          variantId: line.variantId,
          warehouseId: conv.warehouseId,
          qty: line.qty,
          unitCost: costing.outputUnitCost,
          movementType: 'receipt',
          refType: 'material_conversion',
          refId: conv.id,
          refNo: conv.conversionNo,
          lineRef: line.id,
          note: `Material conversion ${conv.conversionNo} output`,
          createdBy: ctx.userId,
        });

        const { formatted: lotNo } = await this.sequences.next(tx, ctx.companyId, 'stock_lot');
        await tx.stockFifoLayer.create({
          data: {
            companyId: ctx.companyId,
            lotNo,
            variantId: line.variantId,
            warehouseId: conv.warehouseId,
            refType: 'material_conversion',
            refId: conv.id,
            refNo: conv.conversionNo,
            unitCost: costing.outputUnitCost,
            qtyReceived: line.qty,
            qtyRemaining: line.qty,
            status: 'open',
          },
        });

        await tx.materialConversionLine.update({
          where: { id: line.id },
          data: { unitCost: costing.outputUnitCost, totalCost: lineTotal },
        });
      }

      const wastageUnitCost = totalWastageQty.gt(ZERO) ? r4(costing.totalWastageCost.div(totalWastageQty)) : ZERO;
      for (const line of wastageLines) {
        await tx.materialConversionLine.update({
          where: { id: line.id },
          data: { unitCost: wastageUnitCost, totalCost: r4(D(line.qty).mul(wastageUnitCost)) },
        });
      }

      const updated = await tx.materialConversion.update({
        where: { id: conv.id },
        data: {
          status: 'posted',
          postedAt: new Date(),
          totalInputCost: costing.totalInputCost,
          totalOutputCost: costing.totalOutputCost,
          totalWastageCost: costing.totalWastageCost,
          version: { increment: 1 },
        },
        include: { lines: true },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.material_conversion.posted',
          entityType: 'material_conversion',
          entityId: conv.id,
          after: {
            conversionNo: conv.conversionNo,
            totalInputCost: costing.totalInputCost.toFixed(4),
            totalOutputCost: costing.totalOutputCost.toFixed(4),
            totalWastageCost: costing.totalWastageCost.toFixed(4),
          },
        }),
      );

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'manufacturing.material_conversion.posted',
        payload: {
          conversionId: conv.id,
          conversionNo: conv.conversionNo,
          warehouseId: conv.warehouseId,
          totalInputCost: costing.totalInputCost.toFixed(4),
          totalOutputCost: costing.totalOutputCost.toFixed(4),
          totalWastageCost: costing.totalWastageCost.toFixed(4),
        },
      });

      return updated;
    });
  }

  // =========================================================================
  // FIFO Layers Query & Transactional Helpers
  // =========================================================================

  async listFifoLayers(ctx: RequestContext, q: ListFifoLayersDto) {
    const where: Prisma.StockFifoLayerWhereInput = {
      companyId: ctx.companyId,
      ...(q.variantId ? { variantId: q.variantId } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    const { skip, take } = pageArgs(q);
    const orderBy = buildOrderBy(q.sort, ['receivedAt', 'lotNo', 'unitCost', 'qtyRemaining'], 'receivedAt');

    return this.prisma.withTenantRead(toTenant(ctx), async (tx) => {
      const [rows, total] = await Promise.all([
        tx.stockFifoLayer.findMany({ where, orderBy, skip, take }),
        tx.stockFifoLayer.count({ where }),
      ]);
      const vMap = await loadVariantMetaMap(
        tx,
        ctx.companyId,
        rows.map((r) => r.variantId),
      );
      return toPage(
        rows.map((r) => {
          const vm = vMap.get(r.variantId);
          return {
            id: r.id,
            lotNo: r.lotNo,
            serialNo: r.serialNo,
            variantId: r.variantId,
            sku: vm?.sku ?? '',
            productName: vm?.productName ?? '',
            unitCode: vm?.unitCode ?? '',
            warehouseId: r.warehouseId,
            supplierId: r.supplierId,
            grnId: r.grnId,
            refType: r.refType,
            refNo: r.refNo,
            unitCost: r.unitCost.toFixed(4),
            qtyReceived: r.qtyReceived.toFixed(4),
            qtyRemaining: r.qtyRemaining.toFixed(4),
            receivedAt: r.receivedAt.toISOString(),
            expiryDate: isoDate(r.expiryDate),
            status: r.status,
          };
        }),
        total,
        q,
      );
    });
  }

  /**
   * Backfills opening FIFO layers from current positive StockBalance rows for variants that have no open FIFO layers.
   * Safe and idempotent: skips any (variant, warehouse) that already has open layers.
   */
  async syncOpeningFifoLayers(ctx: RequestContext, meta: RequestMetadata) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const balances = await tx.stockBalance.findMany({
        where: { companyId: ctx.companyId, qtyOnHand: { gt: 0 } },
      });
      const existingOpen = await tx.stockFifoLayer.groupBy({
        by: ['variantId', 'warehouseId'],
        where: { companyId: ctx.companyId, status: 'open', qtyRemaining: { gt: 0 } },
      });
      const existingSet = new Set(existingOpen.map((e) => `${e.variantId}:${e.warehouseId}`));

      let createdCount = 0;
      for (const b of balances) {
        const key = `${b.variantId}:${b.warehouseId}`;
        if (existingSet.has(key)) continue;
        const { formatted: lotNo } = await this.sequences.next(tx, ctx.companyId, 'stock_lot');
        await tx.stockFifoLayer.create({
          data: {
            companyId: ctx.companyId,
            lotNo,
            variantId: b.variantId,
            warehouseId: b.warehouseId,
            refType: 'opening_backfill',
            refId: b.id,
            refNo: lotNo,
            unitCost: b.avgCost,
            qtyReceived: b.qtyOnHand,
            qtyRemaining: b.qtyOnHand,
            status: 'open',
          },
        });
        createdCount++;
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'manufacturing',
          action: 'manufacturing.fifo.opening_synced',
          entityType: 'stock_fifo_layer',
          entityId: randomUUID(),
          after: { createdCount },
        }),
      );

      return { createdCount };
    });
  }

  /** Consumes open FIFO layers in oldest-first order inside an existing transaction; returns weighted FIFO unit cost or null if no layers exist. */
  async consumeFifoLayersInTx(
    tx: Tx,
    companyId: string,
    variantId: string,
    warehouseId: string,
    qty: Prisma.Decimal,
  ): Promise<Prisma.Decimal | null> {
    const layers = await tx.stockFifoLayer.findMany({
      where: { companyId, variantId, warehouseId, status: 'open', qtyRemaining: { gt: 0 } },
      orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
    });
    if (layers.length === 0) return null;

    const result = computeFifoConsumption(
      layers.map((l) => ({
        id: l.id,
        lotNo: l.lotNo,
        unitCost: l.unitCost,
        qtyRemaining: l.qtyRemaining,
        receivedAt: l.receivedAt,
      })),
      qty,
    );

    for (const alloc of result.allocations) {
      await tx.stockFifoLayer.update({
        where: { id: alloc.layerId },
        data: {
          qtyRemaining: alloc.qtyRemainingAfter,
          status: alloc.depleted ? 'depleted' : 'open',
        },
      });
    }

    return result.totalConsumedQty.gt(ZERO) ? result.weightedUnitCost : null;
  }

  // =========================================================================
  // Internal Enrichers
  // =========================================================================

  private async getGroupInTx(tx: Tx, companyId: string, id: string) {
    const row = await tx.materialGroup.findFirst({
      where: { id, companyId },
      include: { members: { orderBy: { createdAt: 'asc' } } },
    });
    if (!row) throw notFound('Material group');
    const [enriched] = await this.enrichGroupsWithStock(tx, companyId, [row]);
    return enriched!;
  }

  private async enrichGroupsWithStock(
    tx: Tx,
    companyId: string,
    groups: Prisma.MaterialGroupGetPayload<{ include: { members: true } }>[],
    warehouseId?: string,
  ) {
    if (groups.length === 0) return [];
    const unitIds = [...new Set(groups.map((g) => g.baseUnitId))];
    const catIds = [...new Set(groups.map((g) => g.categoryId).filter((x): x is string => !!x))];
    const variantIds = [...new Set(groups.flatMap((g) => g.members.map((m) => m.variantId)))];

    const [units, categories, vMap, balances, fifoLayers] = await Promise.all([
      tx.unit.findMany({ where: { companyId, id: { in: unitIds } }, select: { id: true, code: true, name: true } }),
      catIds.length > 0
        ? tx.productCategory.findMany({ where: { companyId, id: { in: catIds } }, select: { id: true, code: true, name: true } })
        : [],
      loadVariantMetaMap(tx, companyId, variantIds),
      variantIds.length > 0
        ? tx.stockBalance.findMany({
            where: { companyId, variantId: { in: variantIds }, ...(warehouseId ? { warehouseId } : {}) },
          })
        : [],
      variantIds.length > 0
        ? tx.stockFifoLayer.findMany({
            where: {
              companyId,
              variantId: { in: variantIds },
              status: 'open',
              qtyRemaining: { gt: 0 },
              ...(warehouseId ? { warehouseId } : {}),
            },
            orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
          })
        : [],
    ]);

    const unitMap = new Map(units.map((u) => [u.id, u]));
    const catMap = new Map(categories.map((c) => [c.id, c]));

    // Aggregate balances per variant (across all warehouses or filtered warehouse)
    const balByVariant = new Map<string, { onHand: Prisma.Decimal; reserved: Prisma.Decimal; val: Prisma.Decimal }>();
    for (const b of balances) {
      const cur = balByVariant.get(b.variantId) ?? { onHand: ZERO, reserved: ZERO, val: ZERO };
      cur.onHand = cur.onHand.add(b.qtyOnHand);
      cur.reserved = cur.reserved.add(b.qtyReserved);
      cur.val = cur.val.add(b.qtyOnHand.mul(b.avgCost));
      balByVariant.set(b.variantId, cur);
    }

    const fifoByVariant = new Map<string, typeof fifoLayers>();
    for (const fl of fifoLayers) {
      const list = fifoByVariant.get(fl.variantId) ?? [];
      list.push(fl);
      fifoByVariant.set(fl.variantId, list);
    }

    return groups.map((g) => {
      const activeMembers = g.members.filter((m) => m.isActive);
      const memberViews = g.members.map((m) => {
        const vm = vMap.get(m.variantId);
        const bal = balByVariant.get(m.variantId) ?? { onHand: ZERO, reserved: ZERO, val: ZERO };
        const avgCost = bal.onHand.gt(ZERO) ? r4(bal.val.div(bal.onHand)) : vm?.costPrice ?? ZERO;
        const avail = bal.onHand.sub(bal.reserved);
        const safeAvail = avail.lt(ZERO) ? ZERO : avail;
        const convertedAvailable = r4(safeAvail.mul(m.conversionFactor));
        const layers = fifoByVariant.get(m.variantId) ?? [];

        return {
          id: m.id,
          variantId: m.variantId,
          sku: vm?.sku ?? '',
          productName: vm?.productName ?? '',
          variantName: vm?.name ?? '',
          unitCode: vm?.unitCode ?? '',
          conversionFactor: m.conversionFactor.toFixed(6),
          isActive: m.isActive,
          notes: m.notes,
          qtyOnHand: r4(bal.onHand).toFixed(4),
          qtyReserved: r4(bal.reserved).toFixed(4),
          qtyAvailable: r4(safeAvail).toFixed(4),
          convertedAvailable: convertedAvailable.toFixed(4),
          avgCost: avgCost.toFixed(4),
          openFifoLayersCount: layers.length,
          fifoLayers: layers.slice(0, 10).map((l) => ({
            id: l.id,
            lotNo: l.lotNo,
            refNo: l.refNo,
            unitCost: l.unitCost.toFixed(4),
            qtyRemaining: l.qtyRemaining.toFixed(4),
            receivedAt: l.receivedAt.toISOString(),
          })),
        };
      });

      const consolidated = computeConsolidatedStock(
        activeMembers.map((m) => {
          const vm = vMap.get(m.variantId);
          const bal = balByVariant.get(m.variantId) ?? { onHand: ZERO, reserved: ZERO, val: ZERO };
          const avgCost = bal.onHand.gt(ZERO) ? r4(bal.val.div(bal.onHand)) : vm?.costPrice ?? ZERO;
          return {
            variantId: m.variantId,
            conversionFactor: m.conversionFactor,
            qtyOnHand: bal.onHand,
            qtyReserved: bal.reserved,
            avgCost,
          };
        }),
      );

      const u = unitMap.get(g.baseUnitId);
      const cat = g.categoryId ? catMap.get(g.categoryId) ?? null : null;

      return {
        id: g.id,
        code: g.code,
        name: g.name,
        category: cat,
        subcategoryName: g.subcategoryName,
        dimensionsJson: g.dimensionsJson,
        baseUnit: u ?? { id: g.baseUnitId, code: '', name: '' },
        valuationMethod: g.valuationMethod,
        mergeRuleJson: g.mergeRuleJson,
        isActive: g.isActive,
        notes: g.notes,
        version: g.version,
        consolidatedOnHand: consolidated.consolidatedOnHand.toFixed(4),
        consolidatedReserved: consolidated.consolidatedReserved.toFixed(4),
        consolidatedAvailable: consolidated.consolidatedAvailable.toFixed(4),
        totalValuation: consolidated.totalValuation.toFixed(4),
        weightedUnitCost: consolidated.weightedUnitCost.toFixed(4),
        membersCount: activeMembers.length,
        members: memberViews,
        createdAt: g.createdAt.toISOString(),
        updatedAt: g.updatedAt.toISOString(),
      };
    });
  }
}
