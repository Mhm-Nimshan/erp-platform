import { ForbiddenException, Injectable } from '@nestjs/common';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { OutboxService } from '../outbox/outbox.service';
import { notFound, versionMismatch } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { WorkflowOutcome } from '../workflows/workflow.registry';
import { WorkflowsService } from '../workflows/workflows.service';
import {
  CancelTimesheetDto,
  CreateTimesheetDto,
  ListTimesheetsDto,
  RejectTimesheetDto,
  ReverseTimesheetDto,
  SubmitTimesheetDto,
  TimeEntryInputDto,
  UpdateTimesheetDto,
} from './dto/timesheets.dto';
import {
  addDaysIso,
  calculateLineCost,
  diffDays,
  MAX_TIMESHEET_SPAN_DAYS,
  resolveEffectiveCostRate,
  sumTimesheetHours,
} from './projects.logic';
import {
  assertLiveEmployee,
  D,
  employeeSummary,
  hoursStr,
  invalid,
  isoDate,
  LIVE_EMPLOYEE_STATUSES,
  money,
  NIL_UUID,
  ownEmployee,
  parseDate,
  rateStr,
  Tx,
} from './projects.shared';

export const TIMESHEET_ENTITY = 'timesheet';
const OVERLAP_CONSTRAINT = 'timesheets_no_overlap';

