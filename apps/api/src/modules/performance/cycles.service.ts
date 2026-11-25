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
import {
  CloseCycleDto,
  CreateCycleDto,
  CycleCompetencyDto,
  CycleScopeDto,
  ListCyclesDto,
  UpdateCycleDto,
} from './dto/performance.dto';
import { D, ensureScale, forbidden, iso, LIVE, parseDate, Tx } from './performance.common';
import { APPRAISAL_STATUSES, weightsFit } from './performance.logic';

const cycleInclude = {
  competencies: {
    include: { competency: { select: { id: true, code: true, name: true, isActive: true } } },
    orderBy: { competency: { code: 'asc' } },
  },
  _count: { select: { appraisals: true } },
} satisfies Prisma.PerfCycleInclude;

type CycleRow = Prisma.PerfCycleGetPayload<{ include: typeof cycleInclude }>;

interface StoredScope {
  departmentIds?: string[];
  branchIds?: string[];
  employmentTypes?: string[];
  employeeIds?: string[];
}

const normalizeScope = (s?: CycleScopeDto | null): StoredScope => {
  if (!s) return {};
  const out: StoredScope = {};
  if (s.departmentIds?.length) out.departmentIds = [...s.departmentIds];
  if (s.branchIds?.length) out.branchIds = [...s.branchIds];
  if (s.employmentTypes?.length) out.employmentTypes = [...s.employmentTypes];
  if (s.employeeIds?.length) out.employeeIds = [...s.employeeIds];
  return out;
};

