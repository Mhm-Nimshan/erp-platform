import { Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { EmployeesService } from '../employees/employees.service';
import { notFound, versionMismatch } from '../rbac/guards';
import {
  CancelGoalDto,
  CreateGoalDto,
  GoalProgressDto,
  ListGoalsDto,
  UpdateGoalDto,
} from './dto/performance.dto';
import {
  D,
  forbidden,
  fullName,
  inBranchScope,
  iso,
  LIVE,
  lockEmployee,
  NO_ID,
  ownEmployee,
  parseDate,
  Tx,
} from './performance.common';
import { weightsFit } from './performance.logic';

const goalInclude = {
  employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true, status: true } },
  cycle: { select: { id: true, name: true, status: true } },
  kpi: { select: { id: true, code: true, name: true, unit: true, targetType: true } },
} satisfies Prisma.PerfGoalInclude;

type GoalRow = Prisma.PerfGoalGetPayload<{ include: typeof goalInclude }>;

const goalView = (g: GoalRow) => ({
  id: g.id,
  cycle: { id: g.cycle.id, name: g.cycle.name, status: g.cycle.status },
  employee: { id: g.employee.id, employeeNo: g.employee.employeeNo, fullName: fullName(g.employee) },
  title: g.title,
  description: g.description,
  weight: g.weight.toFixed(2),
  targetValue: g.targetValue ? g.targetValue.toFixed(4) : null,
  dueDate: iso(g.dueDate),
  progressPercent: g.progressPercent.toFixed(2),
  status: g.status,
  kpi: g.kpi ? { id: g.kpi.id, code: g.kpi.code, name: g.kpi.name, unit: g.kpi.unit, targetType: g.kpi.targetType } : null,
  version: g.version,
  createdAt: g.createdAt,
  updatedAt: g.updatedAt,
});