const tsInclude = {
  employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, userId: true, branchId: true } },
  entries: {
    include: {
      project: { select: { id: true, projectNo: true, name: true } },
      task: { select: { id: true, taskNo: true, title: true } },
    },
    orderBy: [{ workDate: 'asc' }, { projectId: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.TimesheetInclude;

type TimesheetRow = Prisma.TimesheetGetPayload<{ include: typeof tsInclude }>;

@Injectable()
export class TimesheetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sequences: SequencesService,
    private readonly workflows: WorkflowsService,
    private readonly outbox: OutboxService,
  ) {}

  private canSeeAll(ctx: RequestContext): boolean {
    return (
      ctx.permissions.has('projects.view') ||
      ctx.permissions.has('projects.manage') ||
      ctx.permissions.has('projects.timesheets.approve')
    );
  }

  private view(ts: TimesheetRow, includeCosts: boolean) {
    return {
      id: ts.id,
      timesheetNo: ts.timesheetNo,
      status: ts.status,
      employee: employeeSummary(ts.employee),
      periodStart: isoDate(ts.periodStart),
      periodEnd: isoDate(ts.periodEnd),
      totalHours: hoursStr(ts.totalHours),
      workflowInstanceId: ts.workflowInstanceId,
      submittedAt: ts.submittedAt,
      decidedAt: ts.decidedAt,
      reversedAt: ts.reversedAt,
      version: ts.version,
      createdAt: ts.createdAt,
      updatedAt: ts.updatedAt,
      entries: ts.entries.map((e) => ({
        id: e.id,
        project: e.project,
        task: e.task,
        workDate: isoDate(e.workDate),
        hours: hoursStr(e.hours),
        isBillable: e.isBillable,
        description: e.description,
        ...(includeCosts
          ? {
              costRate: e.costRate !== null ? rateStr(e.costRate) : null,
              costAmount: e.costAmount !== null ? money(e.costAmount) : null,
            }
          : {}),
      })),
    };
  }

  private async resolveSubject(tx: Tx, ctx: RequestContext, employeeId?: string) {
    const own = await ownEmployee(tx, ctx);
    if (!employeeId || employeeId === own?.id) {
      if (!ctx.permissions.has('projects.timesheets.submit') && !ctx.permissions.has('projects.manage')) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
      }
      if (!own) {
        throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
      }
      if (!(LIVE_EMPLOYEE_STATUSES as readonly string[]).includes(own.status)) {
        throw new BusinessRuleException('EMPLOYEE_INACTIVE', 'This employee is not active', 422);
      }
      return { employee: own, onBehalf: false };
    }

    if (!ctx.permissions.has('projects.manage')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only project managers can create timesheets for others' });
    }
    const emp = await assertLiveEmployee(tx, ctx, employeeId, { enforceBranch: true });
    return { employee: emp, onBehalf: true };
  }

  private async loadVisible(tx: Tx, ctx: RequestContext, id: string): Promise<TimesheetRow> {
    const ts = await tx.timesheet.findFirst({ where: { id, companyId: ctx.companyId }, include: tsInclude });
    if (!ts) throw notFound('Timesheet');

    const mine = ts.employee.userId === ctx.userId || ts.createdBy === ctx.userId;
    const inBranch = !ctx.branchIds || ctx.branchIds.includes(ts.employee.branchId);
    if (!mine && !(this.canSeeAll(ctx) && inBranch)) throw notFound('Timesheet');
    return ts;
  }

  private async validateEntries(
    tx: Tx,
    companyId: string,
    employeeId: string,
    periodStartIso: string,
    periodEndIso: string,
    entries: readonly TimeEntryInputDto[],
  ): Promise<{ totalHours: Prisma.Decimal; parsed: { projectId: string; taskId: string | null; workDate: Date; hours: Prisma.Decimal; isBillable: boolean; description: string | null }[] }> {
    const seenKeys = new Set<string>();
    const parsed: {
      projectId: string;
      taskId: string | null;
      workDate: Date;
      workDateIso: string;
      hours: Prisma.Decimal;
      isBillable: boolean;
      description: string | null;
    }[] = [];

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]!;
      const workDate = parseDate(e.workDate, `entries.${i}.workDate`);
      if (e.workDate < periodStartIso || e.workDate > periodEndIso) {
        throw new BusinessRuleException(
          'ENTRY_OUTSIDE_PERIOD',
          `Entry date ${e.workDate} is outside timesheet period ${periodStartIso}..${periodEndIso}`,
          422,
        );
      }
      const hours = D(e.hours);
      if (hours.lte(0) || hours.gt(24)) {
        throw invalid(`entries.${i}.hours`, 'hours must be greater than 0 and at most 24');
      }
      const key = `${e.projectId}|${e.taskId ?? ''}|${e.workDate}`;
      if (seenKeys.has(key)) {
        throw new BusinessRuleException(
          'DUPLICATE_ENTRY',
          `Duplicate time entry for project/task on ${e.workDate}`,
          409,
        );
      }
      seenKeys.add(key);

      parsed.push({
        projectId: e.projectId,
        taskId: e.taskId ?? null,
        workDate,
        workDateIso: e.workDate,
        hours,
        isBillable: e.isBillable ?? true,
        description: e.description?.trim() || null,
      });
    }

    const summary = sumTimesheetHours(parsed.map((p) => ({ workDate: p.workDateIso, hours: p.hours })));
    if (summary.exceededDates.length > 0) {
      throw new BusinessRuleException(
        'DAILY_HOURS_EXCEEDED',
        `Total hours exceed 24 on: ${summary.exceededDates.join(', ')}`,
        422,
      );
    }

    if (parsed.length > 0) {
      const projectIds = [...new Set(parsed.map((p) => p.projectId))];
      const [projects, memberships] = await Promise.all([
        tx.project.findMany({ where: { id: { in: projectIds }, companyId }, select: { id: true, status: true, projectNo: true } }),
        tx.projectMember.findMany({
          where: { projectId: { in: projectIds }, companyId, employeeId, isActive: true },
          select: { projectId: true },
        }),
      ]);
      const projectMap = new Map(projects.map((p) => [p.id, p]));
      const memberSet = new Set(memberships.map((m) => m.projectId));

      for (const pid of projectIds) {
        const proj = projectMap.get(pid);
        if (!proj) throw new BusinessRuleException('PROJECT_NOT_FOUND', 'Referenced project was not found', 422);
        if (proj.status !== 'active') {
          throw new BusinessRuleException('PROJECT_NOT_ACTIVE', `Project ${proj.projectNo} is ${proj.status} and cannot accept time entries`, 422);
        }
        if (!memberSet.has(pid)) {
          throw new BusinessRuleException('NOT_PROJECT_MEMBER', `Employee is not an active member of project ${proj.projectNo}`, 422);
        }
      }

      const taskIds = [...new Set(parsed.flatMap((p) => (p.taskId ? [p.taskId] : [])))];
      if (taskIds.length > 0) {
        const tasks = await tx.projectTask.findMany({
          where: { id: { in: taskIds }, companyId },
          select: { id: true, projectId: true, status: true },
        });
        const taskMap = new Map(tasks.map((t) => [t.id, t]));
        for (const p of parsed) {
          if (!p.taskId) continue;
          const t = taskMap.get(p.taskId);
          if (!t || t.projectId !== p.projectId) {
            throw new BusinessRuleException('TASK_NOT_FOUND', 'Task does not belong to the specified project', 422);
          }
          if (t.status === 'cancelled') {
            throw new BusinessRuleException('TASK_CANCELLED', 'Cannot log time against a cancelled task', 422);
          }
        }
      }
    }

    return {
      totalHours: summary.totalHours,
      parsed: parsed.map((p) => ({
        projectId: p.projectId,
        taskId: p.taskId,
        workDate: p.workDate,
        hours: p.hours,
        isBillable: p.isBillable,
        description: p.description,
      })),
    };
  }

  // ------------------------------------------------------------------ CRUD

  async create(ctx: RequestContext, meta: RequestMetadata, dto: CreateTimesheetDto) {
    const start = parseDate(dto.periodStart, 'periodStart');
    const periodEndIso = dto.periodEnd ?? addDaysIso(dto.periodStart, 6);
    const end = parseDate(periodEndIso, 'periodEnd');
    if (end < start) throw invalid('periodEnd', 'periodEnd cannot be before periodStart');
    if (diffDays(start, end) > MAX_TIMESHEET_SPAN_DAYS) {
      throw new BusinessRuleException('INVALID_PERIOD', `Timesheet period cannot exceed ${MAX_TIMESHEET_SPAN_DAYS + 1} days`, 422);
    }

    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const { employee, onBehalf } = await this.resolveSubject(tx, ctx, dto.employeeId);
        const { totalHours, parsed } = await this.validateEntries(
          tx,
          ctx.companyId,
          employee.id,
          dto.periodStart,
          periodEndIso,
          dto.entries ?? [],
        );

        const { formatted } = await this.sequences.next(tx, ctx.companyId, 'timesheet');
        const created = await tx.timesheet.create({
          data: {
            companyId: ctx.companyId,
            timesheetNo: formatted,
            employeeId: employee.id,
            periodStart: start,
            periodEnd: end,
            status: 'draft',
            totalHours,
            createdBy: ctx.userId,
            entries: {
              create: parsed.map((e) => ({
                companyId: ctx.companyId,
                employeeId: employee.id,
                projectId: e.projectId,
                taskId: e.taskId,
                workDate: e.workDate,
                hours: e.hours,
                isBillable: e.isBillable,
                description: e.description,
              })),
            },
          },
          include: tsInclude,
        });

        await this.audit.recordInTx(
          tx,
          auditEntry(ctx, meta, {
            module: 'projects',
            action: 'timesheet_create',
            entityType: 'timesheet',
            entityId: created.id,
            after: {
              timesheetNo: created.timesheetNo,
              employeeId: employee.id,
              periodStart: dto.periodStart,
              periodEnd: periodEndIso,
              totalHours: hoursStr(totalHours),
              entryCount: parsed.length,
              onBehalf,
            },
          }),
        );

        return this.view(created, this.canSeeAll(ctx));
      });
    } catch (e) {
      if (String((e as Error)?.message ?? e).includes(OVERLAP_CONSTRAINT)) {
        throw new BusinessRuleException('TIMESHEET_OVERLAP', 'A timesheet already exists for this employee covering those dates', 409);
      }
      throw e;
    }
  }

  async list(ctx: RequestContext, q: ListTimesheetsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const seeAll = this.canSeeAll(ctx);
      const own = await ownEmployee(tx, ctx);
      const visible: Prisma.TimesheetWhereInput = seeAll
        ? { companyId: ctx.companyId, ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}) }
        : { companyId: ctx.companyId, OR: [{ employeeId: own?.id ?? NIL_UUID }, { createdBy: ctx.userId }] };

      const where: Prisma.TimesheetWhereInput = {
        AND: [visible],
        ...(q.employeeId ? { employeeId: q.employeeId } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.from ? { periodEnd: { gte: parseDate(q.from, 'from') } } : {}),
        ...(q.to ? { periodStart: { lte: parseDate(q.to, 'to') } } : {}),
      };
      const orderBy = buildOrderBy(q.sort, ['periodStart', 'createdAt', 'timesheetNo', 'status', 'totalHours'], '-periodStart');
      const [rows, total] = await Promise.all([
        tx.timesheet.findMany({ where, include: tsInclude, orderBy, ...pageArgs(q) }),
        tx.timesheet.count({ where }),
      ]);
      return toPage(rows.map((r) => this.view(r, seeAll)), total, q);
    });
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const ts = await this.loadVisible(tx, ctx, id);
      return this.view(ts, this.canSeeAll(ctx));
    });
  }

  async update(ctx: RequestContext, meta: RequestMetadata, id: string, dto: UpdateTimesheetDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const existing = await this.loadVisible(tx, ctx, id);
      const isOwner = existing.employee.userId === ctx.userId || existing.createdBy === ctx.userId;
      if (!ctx.permissions.has('projects.manage') && !(isOwner && ctx.permissions.has('projects.timesheets.submit'))) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot edit this timesheet' });
      }
      if (existing.status !== 'draft' && existing.status !== 'rejected') {
        throw new BusinessRuleException('INVALID_STATE', `A ${existing.status} timesheet cannot be edited`, 409);
      }

      const periodStartIso = isoDate(existing.periodStart)!;
      const periodEndIso = isoDate(existing.periodEnd)!;
      const { totalHours, parsed } = await this.validateEntries(
        tx,
        ctx.companyId,
        existing.employeeId,
        periodStartIso,
        periodEndIso,
        dto.entries,
      );

      const res = await tx.timesheet.updateMany({
        where: { id, companyId: ctx.companyId, version: dto.version },
        data: { totalHours, version: { increment: 1 } },
      });
      if (res.count === 0) throw versionMismatch();

      await tx.timeEntry.deleteMany({ where: { timesheetId: id, companyId: ctx.companyId } });
      if (parsed.length > 0) {
        await tx.timeEntry.createMany({
          data: parsed.map((e) => ({
            companyId: ctx.companyId,
            timesheetId: id,
            employeeId: existing.employeeId,
            projectId: e.projectId,
            taskId: e.taskId,
            workDate: e.workDate,
            hours: e.hours,
            isBillable: e.isBillable,
            description: e.description,
          })),
        });
      }

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'timesheet_update',
          entityType: 'timesheet',
          entityId: id,
          before: { totalHours: hoursStr(existing.totalHours), entryCount: existing.entries.length },
          after: { totalHours: hoursStr(totalHours), entryCount: parsed.length },
        }),
      );

      const updated = await tx.timesheet.findUniqueOrThrow({ where: { id }, include: tsInclude });
      return this.view(updated, this.canSeeAll(ctx));
    });
  }

  // ------------------------------------------------------- submit & approvals

  async submit(ctx: RequestContext, meta: RequestMetadata, id: string, dto: SubmitTimesheetDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM timesheets WHERE id = ${id}::uuid FOR UPDATE`;
      const existing = await this.loadVisible(tx, ctx, id);
      const isOwner = existing.employee.userId === ctx.userId || existing.createdBy === ctx.userId;
      if (!ctx.permissions.has('projects.manage') && !(isOwner && ctx.permissions.has('projects.timesheets.submit'))) {
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'You cannot submit this timesheet' });
      }
      if (existing.status !== 'draft' && existing.status !== 'rejected') {
        throw new BusinessRuleException('INVALID_STATE', `A ${existing.status} timesheet cannot be submitted`, 409);
      }
      if (dto.version !== undefined && dto.version !== existing.version) {
        throw versionMismatch();
      }
      if (existing.entries.length === 0 || existing.totalHours.lte(0)) {
        throw new BusinessRuleException('EMPTY_TIMESHEET', 'Add at least one time entry before submitting', 422);
      }

      // Re-validate entries against current project status and membership before submission.
      const periodStartIso = isoDate(existing.periodStart)!;
      const periodEndIso = isoDate(existing.periodEnd)!;
      await this.validateEntries(
        tx,
        ctx.companyId,
        existing.employeeId,
        periodStartIso,
        periodEndIso,
        existing.entries.map((e) => ({
          projectId: e.projectId,
          taskId: e.taskId ?? undefined,
          workDate: isoDate(e.workDate)!,
          hours: hoursStr(e.hours),
          isBillable: e.isBillable,
          description: e.description ?? undefined,
        })),
      );

      await tx.timesheet.update({
        where: { id },
        data: { status: 'submitted', submittedAt: new Date(), decidedAt: null, workflowInstanceId: null, version: { increment: 1 } },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'timesheet_submit',
          entityType: 'timesheet',
          entityId: id,
          before: { status: existing.status },
          after: { status: 'submitted', totalHours: hoursStr(existing.totalHours) },
        }),
      );

      const hasWorkflow = await this.workflows.hasActiveDefinition(tx, ctx.companyId, TIMESHEET_ENTITY);
      if (hasWorkflow) {
        const instance = await this.workflows.submit(
          tx,
          { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId },
          {
            companyId: ctx.companyId,
            entityType: TIMESHEET_ENTITY,
            entityId: id,
            entityLabel: `Timesheet ${existing.timesheetNo} (${existing.employee.firstName} ${existing.employee.lastName}, ${hoursStr(existing.totalHours)}h)`,
            context: {
              timesheetNo: existing.timesheetNo,
              employeeId: existing.employeeId,
              periodStart: periodStartIso,
              periodEnd: periodEndIso,
              totalHours: hoursStr(existing.totalHours),
              projectIds: [...new Set(existing.entries.map((e) => e.projectId))],
            },
            subjectEmployeeId: existing.employeeId,
          },
        );
        await tx.timesheet.update({ where: { id }, data: { workflowInstanceId: instance.id } });
      }

      const updated = await tx.timesheet.findUniqueOrThrow({ where: { id }, include: tsInclude });
      return this.view(updated, this.canSeeAll(ctx));
    });
  }

  /**
   * Core approval logic executed atomically inside either the workflow approval transaction or the direct-approve transaction:
   * 1. Resolves effective hourly cost rate per entry (project member override > latest employee effective-dated rate > 0).
   * 2. Freezes costRate & costAmount on each time_entry BEFORE setting timesheet.status = 'approved' (honouring time_entries_frozen_guard).
   * 3. Marks timesheet approved.
   * 4. Inserts append-only project_cost_entries (category='labour', kind='posting', sourceType='time_entry').
   * 5. Publishes `timesheet.approved` outbox event (integration I16) and writes audit entry.
   */
  private async approveInTx(tx: Tx, timesheetId: string, companyId: string, actorUserId: string | null): Promise<void> {
    await tx.$queryRaw`SELECT id FROM timesheets WHERE id = ${timesheetId}::uuid FOR UPDATE`;
    const ts = await tx.timesheet.findFirst({ where: { id: timesheetId, companyId }, include: tsInclude });
    if (!ts || ts.status !== 'submitted') return; // idempotent guard

    const projectIds = [...new Set(ts.entries.map((e) => e.projectId))];
    const [memberships, costRates] = await Promise.all([
      tx.projectMember.findMany({
        where: { companyId, employeeId: ts.employeeId, projectId: { in: projectIds } },
        select: { projectId: true, costRate: true },
      }),
      tx.projectCostRate.findMany({
        where: { companyId, employeeId: ts.employeeId },
        select: { effectiveFrom: true, hourlyRate: true },
        orderBy: { effectiveFrom: 'asc' },
      }),
    ]);
    const memberRateByProject = new Map(memberships.map((m) => [m.projectId, m.costRate]));

    let totalCost = D(0);
    const byProject = new Map<string, { hours: Prisma.Decimal; billableHours: Prisma.Decimal; costAmount: Prisma.Decimal }>();
    const computedEntries: { entry: TimesheetRow['entries'][number]; rate: Prisma.Decimal; costAmount: Prisma.Decimal }[] = [];

    for (const entry of ts.entries) {
      const rate = resolveEffectiveCostRate(memberRateByProject.get(entry.projectId), costRates, entry.workDate);
      const costAmount = calculateLineCost(entry.hours, rate);
      totalCost = totalCost.plus(costAmount);
      computedEntries.push({ entry, rate, costAmount });

      const agg = byProject.get(entry.projectId) ?? { hours: D(0), billableHours: D(0), costAmount: D(0) };
      agg.hours = agg.hours.plus(entry.hours);
      if (entry.isBillable) agg.billableHours = agg.billableHours.plus(entry.hours);
      agg.costAmount = agg.costAmount.plus(costAmount);
      byProject.set(entry.projectId, agg);

      // MUST run BEFORE timesheet.status becomes 'approved' due to time_entries_frozen_guard trigger.
      await tx.timeEntry.update({
        where: { id: entry.id },
        data: { costRate: rate, costAmount },
      });
    }

    await tx.timesheet.update({
      where: { id: timesheetId },
      data: { status: 'approved', decidedAt: new Date(), version: { increment: 1 } },
    });

    for (const { entry, costAmount } of computedEntries) {
      await tx.projectCostEntry.create({
        data: {
          companyId,
          projectId: entry.projectId,
          employeeId: ts.employeeId,
          category: 'labour',
          kind: 'posting',
          sourceType: 'time_entry',
          sourceId: entry.id,
          amount: costAmount,
          hours: entry.hours,
          effectiveDate: entry.workDate,
          note: ts.timesheetNo,
          createdBy: actorUserId,
        },
      });
    }

    await this.outbox.publishInTx(tx, {
      companyId,
      type: 'timesheet.approved',
      payload: {
        timesheetId: ts.id,
        timesheetNo: ts.timesheetNo,
        employeeId: ts.employeeId,
        periodStart: isoDate(ts.periodStart),
        periodEnd: isoDate(ts.periodEnd),
        totalHours: hoursStr(ts.totalHours),
        totalCost: money(totalCost),
        byProject: [...byProject.entries()].map(([projectId, agg]) => ({
          projectId,
          hours: hoursStr(agg.hours),
          billableHours: hoursStr(agg.billableHours),
          costAmount: money(agg.costAmount),
        })),
      },
    });

    await this.audit.recordInTx(tx, {
      companyId,
      userId: actorUserId,
      module: 'projects',
      action: 'timesheet_approve',
      entityType: 'timesheet',
      entityId: ts.id,
      before: { status: 'submitted' },
      after: {
        status: 'approved',
        timesheetNo: ts.timesheetNo,
        totalHours: hoursStr(ts.totalHours),
        entriesPosted: computedEntries.length,
      },
    });
  }

  /** Direct approval fallback when no active `timesheet` workflow definition is configured for the company. */
  async approve(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const ts = await this.loadVisible(tx, ctx, id);
      if (ts.status !== 'submitted') {
        throw new BusinessRuleException('INVALID_STATE', `A ${ts.status} timesheet cannot be approved`, 409);
      }
      if (ts.workflowInstanceId) {
        throw new BusinessRuleException('WORKFLOW_MANAGED', 'This timesheet is governed by an approval workflow; decide it via /workflows/instances/:id/act', 409);
      }
      if (ts.employee.userId === ctx.userId) {
        throw new ForbiddenException({ code: 'SELF_APPROVAL', message: 'You cannot approve your own timesheet' });
      }

      await this.approveInTx(tx, id, ctx.companyId, ctx.userId);
      const updated = await tx.timesheet.findUniqueOrThrow({ where: { id }, include: tsInclude });
      return this.view(updated, true);
    });
  }

  /** Direct rejection fallback when no active `timesheet` workflow definition is configured. */
  async reject(ctx: RequestContext, meta: RequestMetadata, id: string, dto: RejectTimesheetDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM timesheets WHERE id = ${id}::uuid FOR UPDATE`;
      const ts = await this.loadVisible(tx, ctx, id);
      if (ts.status !== 'submitted') {
        throw new BusinessRuleException('INVALID_STATE', `A ${ts.status} timesheet cannot be rejected`, 409);
      }
      if (ts.workflowInstanceId) {
        throw new BusinessRuleException('WORKFLOW_MANAGED', 'This timesheet is governed by an approval workflow; decide it via /workflows/instances/:id/act', 409);
      }
      if (ts.employee.userId === ctx.userId) {
        throw new ForbiddenException({ code: 'SELF_APPROVAL', message: 'You cannot reject your own timesheet' });
      }

      const updated = await tx.timesheet.update({
        where: { id },
        data: { status: 'rejected', decidedAt: new Date(), version: { increment: 1 } },
        include: tsInclude,
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'timesheet_reject',
          entityType: 'timesheet',
          entityId: id,
          before: { status: 'submitted' },
          after: { status: 'rejected', reason: dto.reason.trim() },
        }),
      );
      return this.view(updated, true);
    });
  }

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CancelTimesheetDto) {
    const found = await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const ts = await this.loadVisible(tx, ctx, id);
      const isOwner = ts.employee.userId === ctx.userId || ts.createdBy === ctx.userId;
      return { status: ts.status, instanceId: ts.workflowInstanceId, isOwner };
    });

    if (!found.isOwner && !ctx.permissions.has('projects.manage')) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the employee or a project manager can cancel this timesheet' });
    }
    if (found.status === 'approved') {
      throw new BusinessRuleException('INVALID_STATE', 'An approved timesheet cannot be cancelled directly; reverse it instead', 409);
    }
    if (found.status === 'cancelled') {
      throw new BusinessRuleException('INVALID_STATE', 'This timesheet is already cancelled', 409);
    }

    if (found.status === 'submitted' && found.instanceId) {
      await this.workflows.cancel(ctx, meta, found.instanceId, { comment: dto.comment });
      return this.get(ctx, id);
    }

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const updated = await tx.timesheet.update({
        where: { id },
        data: { status: 'cancelled', version: { increment: 1 } },
        include: tsInclude,
      });
      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'timesheet_cancel',
          entityType: 'timesheet',
          entityId: id,
          before: { status: found.status },
          after: { status: 'cancelled', comment: dto.comment ?? null },
        }),
      );
      return this.view(updated, this.canSeeAll(ctx));
    });
  }

  /**
   * Reverses an approved timesheet: marks it cancelled + reversedAt, appends negated reversal rows in project_cost_entries
   * for every time entry, publishes `timesheet.reversed`, and frees the date range for a replacement timesheet.
   */
  async reverse(ctx: RequestContext, meta: RequestMetadata, id: string, dto: ReverseTimesheetDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM timesheets WHERE id = ${id}::uuid FOR UPDATE`;
      const ts = await this.loadVisible(tx, ctx, id);
      if (ts.status !== 'approved' || ts.reversedAt !== null) {
        throw new BusinessRuleException('INVALID_STATE', 'Only an approved, non-reversed timesheet can be reversed', 409);
      }

      await tx.timesheet.update({
        where: { id },
        data: { status: 'cancelled', reversedAt: new Date(), version: { increment: 1 } },
      });

      for (const entry of ts.entries) {
        const amt = entry.costAmount ?? D(0);
        await tx.projectCostEntry.create({
          data: {
            companyId: ctx.companyId,
            projectId: entry.projectId,
            employeeId: ts.employeeId,
            category: 'labour',
            kind: 'reversal',
            sourceType: 'time_entry',
            sourceId: entry.id,
            amount: amt.neg(),
            hours: entry.hours.neg(),
            effectiveDate: entry.workDate,
            note: `Reversed ${ts.timesheetNo}: ${dto.reason.trim()}`,
            createdBy: ctx.userId,
          },
        });
      }

      await this.outbox.publishInTx(tx, {
        companyId: ctx.companyId,
        type: 'timesheet.reversed',
        payload: {
          timesheetId: ts.id,
          timesheetNo: ts.timesheetNo,
          employeeId: ts.employeeId,
          periodStart: isoDate(ts.periodStart),
          periodEnd: isoDate(ts.periodEnd),
          totalHours: hoursStr(ts.totalHours),
          reason: dto.reason.trim(),
        },
      });

      await this.audit.recordInTx(
        tx,
        auditEntry(ctx, meta, {
          module: 'projects',
          action: 'timesheet_reverse',
          entityType: 'timesheet',
          entityId: id,
          before: { status: 'approved' },
          after: { status: 'cancelled', reversed: true, reason: dto.reason.trim(), entriesReversed: ts.entries.length },
        }),
      );

      const updated = await tx.timesheet.findUniqueOrThrow({ where: { id }, include: tsInclude });
      return this.view(updated, true);
    });
  }

  // -- workflow completion handlers (run inside the approval transaction) --

  onWorkflowApproved = (tx: Tx, o: WorkflowOutcome) => this.approveInTx(tx, o.entityId, o.companyId, null);

  onWorkflowRejected = async (tx: Tx, o: WorkflowOutcome) => {
    await tx.timesheet.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'submitted' },
      data: { status: 'rejected', decidedAt: new Date(), version: { increment: 1 } },
    });
  };

  onWorkflowCancelled = async (tx: Tx, o: WorkflowOutcome) => {
    await tx.timesheet.updateMany({
      where: { id: o.entityId, companyId: o.companyId, status: 'submitted' },
      data: { status: 'cancelled', version: { increment: 1 } },
    });
  };

  // -- exported in-tx API for downstream modules (e.g. payroll / billing) --

  async approvedHoursSummary(tx: Tx, companyId: string, employeeId: string, from: Date, to: Date) {
    const entries = await tx.timeEntry.findMany({
      where: {
        companyId,
        employeeId,
        workDate: { gte: from, lte: to },
        timesheet: { status: 'approved', reversedAt: null },
      },
      select: { hours: true, isBillable: true, costAmount: true },
    });

    let totalHours = D(0);
    let billableHours = D(0);
    let totalCost = D(0);
    for (const e of entries) {
      totalHours = totalHours.plus(e.hours);
      if (e.isBillable) billableHours = billableHours.plus(e.hours);
      if (e.costAmount) totalCost = totalCost.plus(e.costAmount);
    }

    return {
      employeeId,
      from: isoDate(from),
      to: isoDate(to),
      totalHours: hoursStr(totalHours),
      billableHours: hoursStr(billableHours),
      nonBillableHours: hoursStr(totalHours.minus(billableHours)),
      totalCost: money(totalCost),
    };
  }
}
