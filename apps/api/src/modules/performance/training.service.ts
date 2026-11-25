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
import { SequencesService } from '../sequences/sequences.service';
import { CreateTrainingDto, ListTrainingDto, UpdateTrainingDto } from './dto/performance.dto';
import {
  D,
  forbidden,
  fullName,
  inBranchScope,
  invalid,
  iso,
  LIVE,
  NO_ID,
  ownEmployee,
  parseDate,
  Tx,
} from './performance.common';

const trainingInclude = {
  employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, branchId: true, status: true } },
} satisfies Prisma.TrainingRecordInclude;

type TrainingRow = Prisma.TrainingRecordGetPayload<{ include: typeof trainingInclude }>;

const trainingView = (r: TrainingRow) => ({
  id: r.id,
  recordNo: r.recordNo,
  employee: { id: r.employee.id, employeeNo: r.employee.employeeNo, fullName: fullName(r.employee) },
  course: r.course,
  provider: r.provider,
  startDate: iso(r.startDate),
  endDate: iso(r.endDate),
  status: r.status,
  hours: r.hours !== null ? r.hours.toFixed(2) : null,
  notes: r.notes,
  source: r.source,
  version: r.version,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
});

/** Employee training records (`TRN-00001`), supporting HR-managed and self-reported entries. */
@Injectable()
export class TrainingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly sequences: SequencesService,
  ) {}

  private async actorContext(tx: Tx, ctx: RequestContext) {
    const canViewHr = ctx.permissions.has('training.view');
    const canManageHr = ctx.permissions.has('training.manage');
    const canSelf = ctx.permissions.has('ess.access') || ctx.permissions.has('performance.participate');
    if (!canViewHr && !canManageHr && !canSelf) throw forbidden();
    const own = await ownEmployee(tx, ctx);
    const reportIds =
      own && ctx.permissions.has('performance.participate') ? await this.employees.directReportIds(tx, own.id) : [];
    return { canViewHr, canManageHr, canSelf, own, reportIds };
  }

  private validateSchedule(startDate: Date, endDate: Date | null, status: string): void {
    if (endDate && endDate < startDate) {
      throw invalid('endDate', 'must be on or after startDate');
    }
    if (status === 'completed' && !endDate) {
      throw new BusinessRuleException('END_DATE_REQUIRED', 'A completed training record requires an endDate', 422);
    }
  }

  // ------------------------------------------------------------------ queries

  async list(ctx: RequestContext, q: ListTrainingDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const hr = actor.canViewHr || actor.canManageHr;

      const scopeFilter: Prisma.TrainingRecordWhereInput = hr
        ? ctx.branchIds
          ? { employee: { branchId: { in: [...ctx.branchIds] } } }
          : {}
        : { employeeId: { in: actor.own ? [actor.own.id, ...actor.reportIds] : [NO_ID] } };

      const where: Prisma.TrainingRecordWhereInput = {
        AND: [
          scopeFilter,
          {
            ...(q.employeeId ? { employeeId: q.employeeId } : {}),
            ...(q.status ? { status: q.status } : {}),
            ...(q.q
              ? {
                  OR: [
                    { course: { contains: q.q, mode: 'insensitive' } },
                    { provider: { contains: q.q, mode: 'insensitive' } },
                    { recordNo: { contains: q.q, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
        ],
      };

      const items = await tx.trainingRecord.findMany({
        where,
        include: trainingInclude,
        orderBy: buildOrderBy(q.sort, ['startDate', 'endDate', 'course', 'status', 'recordNo', 'createdAt'], '-startDate'),
        ...pageArgs(q),
      });
      return toPage(items.map(trainingView), await tx.trainingRecord.count({ where }), q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const r = await tx.trainingRecord.findFirst({ where: { id }, include: trainingInclude });
      if (!r) throw notFound('Training record');

      const hr = (actor.canViewHr || actor.canManageHr) && inBranchScope(ctx, r.employee.branchId);
      const ownOrReport =
        actor.canSelf && ((actor.own && r.employeeId === actor.own.id) || actor.reportIds.includes(r.employeeId));
      if (!hr && !ownOrReport) throw notFound('Training record');
      return trainingView(r);
    });
  }

  // ------------------------------------------------------------------ create & update

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateTrainingDto) {
    const startDate = parseDate(dto.startDate, 'startDate');
    const endDate = dto.endDate ? parseDate(dto.endDate, 'endDate') : null;
    const status = dto.status ?? 'planned';
    this.validateSchedule(startDate, endDate, status);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      let employeeId: string;
      let source: 'hr' | 'self';

      if (!dto.employeeId) {
        if (!actor.canSelf && !actor.canManageHr) throw forbidden();
        if (!actor.own) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
        employeeId = actor.own.id;
        source = 'self';
      } else if (actor.canManageHr) {
        const emp = await tx.employee.findFirst({ where: { id: dto.employeeId }, select: { id: true, branchId: true } });
        if (!emp || !inBranchScope(ctx, emp.branchId)) throw notFound('Employee');
        employeeId = emp.id;
        source = 'hr';
      } else if (actor.canSelf && actor.own && dto.employeeId === actor.own.id) {
        employeeId = actor.own.id;
        source = 'self';
      } else {
        throw forbidden('Only HR can record training for another employee');
      }

      const emp = await tx.employee.findFirst({ where: { id: employeeId }, select: { id: true, status: true } });
      if (!emp) throw notFound('Employee');
      if (!LIVE.includes(emp.status)) {
        throw new BusinessRuleException('EMPLOYEE_INACTIVE', 'Training cannot be recorded for an inactive employee', 422);
      }

      const { formatted } = await this.sequences.next(tx, ctx.companyId, 'training_record');
      const created = await tx.trainingRecord.create({
        data: {
          companyId: ctx.companyId,
          recordNo: formatted,
          employeeId: emp.id,
          course: dto.course.trim(),
          provider: dto.provider?.trim() || null,
          startDate,
          endDate,
          status,
          hours: dto.hours !== undefined ? D(dto.hours) : null,
          notes: dto.notes?.trim() || null,
          source,
          createdBy: ctx.userId,
        },
        include: trainingInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'create_training',
          entityType: 'training_record',
          entityId: created.id,
          after: {
            recordNo: created.recordNo,
            employeeId: created.employeeId,
            course: created.course,
            status: created.status,
            source: created.source,
          },
        }),
      );

      return trainingView(created);
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateTrainingDto) {
    const newStart = dto.startDate !== undefined ? parseDate(dto.startDate, 'startDate') : undefined;
    const newEnd =
      dto.endDate === undefined ? undefined : dto.endDate === null ? null : parseDate(dto.endDate, 'endDate');

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const actor = await this.actorContext(tx, ctx);
      const before = await tx.trainingRecord.findFirst({ where: { id }, include: trainingInclude });
      if (!before) throw notFound('Training record');

      const hrAllowed = actor.canManageHr && inBranchScope(ctx, before.employee.branchId);
      const isOwn = actor.own !== null && before.employeeId === actor.own.id && actor.canSelf;
      if (!hrAllowed) {
        if (!isOwn) throw notFound('Training record');
        if (before.source !== 'self') {
          throw forbidden('HR-recorded training records can only be edited by HR');
        }
      }

      const startDate = newStart ?? before.startDate;
      const endDate = newEnd !== undefined ? newEnd : before.endDate;
      const status = dto.status ?? before.status;
      this.validateSchedule(startDate, endDate, status);

      const res = await tx.trainingRecord.updateMany({
        where: { id, version: dto.version },
        data: {
          course: dto.course !== undefined ? dto.course.trim() : undefined,
          provider: dto.provider === undefined ? undefined : dto.provider?.trim() || null,
          startDate: newStart,
          endDate: newEnd,
          status: dto.status,
          hours: dto.hours === undefined ? undefined : dto.hours === null ? null : D(dto.hours),
          notes: dto.notes === undefined ? undefined : dto.notes?.trim() || null,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw versionMismatch();

      const after = await tx.trainingRecord.findFirstOrThrow({ where: { id }, include: trainingInclude });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'performance',
          action: 'update_training',
          entityType: 'training_record',
          entityId: id,
          before: { course: before.course, status: before.status, endDate: iso(before.endDate) },
          after: { course: after.course, status: after.status, endDate: iso(after.endDate) },
        }),
      );

      return trainingView(after);
    });
  }
}