/** Employee performance goals per cycle, with race-proof 100% active weight cap. */
@Injectable()
export class PerfGoalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
  ) {}

  private async actorContext(tx: Tx, ctx: RequestContext) {
    const canViewHr = ctx.permissions.has('performance.view');
    const canManageHr = ctx.permissions.has('performance.manage');
    const canParticipate = ctx.permissions.has('performance.participate');
    if (!canViewHr && !canManageHr && !canParticipate) throw forbidden();
    const own = await ownEmployee(tx, ctx);
    const reportIds = own && canParticipate ? await this.employees.directReportIds(tx, own.id) : [];
    return { canViewHr, canManageHr, canParticipate, own, reportIds };
  }

  private canAccessGoal(
    ctx: RequestContext,
    actor: Awaited<ReturnType<PerfGoalsService['actorContext']>>,
    goal: { employeeId: string; employee: { branchId: string } },
    forWrite: boolean,
  ): boolean {
    if (actor.own && actor.own.id === goal.employeeId && (actor.canParticipate || actor.canManageHr)) return true;
    if (actor.canParticipate && actor.reportIds.includes(goal.employeeId)) return true;
    if (forWrite) return actor.canManageHr && inBranchScope(ctx, goal.employee.branchId);
    return (actor.canViewHr || actor.canManageHr) && inBranchScope(ctx, goal.employee.branchId);
  }

  private async assertAppraisalMutable(tx: Tx, cycleId: string, employeeId: string): Promise<void> {
    const appraisal = await tx.perfAppraisal.findUnique({
      where: { cycleId_employeeId: { cycleId, employeeId } },
      select: { status: true },
    });
    if (appraisal && (appraisal.status === 'finalized' || appraisal.status === 'acknowledged')) {
      throw new BusinessRuleException('APPRAISAL_LOCKED', 'Goals cannot be changed once the appraisal is finalised', 409);
    }
  }

  // ------------------------------------------------------------------ queries

  async list(ctx: RequestContext, q: ListGoalsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const hr = actor.canViewHr || actor.canManageHr;

      const scopeFilter: Prisma.PerfGoalWhereInput = hr
        ? ctx.branchIds
          ? { employee: { branchId: { in: [...ctx.branchIds] } } }
          : {}
        : { employeeId: { in: actor.own ? [actor.own.id, ...actor.reportIds] : [NO_ID] } };

      const where: Prisma.PerfGoalWhereInput = {
        AND: [
          scopeFilter,
          {
            ...(q.cycleId ? { cycleId: q.cycleId } : {}),
            ...(q.employeeId ? { employeeId: q.employeeId } : {}),
            ...(q.status ? { status: q.status } : {}),
            ...(q.q ? { title: { contains: q.q, mode: 'insensitive' } } : {}),
          },
        ],
      };

      const items = await tx.perfGoal.findMany({
        where,
        include: goalInclude,
        orderBy: buildOrderBy(q.sort, ['dueDate', 'weight', 'progressPercent', 'status', 'title', 'createdAt'], 'dueDate'),
        ...pageArgs(q),
      });
      return toPage(items.map(goalView), await tx.perfGoal.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const g = await tx.perfGoal.findFirst({ where: { id }, include: goalInclude });
      if (!g || !this.canAccessGoal(ctx, actor, g, false)) throw notFound('Goal');
      return goalView(g);
    });
  }

  // ------------------------------------------------------------------ create

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateGoalDto) {
    const dueDate = parseDate(dto.dueDate, 'dueDate');
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      if (!actor.canParticipate && !actor.canManageHr) throw forbidden();

      let targetEmployeeId: string;
      if (!dto.employeeId || dto.employeeId === actor.own?.id) {
        if (!actor.own) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
        targetEmployeeId = actor.own.id;
      } else {
        const emp = await tx.employee.findFirst({ where: { id: dto.employeeId }, select: { id: true, branchId: true } });
        if (!emp) throw notFound('Employee');
        const isReport = actor.canParticipate && actor.reportIds.includes(emp.id);
        const isHrAllowed = actor.canManageHr && inBranchScope(ctx, emp.branchId);
        if (!isReport && !isHrAllowed) {
          if (actor.canManageHr) throw notFound('Employee'); // outside branch scope
          throw forbidden('You can only create goals for yourself or your direct reports');
        }
        targetEmployeeId = emp.id;
      }

      const emp = await tx.employee.findFirst({ where: { id: targetEmployeeId }, select: { id: true, status: true } });
      if (!emp) throw notFound('Employee');
      if (!LIVE.includes(emp.status)) {
        throw new BusinessRuleException('EMPLOYEE_INACTIVE', 'Goals cannot be created for an inactive employee', 422);
      }

      const cycle = await tx.perfCycle.findFirst({ where: { id: dto.cycleId }, select: { id: true, status: true } });
      if (!cycle) throw notFound('Cycle');
      if (cycle.status === 'closed') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Goals cannot be added to a closed cycle', 409);
      }

      await this.assertAppraisalMutable(tx, cycle.id, emp.id);

      if (dto.kpiId) {
        const kpi = await tx.perfKpi.findFirst({ where: { id: dto.kpiId, isActive: true }, select: { id: true } });
        if (!kpi) throw new BusinessRuleException('KPI_NOT_FOUND', 'KPI not found or inactive', 422);
      }

      // Serialise concurrent goal weight additions for this employee.
      await lockEmployee(tx, emp.id);
      const active = await tx.perfGoal.findMany({
        where: { cycleId: cycle.id, employeeId: emp.id, status: { not: 'cancelled' } },
        select: { weight: true },
      });
      if (!weightsFit(active.map((g) => g.weight), dto.weight)) {
        throw new BusinessRuleException(
          'WEIGHT_LIMIT_EXCEEDED',
          'Total weight of active goals for an employee in a cycle cannot exceed 100%',
          422,
        );
      }

      const created = await tx.perfGoal.create({
        data: {
          companyId: ctx.companyId,
          cycleId: cycle.id,
          employeeId: emp.id,
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          weight: D(dto.weight),
          targetValue: dto.targetValue !== undefined ? D(dto.targetValue) : null,
          dueDate,
          kpiId: dto.kpiId ?? null,
          createdBy: ctx.userId,
        },
        include: goalInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'create_goal',
          entityType: 'goal',
          entityId: created.id,
          after: {
            cycleId: created.cycleId,
            employeeId: created.employeeId,
            title: created.title,
            weight: created.weight.toFixed(2),
            dueDate: iso(created.dueDate),
          },
        }),
      );

      return goalView(created);
    });
  }

  // ------------------------------------------------------------------ update

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateGoalDto) {
    const dueDate = dto.dueDate !== undefined ? parseDate(dto.dueDate, 'dueDate') : undefined;
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const before = await tx.perfGoal.findFirst({ where: { id }, include: goalInclude });
      if (!before || !this.canAccessGoal(ctx, actor, before, true)) throw notFound('Goal');

      if (before.status === 'cancelled') {
        throw new BusinessRuleException('INVALID_STATE', 'Cancelled goals cannot be edited', 409);
      }
      if (before.cycle.status === 'closed') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Goals in a closed cycle cannot be edited', 409);
      }
      await this.assertAppraisalMutable(tx, before.cycleId, before.employeeId);

      if (dto.kpiId) {
        const kpi = await tx.perfKpi.findFirst({ where: { id: dto.kpiId, isActive: true }, select: { id: true } });
        if (!kpi) throw new BusinessRuleException('KPI_NOT_FOUND', 'KPI not found or inactive', 422);
      }

      if (dto.weight !== undefined) {
        await lockEmployee(tx, before.employeeId);
        const others = await tx.perfGoal.findMany({
          where: { cycleId: before.cycleId, employeeId: before.employeeId, status: { not: 'cancelled' }, NOT: { id } },
          select: { weight: true },
        });
        if (!weightsFit(others.map((g) => g.weight), dto.weight)) {
          throw new BusinessRuleException(
            'WEIGHT_LIMIT_EXCEEDED',
            'Total weight of active goals for an employee in a cycle cannot exceed 100%',
            422,
          );
        }
      }

      const res = await tx.perfGoal.updateMany({
        where: { id, version: dto.version },
        data: {
          title: dto.title !== undefined ? dto.title.trim() : undefined,
          description: dto.description === undefined ? undefined : dto.description?.trim() || null,
          weight: dto.weight !== undefined ? D(dto.weight) : undefined,
          targetValue: dto.targetValue === undefined ? undefined : dto.targetValue === null ? null : D(dto.targetValue),
          dueDate,
          kpiId: dto.kpiId,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.perfGoal.findFirstOrThrow({ where: { id }, include: goalInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'update_goal',
          entityType: 'goal',
          entityId: id,
          before: { title: before.title, weight: before.weight.toFixed(2), dueDate: iso(before.dueDate) },
          after: { title: after.title, weight: after.weight.toFixed(2), dueDate: iso(after.dueDate) },
        }),
      );
      return goalView(after);
    });
  }

  // ------------------------------------------------------------------ progress & cancel

  async updateProgress(ctx: RequestContext, meta: RequestMetadata, id: string, dto: GoalProgressDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const before = await tx.perfGoal.findFirst({ where: { id }, include: goalInclude });
      if (!before || !this.canAccessGoal(ctx, actor, before, true)) throw notFound('Goal');

      if (before.status === 'cancelled') {
        throw new BusinessRuleException('INVALID_STATE', 'Progress cannot be updated on a cancelled goal', 409);
      }
      if (before.cycle.status === 'closed') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Goals in a closed cycle cannot be updated', 409);
      }

      const nextStatus =
        dto.status ?? (dto.progressPercent === 0 ? 'not_started' : dto.progressPercent === 100 ? 'achieved' : 'in_progress');

      const res = await tx.perfGoal.updateMany({
        where: { id, version: dto.version },
        data: {
          progressPercent: D(dto.progressPercent),
          status: nextStatus,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.perfGoal.findFirstOrThrow({ where: { id }, include: goalInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'update_goal_progress',
          entityType: 'goal',
          entityId: id,
          before: { progressPercent: before.progressPercent.toFixed(2), status: before.status },
          after: { progressPercent: after.progressPercent.toFixed(2), status: after.status },
        }),
      );
      return goalView(after);
    });
  }

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CancelGoalDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const before = await tx.perfGoal.findFirst({ where: { id }, include: goalInclude });
      if (!before || !this.canAccessGoal(ctx, actor, before, true)) throw notFound('Goal');

      if (before.status === 'cancelled') {
        throw new BusinessRuleException('INVALID_STATE', 'Goal is already cancelled', 409);
      }
      if (before.cycle.status === 'closed') {
        throw new BusinessRuleException('CYCLE_CLOSED', 'Goals in a closed cycle cannot be cancelled', 409);
      }
      await this.assertAppraisalMutable(tx, before.cycleId, before.employeeId);

      const res = await tx.perfGoal.updateMany({
        where: { id, version: dto.version },
        data: { status: 'cancelled', version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.perfGoal.findFirstOrThrow({ where: { id }, include: goalInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'cancel_goal',
          entityType: 'goal',
          entityId: id,
          before: { status: before.status, weight: before.weight.toFixed(2) },
          after: { status: 'cancelled' },
        }),
      );
      return goalView(after);
    });
  }
}
