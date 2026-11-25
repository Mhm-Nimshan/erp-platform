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
  CreateCompetencyDto,
  CreateKpiDto,
  ListCatalogDto,
  SetRatingScaleDto,
  UpdateCompetencyDto,
  UpdateKpiDto,
} from './dto/performance.dto';
import { ensureScale, forbidden } from './performance.common';
import { scaleProblem } from './performance.logic';

type CompetencyRow = Prisma.PerfCompetencyGetPayload<object>;
type KpiRow = Prisma.PerfKpiGetPayload<object>;

const competencyView = (c: CompetencyRow) => ({
  id: c.id,
  code: c.code,
  name: c.name,
  description: c.description,
  isActive: c.isActive,
  version: c.version,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

const kpiView = (k: KpiRow) => ({
  id: k.id,
  code: k.code,
  name: k.name,
  unit: k.unit,
  targetType: k.targetType,
  description: k.description,
  isActive: k.isActive,
  version: k.version,
  createdAt: k.createdAt,
  updatedAt: k.updatedAt,
});

/** Rating scale, competency catalogue, and KPI catalogue. */
@Injectable()
export class PerfCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private assertReader(ctx: RequestContext): void {
    if (
      !ctx.permissions.has('performance.view') &&
      !ctx.permissions.has('performance.manage') &&
      !ctx.permissions.has('performance.participate')
    ) {
      throw forbidden();
    }
  }

  // ------------------------------------------------------------------ rating scale

  async getRatingScale(ctx: RequestContext) {
    this.assertReader(ctx);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const levels = await ensureScale(tx, ctx.companyId);
      return {
        levels: levels.map((l) => ({ value: l.value, label: l.label, description: l.description })),
      };
    });
  }

  async setRatingScale(ctx: RequestContext, meta: RequestMetadata, dto: SetRatingScaleDto) {
    const problem = scaleProblem(dto.levels);
    if (problem) throw new BusinessRuleException('INVALID_RATING_SCALE', problem, 422);

    const sorted = [...dto.levels]
      .sort((a, b) => a.value - b.value)
      .map((l) => ({ value: l.value, label: l.label.trim(), description: l.description?.trim() || null }));

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const locked = await tx.perfCycle.findFirst({
        where: { status: { in: ['open', 'closed'] } },
        select: { id: true },
      });
      if (locked) {
        throw new BusinessRuleException(
          'SCALE_IN_USE',
          'The rating scale cannot be changed once a performance cycle has been opened',
          409,
        );
      }

      const before = await tx.perfRatingLevel.findMany({ orderBy: { value: 'asc' } });
      await tx.perfRatingLevel.deleteMany({ where: { companyId: ctx.companyId } });
      await tx.perfRatingLevel.createMany({
        data: sorted.map((l) => ({ companyId: ctx.companyId, value: l.value, label: l.label, description: l.description })),
      });
      const after = await tx.perfRatingLevel.findMany({ orderBy: { value: 'asc' } });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'set_rating_scale',
          entityType: 'rating_scale',
          entityId: ctx.companyId,
          before: { levels: before.map((l) => ({ value: l.value, label: l.label })) },
          after: { levels: after.map((l) => ({ value: l.value, label: l.label })) },
        }),
      );

      return {
        levels: after.map((l) => ({ value: l.value, label: l.label, description: l.description })),
      };
    });
  }

  // ------------------------------------------------------------------ competencies

  async listCompetencies(ctx: RequestContext, q: ListCatalogDto) {
    this.assertReader(ctx);
    const includeInactive = !!q.includeInactive && (ctx.permissions.has('performance.manage') || ctx.permissions.has('performance.view'));
    const where: Prisma.PerfCompetencyWhereInput = {
      ...(includeInactive ? {} : { isActive: true }),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q, mode: 'insensitive' } },
              { name: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.perfCompetency.findMany({
        where,
        orderBy: buildOrderBy(q.sort, ['code', 'name', 'createdAt'], 'code'),
        ...pageArgs(q),
      });
      return toPage(items.map(competencyView), await tx.perfCompetency.count({ where }), q);
    });
  }

  async getCompetency(ctx: RequestContext, id: string) {
    this.assertReader(ctx);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const c = await tx.perfCompetency.findFirst({ where: { id } });
      if (!c) throw notFound('Competency');
      return competencyView(c);
    });
  }

  async createCompetency(ctx: RequestContext, meta: RequestMetadata, dto: CreateCompetencyDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const dup = await tx.perfCompetency.findFirst({ where: { code: dto.code }, select: { id: true } });
      if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `Competency code "${dto.code}" already exists`, 409);

      const c = await tx.perfCompetency.create({
        data: {
          companyId: ctx.companyId,
          code: dto.code,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
        },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'create_competency',
          entityType: 'competency',
          entityId: c.id,
          after: { code: c.code, name: c.name, isActive: c.isActive },
        }),
      );
      return competencyView(c);
    });
  }

  async updateCompetency(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateCompetencyDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.perfCompetency.findFirst({ where: { id } });
      if (!before) throw notFound('Competency');

      const res = await tx.perfCompetency.updateMany({
        where: { id, version: dto.version },
        data: {
          name: dto.name !== undefined ? dto.name.trim() : undefined,
          description: dto.description === undefined ? undefined : dto.description?.trim() || null,
          isActive: dto.isActive,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.perfCompetency.findFirstOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'update_competency',
          entityType: 'competency',
          entityId: id,
          before: { name: before.name, description: before.description, isActive: before.isActive },
          after: { name: after.name, description: after.description, isActive: after.isActive },
        }),
      );
      return competencyView(after);
    });
  }

  // ------------------------------------------------------------------ KPIs

  async listKpis(ctx: RequestContext, q: ListCatalogDto) {
    this.assertReader(ctx);
    const includeInactive = !!q.includeInactive && (ctx.permissions.has('performance.manage') || ctx.permissions.has('performance.view'));
    const where: Prisma.PerfKpiWhereInput = {
      ...(includeInactive ? {} : { isActive: true }),
      ...(q.q
        ? {
            OR: [
              { code: { contains: q.q, mode: 'insensitive' } },
              { name: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.perfKpi.findMany({
        where,
        orderBy: buildOrderBy(q.sort, ['code', 'name', 'targetType', 'createdAt'], 'code'),
        ...pageArgs(q),
      });
      return toPage(items.map(kpiView), await tx.perfKpi.count({ where }), q);
    });
  }

  async getKpi(ctx: RequestContext, id: string) {
    this.assertReader(ctx);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const k = await tx.perfKpi.findFirst({ where: { id } });
      if (!k) throw notFound('KPI');
      return kpiView(k);
    });
  }

  async createKpi(ctx: RequestContext, meta: RequestMetadata, dto: CreateKpiDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const dup = await tx.perfKpi.findFirst({ where: { code: dto.code }, select: { id: true } });
      if (dup) throw new BusinessRuleException('DUPLICATE_CODE', `KPI code "${dto.code}" already exists`, 409);

      const k = await tx.perfKpi.create({
        data: {
          companyId: ctx.companyId,
          code: dto.code,
          name: dto.name.trim(),
          unit: dto.unit.trim(),
          targetType: dto.targetType,
          description: dto.description?.trim() || null,
        },
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'create_kpi',
          entityType: 'kpi',
          entityId: k.id,
          after: { code: k.code, name: k.name, unit: k.unit, targetType: k.targetType, isActive: k.isActive },
        }),
      );
      return kpiView(k);
    });
  }

  async updateKpi(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateKpiDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.perfKpi.findFirst({ where: { id } });
      if (!before) throw notFound('KPI');

      const res = await tx.perfKpi.updateMany({
        where: { id, version: dto.version },
        data: {
          name: dto.name !== undefined ? dto.name.trim() : undefined,
          unit: dto.unit !== undefined ? dto.unit.trim() : undefined,
          targetType: dto.targetType,
          description: dto.description === undefined ? undefined : dto.description?.trim() || null,
          isActive: dto.isActive,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.perfKpi.findFirstOrThrow({ where: { id } });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'update_kpi',
          entityType: 'kpi',
          entityId: id,
          before: { name: before.name, unit: before.unit, targetType: before.targetType, isActive: before.isActive },
          after: { name: after.name, unit: after.unit, targetType: after.targetType, isActive: after.isActive },
        }),
      );
      return kpiView(after);
    });
  }
}