const cycleView = (c: CycleRow) => ({
  id: c.id,
  name: c.name,
  periodStart: iso(c.periodStart),
  periodEnd: iso(c.periodEnd),
  status: c.status,
  selfDueDate: iso(c.selfDueDate),
  managerDueDate: iso(c.managerDueDate),
  goalsShare: c.goalsShare.toFixed(2),
  scope: (c.scope ?? {}) as StoredScope,
  competencies: c.competencies.map((cc) => ({
    competencyId: cc.competencyId,
    code: cc.competency.code,
    name: cc.competency.name,
    weight: cc.weight.toFixed(2),
  })),
  appraisalsCount: c._count.appraisals,
  openedAt: c.openedAt,
  closedAt: c.closedAt,
  version: c.version,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

/** Performance review cycles (draft -> open -> closed) and cycle summary reports. */
@Injectable()
export class PerfCyclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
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

  private assertScopeBranchAccess(ctx: RequestContext, scope: StoredScope): void {
    if (!ctx.branchIds) return;
    if (scope.branchIds?.some((b) => !ctx.branchIds!.includes(b))) {
      throw forbidden('One or more branches in the cycle scope are outside your access');
    }
  }

  private async assertCompetencies(tx: Tx, items: readonly CycleCompetencyDto[]): Promise<void> {
    const ids = items.map((i) => i.competencyId);
    if (new Set(ids).size !== ids.length) {
      throw new BusinessRuleException('DUPLICATE_COMPETENCY', 'A competency cannot be attached to a cycle twice', 422);
    }
    if (!weightsFit(items.map((i) => i.weight), 0)) {
      throw new BusinessRuleException('WEIGHT_LIMIT_EXCEEDED', 'Cycle competency weights cannot exceed 100%', 422);
    }
    if (ids.length === 0) return;
    const found = await tx.perfCompetency.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true },
    });
    if (found.length !== ids.length) {
      throw new BusinessRuleException('COMPETENCY_NOT_FOUND', 'One or more competencies were not found or are inactive', 422);
    }
  }

  private validateDates(
    periodStart: Date,
    periodEnd: Date,
    selfDueDate: Date | null,
    managerDueDate: Date | null,
  ): void {
    if (periodEnd < periodStart) {
      throw new BusinessRuleException('INVALID_PERIOD', 'periodEnd must be on or after periodStart', 422);
    }
    if (selfDueDate && managerDueDate && managerDueDate < selfDueDate) {
      throw new BusinessRuleException('INVALID_DUE_DATES', 'managerDueDate must be on or after selfDueDate', 422);
    }
  }

  // ------------------------------------------------------------------ queries

  async list(ctx: RequestContext, q: ListCyclesDto) {
    this.assertReader(ctx);
    const hr = ctx.permissions.has('performance.view') || ctx.permissions.has('performance.manage');
    const where: Prisma.PerfCycleWhereInput = {
      ...(q.status ? { status: q.status } : hr ? {} : { status: { in: ['open', 'closed'] } }),
      ...(!hr && q.status === 'draft' ? { status: '__none__' } : {}),
      ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const items = await tx.perfCycle.findMany({
        where,
        include: cycleInclude,
        orderBy: buildOrderBy(q.sort, ['name', 'periodStart', 'periodEnd', 'status', 'createdAt'], '-periodStart'),
        ...pageArgs(q),
      });
      return toPage(items.map(cycleView), await tx.perfCycle.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    this.assertReader(ctx);
    const hr = ctx.permissions.has('performance.view') || ctx.permissions.has('performance.manage');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const c = await tx.perfCycle.findFirst({ where: { id }, include: cycleInclude });
      if (!c || (!hr && c.status === 'draft')) throw notFound('Cycle');
      return cycleView(c);
    });
  }

  // ------------------------------------------------------------------ CRUD

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateCycleDto) {
    const periodStart = parseDate(dto.periodStart, 'periodStart');
    const periodEnd = parseDate(dto.periodEnd, 'periodEnd');
    const selfDueDate = dto.selfDueDate ? parseDate(dto.selfDueDate, 'selfDueDate') : null;
    const managerDueDate = dto.managerDueDate ? parseDate(dto.managerDueDate, 'managerDueDate') : null;
    this.validateDates(periodStart, periodEnd, selfDueDate, managerDueDate);

    const scope = normalizeScope(dto.scope);
    this.assertScopeBranchAccess(ctx, scope);
    const name = dto.name.trim();
    const competencies = dto.competencies ?? [];

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const dup = await tx.perfCycle.findFirst({ where: { name }, select: { id: true } });
      if (dup) throw new BusinessRuleException('DUPLICATE_CYCLE_NAME', `A cycle named "${name}" already exists`, 409);

      await this.assertCompetencies(tx, competencies);

      const created = await tx.perfCycle.create({
        data: {
          companyId: ctx.companyId,
          name,
          periodStart,
          periodEnd,
          selfDueDate,
          managerDueDate,
          goalsShare: D(dto.goalsShare ?? 70),
          scope: scope as Prisma.InputJsonValue,
          createdBy: ctx.userId,
          competencies: competencies.length
            ? {
                create: competencies.map((c) => ({
                  companyId: ctx.companyId,
                  competencyId: c.competencyId,
                  weight: D(c.weight),
                })),
              }
            : undefined,
        },
        include: cycleInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'create_cycle',
          entityType: 'cycle',
          entityId: created.id,
          after: {
            name: created.name,
            periodStart: iso(created.periodStart),
            periodEnd: iso(created.periodEnd),
            goalsShare: created.goalsShare.toFixed(2),
            competencyCount: created.competencies.length,
          },
        }),
      );

      return cycleView(created);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateCycleDto) {
    const newStart = dto.periodStart !== undefined ? parseDate(dto.periodStart, 'periodStart') : undefined;
    const newEnd = dto.periodEnd !== undefined ? parseDate(dto.periodEnd, 'periodEnd') : undefined;
    const newSelfDue =
      dto.selfDueDate === undefined ? undefined : dto.selfDueDate === null ? null : parseDate(dto.selfDueDate, 'selfDueDate');
    const newMgrDue =
      dto.managerDueDate === undefined ? undefined : dto.managerDueDate === null ? null : parseDate(dto.managerDueDate, 'managerDueDate');
    const newScope = dto.scope !== undefined ? normalizeScope(dto.scope) : undefined;
    if (newScope) this.assertScopeBranchAccess(ctx, newScope);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const before = await tx.perfCycle.findFirst({ where: { id }, include: cycleInclude });
      if (!before) throw notFound('Cycle');
      if (before.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', 'Only draft cycles can be edited', 409);
      }

      const periodStart = newStart ?? before.periodStart;
      const periodEnd = newEnd ?? before.periodEnd;
      const selfDueDate = newSelfDue !== undefined ? newSelfDue : before.selfDueDate;
      const managerDueDate = newMgrDue !== undefined ? newMgrDue : before.managerDueDate;
      this.validateDates(periodStart, periodEnd, selfDueDate, managerDueDate);

      const name = dto.name !== undefined ? dto.name.trim() : undefined;
      if (name && name !== before.name) {
        const dup = await tx.perfCycle.findFirst({ where: { name, NOT: { id } }, select: { id: true } });
        if (dup) throw new BusinessRuleException('DUPLICATE_CYCLE_NAME', `A cycle named "${name}" already exists`, 409);
      }

      if (dto.competencies !== undefined) {
        await this.assertCompetencies(tx, dto.competencies);
      }

      const res = await tx.perfCycle.updateMany({
        where: { id, version: dto.version, status: 'draft' },
        data: {
          name,
          periodStart: newStart,
          periodEnd: newEnd,
          selfDueDate: newSelfDue,
          managerDueDate: newMgrDue,
          goalsShare: dto.goalsShare !== undefined ? D(dto.goalsShare) : undefined,
          scope: newScope !== undefined ? (newScope as Prisma.InputJsonValue) : undefined,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      if (dto.competencies !== undefined) {
        await tx.perfCycleCompetency.deleteMany({ where: { cycleId: id } });
        if (dto.competencies.length > 0) {
          await tx.perfCycleCompetency.createMany({
            data: dto.competencies.map((c) => ({
              companyId: ctx.companyId,
              cycleId: id,
              competencyId: c.competencyId,
              weight: D(c.weight),
            })),
          });
        }
      }

      const after = await tx.perfCycle.findFirstOrThrow({ where: { id }, include: cycleInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'update_cycle',
          entityType: 'cycle',
          entityId: id,
          before: { name: before.name, goalsShare: before.goalsShare.toFixed(2), competencyCount: before.competencies.length },
          after: { name: after.name, goalsShare: after.goalsShare.toFixed(2), competencyCount: after.competencies.length },
        }),
      );
      return cycleView(after);
    });
  }

  // ------------------------------------------------------------------ open & close

  async open(ctx: RequestContext, meta: RequestMetadata, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      // Lock the cycle row so simultaneous open requests cannot race.
      await tx.$queryRaw`SELECT id FROM performance_cycles WHERE id = ${id}::uuid FOR UPDATE`;
      const cycle = await tx.perfCycle.findFirst({ where: { id }, include: cycleInclude });
      if (!cycle) throw notFound('Cycle');
      if (cycle.status !== 'draft') {
        throw new BusinessRuleException('INVALID_STATE', 'Only a draft cycle can be opened', 409);
      }

      const scope = (cycle.scope ?? {}) as StoredScope;
      this.assertScopeBranchAccess(ctx, scope);

      // Ensure the company's rating scale is seeded before any appraisal starts.
      await ensureScale(tx, ctx.companyId);

      // Determine effective branch filter when caller is branch-limited.
      const effectiveBranches = ctx.branchIds
        ? scope.branchIds?.length
          ? scope.branchIds.filter((b) => ctx.branchIds!.includes(b))
          : [...ctx.branchIds]
        : scope.branchIds;

      const empWhere: Prisma.EmployeeWhereInput = {
        companyId: ctx.companyId,
        status: { in: LIVE },
        ...(scope.departmentIds?.length ? { departmentId: { in: scope.departmentIds } } : {}),
        ...(effectiveBranches?.length ? { branchId: { in: effectiveBranches } } : {}),
        ...(scope.employmentTypes?.length ? { employmentType: { in: scope.employmentTypes } } : {}),
        ...(scope.employeeIds?.length ? { id: { in: scope.employeeIds } } : {}),
      };

      const employees = await tx.employee.findMany({
        where: empWhere,
        select: { id: true },
        orderBy: { employeeNo: 'asc' },
      });

      if (employees.length === 0) {
        throw new BusinessRuleException('NO_ELIGIBLE_EMPLOYEES', 'No active employees match the cycle scope', 422);
      }

      for (const emp of employees) {
        const { formatted } = await this.sequences.next(tx, ctx.companyId, 'appraisal');
        const appraisal = await tx.perfAppraisal.create({
          data: {
            companyId: ctx.companyId,
            appraisalNo: formatted,
            cycleId: cycle.id,
            employeeId: emp.id,
            status: 'draft',
          },
          select: { id: true },
        });
        await tx.perfAppraisalHistory.create({
          data: {
            companyId: ctx.companyId,
            appraisalId: appraisal.id,
            fromStatus: null,
            toStatus: 'draft',
            actorUserId: ctx.userId,
            note: 'Cycle opened',
          },
        });
      }

      await tx.perfCycle.update({
        where: { id },
        data: { status: 'open', openedAt: new Date(), version: { increment: 1 } },
      });

      const after = await tx.perfCycle.findFirstOrThrow({ where: { id }, include: cycleInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'open_cycle',
          entityType: 'cycle',
          entityId: id,
          before: { status: 'draft' },
          after: { status: 'open', appraisalsCreated: employees.length },
        }),
      );

      return { ...cycleView(after), appraisalsCreated: employees.length };
    });
  }

  async close(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CloseCycleDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM performance_cycles WHERE id = ${id}::uuid FOR UPDATE`;
      const cycle = await tx.perfCycle.findFirst({ where: { id } });
      if (!cycle) throw notFound('Cycle');
      if (cycle.status !== 'open') {
        throw new BusinessRuleException('INVALID_STATE', 'Only an open cycle can be closed', 409);
      }

      const unfinalized = await tx.perfAppraisal.count({
        where: { cycleId: id, status: { notIn: ['finalized', 'acknowledged'] } },
      });
      if (unfinalized > 0 && !dto.force) {
        throw new BusinessRuleException(
          'UNFINALIZED_APPRAISALS',
          `${unfinalized} appraisal(s) are not finalised yet; finalise them or pass force=true`,
          409,
        );
      }

      await tx.perfCycle.update({
        where: { id },
        data: { status: 'closed', closedAt: new Date(), version: { increment: 1 } },
      });

      const after = await tx.perfCycle.findFirstOrThrow({ where: { id }, include: cycleInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'close_cycle',
          entityType: 'cycle',
          entityId: id,
          before: { status: 'open' },
          after: { status: 'closed', forced: !!dto.force, unfinalizedCount: unfinalized },
        }),
      );

      return { ...cycleView(after), unfinalizedCount: unfinalized };
    });
  }

  // ------------------------------------------------------------------ report

  async cycleReport(ctx: RequestContext, cycleId: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const cycle = await tx.perfCycle.findFirst({ where: { id: cycleId } });
      if (!cycle) throw notFound('Cycle');

      const scale = await ensureScale(tx, ctx.companyId);
      const appraisals = await tx.perfAppraisal.findMany({
        where: {
          cycleId,
          ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}),
        },
        select: { status: true, finalScore: true, finalRatingValue: true },
      });

      const byStatus: Record<string, number> = Object.fromEntries(APPRAISAL_STATUSES.map((s) => [s, 0]));
      const distMap = new Map<number, number>(scale.map((l) => [l.value, 0]));
      let scoreSum = D(0);
      let finalizedCount = 0;
      let acknowledgedCount = 0;

      for (const a of appraisals) {
        byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
        if (a.status === 'finalized' || a.status === 'acknowledged') {
          finalizedCount++;
          if (a.status === 'acknowledged') acknowledgedCount++;
          if (a.finalScore !== null) scoreSum = scoreSum.plus(a.finalScore);
          if (a.finalRatingValue !== null) {
            distMap.set(a.finalRatingValue, (distMap.get(a.finalRatingValue) ?? 0) + 1);
          }
        }
      }

      const total = appraisals.length;
      const completionRate =
        total === 0
          ? '0.00'
          : D(finalizedCount).times(100).div(total).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
      const averageFinalScore =
        finalizedCount === 0
          ? null
          : scoreSum.div(finalizedCount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);

      return {
        cycle: {
          id: cycle.id,
          name: cycle.name,
          status: cycle.status,
          periodStart: iso(cycle.periodStart),
          periodEnd: iso(cycle.periodEnd),
          goalsShare: cycle.goalsShare.toFixed(2),
        },
        total,
        finalizedCount,
        acknowledgedCount,
        completionRate,
        averageFinalScore,
        byStatus,
        ratingDistribution: scale.map((l) => ({
          value: l.value,
          label: l.label,
          count: distMap.get(l.value) ?? 0,
        })),
      };
    });
  }
}
