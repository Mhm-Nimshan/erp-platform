import { ForbiddenException, Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { OutboxEventRecord, OutboxService } from '../outbox/outbox.service';
import { notFound } from '../rbac/guards';
import { SequencesService } from '../sequences/sequences.service';
import { SettingsService } from '../settings/settings.service';
import { WorkflowOutcome } from '../workflows/workflow.registry';
import { WorkflowsService } from '../workflows/workflows.service';
import { AdjustLeaveDto, ApplyLeaveDto, BalancesDto, CalendarDto, CancelLeaveDto, ListLeaveRequestsDto } from './dto/leave.dto';
import { LeaveConfigService } from './leave-config.service';
import { countLeaveDays, dayNumber, entitledToDate, round2, toDate, toIso } from './leave.calendar';

type Tx = Prisma.TransactionClient;
const D = (n: number | string | Prisma.Decimal) => new Prisma.Decimal(n);
export const LEAVE_ENTITY = 'leave_request';
const LIVE = ['active', 'suspended'];
const MAX_CALENDAR_DAYS = 92;
const OVERLAP_CONSTRAINT = 'leave_requests_no_overlap';

const reqInclude = {
  employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true, userId: true } },
  leaveType: { select: { id: true, code: true, name: true } },
} satisfies Prisma.LeaveRequestInclude;
type ReqRow = Prisma.LeaveRequestGetPayload<{ include: typeof reqInclude }>;

@Injectable()
export class LeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: LeaveConfigService,
    private readonly settings: SettingsService,
    private readonly sequences: SequencesService,
    private readonly workflows: WorkflowsService,
    private readonly outbox: OutboxService,
  ) {}

  // ------------------------------------------------------------------ helpers

  private view(r: ReqRow) {
    return {
      id: r.id, requestNo: r.requestNo, status: r.status,
      employee: { id: r.employee.id, employeeNo: r.employee.employeeNo, fullName: `${r.employee.firstName} ${r.employee.lastName}` },
      leaveType: r.leaveType, startDate: toIso(r.startDate), endDate: toIso(r.endDate), halfDay: r.halfDay, days: r.days.toFixed(2),
      reason: r.reason, workflowInstanceId: r.workflowInstanceId, decidedAt: r.decidedAt, cancelledAt: r.cancelledAt,
      version: r.version, createdAt: r.createdAt,
    };
  }

  private async weekendDays(tx: Tx, companyId: string): Promise<Set<number>> {
    const names = await this.settings.getInTx<string[]>(tx, companyId, 'leave.weekendDays');
    return new Set(names.map(dayNumber));
  }

  private async companyNow(tx: Tx, companyId: string): Promise<{ iso: string; year: number; month: number }> {
    const c = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } });
    const iso = new Intl.DateTimeFormat('en-CA', { timeZone: c.timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    return { iso, year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) };
  }

  private async lockEmployee(tx: Tx, id: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${id}::uuid FOR UPDATE`;
  }

  private async ownEmployee(tx: Tx, ctx: RequestContext) {
    return tx.employee.findFirst({ where: { userId: ctx.userId, companyId: ctx.companyId } });
  }

  /** Who a request is for: yourself (needs leave.apply) or, with leave.manage, someone in your scope. */
  private async subject(tx: Tx, ctx: RequestContext, employeeId?: string) {
    const own = await this.ownEmployee(tx, ctx);
    if (!employeeId || employeeId === own?.id) {
      if (!ctx.permissions.has('leave.apply')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
      if (!own) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
      return { employee: own, onBehalf: false };
    }
    if (!ctx.permissions.has('leave.manage')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
    const e = await tx.employee.findFirst({ where: { id: employeeId, companyId: ctx.companyId, ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}) } });
    if (!e) throw notFound('Employee');
    return { employee: e, onBehalf: true };
  }

  /** Net balance for one type and year: the sum of ledger entries (never a stored counter). */
  private async balanceFor(tx: Tx, employeeId: string, leaveTypeId: string, year: number): Promise<Prisma.Decimal> {
    const r = await tx.leaveLedger.aggregate({ where: { employeeId, leaveTypeId, year }, _sum: { days: true } });
    return r._sum.days ?? D(0);
  }

  private async pendingFor(tx: Tx, employeeId: string, leaveTypeId: string, year: number): Promise<Prisma.Decimal> {
    const r = await tx.leaveRequest.aggregate({
      where: { employeeId, leaveTypeId, status: 'pending', startDate: { gte: toDate(`${year}-01-01`), lte: toDate(`${year}-12-31`) } },
      _sum: { days: true },
    });
    return r._sum.days ?? D(0);
  }

  // ----------------------------------------------------------------- balances

  async balances(ctx: RequestContext, q: BalancesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const now = await this.companyNow(tx, ctx.companyId);
      const year = q.year ?? now.year;
      const own = await this.ownEmployee(tx, ctx);
      let employee = own;
      if (q.employeeId && q.employeeId !== own?.id) {
        if (!ctx.permissions.has('leave.view')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
        employee = await tx.employee.findFirst({ where: { id: q.employeeId, companyId: ctx.companyId, ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}) } });
        if (!employee) throw notFound('Employee');
      }
      if (!employee) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);

      const [types, ledger, pending] = await Promise.all([
        tx.leaveType.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
        tx.leaveLedger.groupBy({ by: ['leaveTypeId', 'entryType'], where: { employeeId: employee.id, year }, _sum: { days: true } }),
        tx.leaveRequest.groupBy({
          by: ['leaveTypeId'], _sum: { days: true },
          where: { employeeId: employee.id, status: 'pending', startDate: { gte: toDate(`${year}-01-01`), lte: toDate(`${year}-12-31`) } },
        }),
      ]);
      const sum = (typeId: string, kinds: string[]) => ledger.filter((l) => l.leaveTypeId === typeId && kinds.includes(l.entryType)).reduce((a, l) => a.plus(l._sum.days ?? 0), D(0));
      return {
        employeeId: employee.id, year,
        balances: types.map((t) => {
          const entitled = sum(t.id, ['accrual', 'carry_forward', 'adjustment', 'expiry']);
          const used = sum(t.id, ['usage', 'reversal']).neg();
          const pend = pending.find((p) => p.leaveTypeId === t.id)?._sum.days ?? D(0);
          const limited = t.annualDays.gt(0);
          return {
            leaveTypeId: t.id, code: t.code, name: t.name, limited,
            entitled: entitled.toFixed(2), used: used.toFixed(2), pending: pend.toFixed(2),
            balance: limited ? entitled.minus(used).toFixed(2) : null,
            available: limited ? entitled.minus(used).minus(pend).toFixed(2) : null,
          };
        }),
      };
    });
  }

  // ----------------------------------------------------------------- requests

  async apply(ctx: RequestContext, meta: RequestMetadata, dto: ApplyLeaveDto) {
    const { start, end } = this.config.assertValidRange(dto.startDate, dto.endDate);
    if (start.getUTCFullYear() !== end.getUTCFullYear()) {
      throw new BusinessRuleException('SPANS_YEARS', 'A request cannot span two calendar years; submit one request per year', 422);
    }
    try {
      return await this.prisma.withTenant(toTenant(ctx), async (tx) => {
        const { employee, onBehalf } = await this.subject(tx, ctx, dto.employeeId);
        if (!LIVE.includes(employee.status)) throw new BusinessRuleException('EMPLOYEE_INACTIVE', 'This employee has left the company', 422);
        const type = await tx.leaveType.findFirst({ where: { id: dto.leaveTypeId, isActive: true } });
        if (!type) throw new BusinessRuleException('LEAVE_TYPE_NOT_FOUND', 'Leave type not found or inactive', 422);

        const now = await this.companyNow(tx, ctx.companyId);
        if (start < employee.hireDate) throw new BusinessRuleException('BEFORE_HIRE', 'Leave cannot start before the hire date', 422);
        if (dto.startDate < now.iso && !ctx.permissions.has('leave.manage')) throw new BusinessRuleException('PAST_DATE', 'Leave cannot start in the past; ask HR to record it', 422);

        const half = dto.halfDay ?? null;
        if (half) {
          if (dto.startDate !== dto.endDate) throw new BusinessRuleException('HALF_DAY_RANGE', 'A half-day request must be a single day', 422);
          if (!type.allowHalfDay) throw new BusinessRuleException('HALF_DAY_NOT_ALLOWED', `${type.name} cannot be taken in half days`, 422);
        }
        const [weekend, holidays] = await Promise.all([this.weekendDays(tx, ctx.companyId), this.config.holidaySet(tx, start, end)]);
        const days = countLeaveDays(start, end, weekend, holidays, half !== null);
        if (days <= 0) throw new BusinessRuleException('NO_WORKING_DAYS', 'That range contains no working days (weekends and holidays are not charged)', 422);
        if (type.maxConsecutiveDays && days > type.maxConsecutiveDays) {
          throw new BusinessRuleException('TOO_LONG', `${type.name} is limited to ${type.maxConsecutiveDays} consecutive days`, 422);
        }
        const overlap = await tx.leaveRequest.findFirst({
          where: { employeeId: employee.id, status: { in: ['pending', 'approved'] }, startDate: { lte: end }, endDate: { gte: start } }, select: { requestNo: true },
        });
        if (overlap) throw new BusinessRuleException('OVERLAP', `Overlaps leave request ${overlap.requestNo}`, 409);

        await this.lockEmployee(tx, employee.id); // serialise balance checks for this person
        const year = start.getUTCFullYear();
        if (type.annualDays.gt(0)) {
          const available = (await this.balanceFor(tx, employee.id, type.id, year)).minus(await this.pendingFor(tx, employee.id, type.id, year));
          if (available.lt(days)) {
            throw new BusinessRuleException('INSUFFICIENT_BALANCE', `Not enough ${type.name} left: ${available.toFixed(2)} day(s) available, ${days} requested`, 422);
          }
        }

        const { formatted } = await this.sequences.next(tx, ctx.companyId, 'leave_request');
        const created = await tx.leaveRequest.create({
          data: {
            companyId: ctx.companyId, requestNo: formatted, employeeId: employee.id, leaveTypeId: type.id, startDate: start, endDate: end,
            halfDay: half, days: D(days), reason: dto.reason?.trim() || null, createdBy: ctx.userId,
          },
        });
        await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
          module: 'leave', action: 'apply', entityType: 'leave_request', entityId: created.id,
          after: { requestNo: formatted, employeeId: employee.id, type: type.code, startDate: dto.startDate, endDate: dto.endDate, days, onBehalf },
        }));

        if (!type.requiresApproval) {
          await this.approveInTx(tx, created.id, ctx.companyId);
        } else {
          const instance = await this.workflows.submit(tx, { userId: ctx.userId, ip: meta.ip, correlationId: meta.correlationId }, {
            companyId: ctx.companyId, entityType: LEAVE_ENTITY, entityId: created.id,
            entityLabel: `Leave ${formatted} (${employee.firstName} ${employee.lastName}, ${days} day${days === 1 ? '' : 's'})`,
            context: { days: days.toFixed(2), leaveType: type.code, employeeId: employee.id, startDate: dto.startDate, endDate: dto.endDate },
            subjectEmployeeId: employee.id,
          });
          await tx.leaveRequest.update({ where: { id: created.id }, data: { workflowInstanceId: instance.id } });
        }
        return this.view(await tx.leaveRequest.findUniqueOrThrow({ where: { id: created.id }, include: reqInclude }));
      });
    } catch (e) {
      // The exclusion constraint is the race-proof backstop for the application check above.
      if (String((e as Error)?.message ?? e).includes(OVERLAP_CONSTRAINT)) throw new BusinessRuleException('OVERLAP', 'You already have leave on those dates', 409);
      throw e;
    }
  }

  /** Deducts the days and marks the request approved. Shared by auto-approval and the workflow completion handler. */
  private async approveInTx(tx: Tx, requestId: string, companyId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM leave_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
    const req = await tx.leaveRequest.findFirst({ where: { id: requestId, companyId }, include: { leaveType: true } });
    if (!req || req.status !== 'pending') return; // already decided or cancelled: nothing to do
    const year = req.startDate.getUTCFullYear();
    await this.lockEmployee(tx, req.employeeId);
    if (req.leaveType.annualDays.gt(0)) {
      const balance = await this.balanceFor(tx, req.employeeId, req.leaveTypeId, year);
      if (balance.lt(req.days)) {
        throw new BusinessRuleException('INSUFFICIENT_BALANCE', `The balance changed and no longer covers this request (${balance.toFixed(2)} day(s) left)`, 422);
      }
    }
    await tx.leaveRequest.update({ where: { id: requestId }, data: { status: 'approved', decidedAt: new Date(), version: { increment: 1 } } });
    await tx.leaveLedger.create({
      data: { companyId, employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year, entryType: 'usage', days: req.days.neg(), leaveRequestId: requestId, effectiveDate: req.startDate, note: req.requestNo },
    });
    await this.outbox.publishInTx(tx, {
      companyId, type: 'leave.approved',
      payload: { requestId, employeeId: req.employeeId, leaveType: req.leaveType.code, startDate: toIso(req.startDate), endDate: toIso(req.endDate), halfDay: req.halfDay, days: req.days.toFixed(2) },
    });
  }

  // -- workflow completion handlers (run inside the approval transaction) --

  onWorkflowApproved = (tx: Tx, o: WorkflowOutcome) => this.approveInTx(tx, o.entityId, o.companyId);

  onWorkflowRejected = async (tx: Tx, o: WorkflowOutcome) => {
    await tx.leaveRequest.updateMany({ where: { id: o.entityId, companyId: o.companyId, status: 'pending' }, data: { status: 'rejected', decidedAt: new Date(), version: { increment: 1 } } });
  };

  onWorkflowCancelled = async (tx: Tx, o: WorkflowOutcome) => {
    await tx.leaveRequest.updateMany({ where: { id: o.entityId, companyId: o.companyId, status: 'pending' }, data: { status: 'cancelled', cancelledAt: new Date(), version: { increment: 1 } } });
  };

  // ----------------------------------------------------------------- cancelling

  async cancel(ctx: RequestContext, meta: RequestMetadata, id: string, dto: CancelLeaveDto) {
    const found = await this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const r = await this.loadVisible(tx, ctx, id);
      return { status: r.status, instanceId: r.workflowInstanceId, employeeUserId: r.employee.userId, ownerOf: r.createdBy === ctx.userId || r.employee.userId === ctx.userId };
    });
    if (!found.ownerOf && !ctx.permissions.has('leave.manage')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Only the employee or HR can cancel this request' });

    if (found.status === 'pending') {
      if (!found.instanceId) throw new BusinessRuleException('INVALID_STATE', 'This request has no approval to cancel', 409);
      await this.workflows.cancel(ctx, meta, found.instanceId, { comment: dto.comment }); // its handler marks the request cancelled
      return this.get(ctx, id);
    }
    if (found.status !== 'approved') throw new BusinessRuleException('INVALID_STATE', `A ${found.status} request cannot be cancelled`, 409);

    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      await tx.$queryRaw`SELECT id FROM leave_requests WHERE id = ${id}::uuid FOR UPDATE`;
      const req = await tx.leaveRequest.findFirstOrThrow({ where: { id, companyId: ctx.companyId } });
      if (req.status !== 'approved') throw new BusinessRuleException('INVALID_STATE', `A ${req.status} request cannot be cancelled`, 409);
      const now = await this.companyNow(tx, ctx.companyId);
      if (toIso(req.startDate) < now.iso && !ctx.permissions.has('leave.manage')) {
        throw new BusinessRuleException('ALREADY_STARTED', 'Leave that has already started can only be cancelled by HR', 422);
      }
      await tx.leaveRequest.update({ where: { id }, data: { status: 'cancelled', cancelledAt: new Date(), version: { increment: 1 } } });
      await tx.leaveLedger.create({
        data: { companyId: ctx.companyId, employeeId: req.employeeId, leaveTypeId: req.leaveTypeId, year: req.startDate.getUTCFullYear(), entryType: 'reversal', days: req.days, leaveRequestId: id, effectiveDate: req.startDate, note: `Cancelled ${req.requestNo}`, createdBy: ctx.userId },
      });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'leave', action: 'cancel', entityType: 'leave_request', entityId: id, before: { status: 'approved' }, after: { status: 'cancelled', days: req.days.toFixed(2), comment: dto.comment ?? null } }));
      await this.outbox.publishInTx(tx, { companyId: ctx.companyId, type: 'leave.cancelled', payload: { requestId: id, employeeId: req.employeeId, startDate: toIso(req.startDate), endDate: toIso(req.endDate) } });
      return this.view(await tx.leaveRequest.findUniqueOrThrow({ where: { id }, include: reqInclude }));
    });
  }

  // -------------------------------------------------------------------- queries

  /** Employees see their own requests; `leave.view` widens that to the caller's branch scope. */
  private async loadVisible(tx: Tx, ctx: RequestContext, id: string) {
    const r = await tx.leaveRequest.findFirst({ where: { id, companyId: ctx.companyId }, include: { ...reqInclude, employee: { select: { ...reqInclude.employee.select, branchId: true } } } });
    if (!r) throw notFound('Leave request');
    const mine = r.employee.userId === ctx.userId || r.createdBy === ctx.userId;
    const inScope = !ctx.branchIds || ctx.branchIds.includes(r.employee.branchId);
    if (!mine && !(ctx.permissions.has('leave.view') && inScope)) throw notFound('Leave request');
    return r;
  }

  async get(ctx: RequestContext, id: string) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => this.view(await this.loadVisible(tx, ctx, id)));
  }

  async list(ctx: RequestContext, q: ListLeaveRequestsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const own = await this.ownEmployee(tx, ctx);
      const canSeeAll = ctx.permissions.has('leave.view');
      const visible: Prisma.LeaveRequestWhereInput = canSeeAll
        ? { companyId: ctx.companyId, ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}) }
        : { companyId: ctx.companyId, OR: [{ employeeId: own?.id ?? '00000000-0000-0000-0000-000000000000' }, { createdBy: ctx.userId }] };
      const where: Prisma.LeaveRequestWhereInput = {
        AND: [visible],
        ...(q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.leaveTypeId ? { leaveTypeId: q.leaveTypeId } : {}), ...(q.status ? { status: q.status } : {}),
        ...(q.from ? { endDate: { gte: toDate(q.from) } } : {}), ...(q.to ? { startDate: { lte: toDate(q.to) } } : {}),
      };
      const items = await tx.leaveRequest.findMany({ where, include: reqInclude, orderBy: buildOrderBy(q.sort, ['startDate', 'createdAt', 'requestNo', 'status'], '-startDate'), ...pageArgs(q) });
      return toPage(items.map((r) => this.view(r)), await tx.leaveRequest.count({ where }), q);
    });
  }

  /** Who is away, for team planning. Approved leave only; spans at most one quarter. */
  async calendar(ctx: RequestContext, q: CalendarDto) {
    const { start, end } = this.config.assertValidRange(q.from, q.to);
    if ((end.getTime() - start.getTime()) / 86_400_000 > MAX_CALENDAR_DAYS) throw new BusinessRuleException('RANGE_TOO_LARGE', `Choose a range of at most ${MAX_CALENDAR_DAYS} days`, 422);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const rows = await tx.leaveRequest.findMany({
        where: { companyId: ctx.companyId, status: 'approved', startDate: { lte: end }, endDate: { gte: start }, ...(ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}) },
        include: reqInclude, orderBy: [{ startDate: 'asc' }, { requestNo: 'asc' }], take: 2000,
      });
      return rows.map((r) => ({ requestNo: r.requestNo, employee: { id: r.employee.id, fullName: `${r.employee.firstName} ${r.employee.lastName}` }, leaveType: r.leaveType.code, startDate: toIso(r.startDate), endDate: toIso(r.endDate), halfDay: r.halfDay, days: r.days.toFixed(2) }));
    });
  }

  // ------------------------------------------------------- entitlements and ledger

  /** Brings an employee's accrued entitlement up to date for `year` (idempotent: only the missing difference is posted). */
  private async accrueEmployee(tx: Tx, e: { id: string; companyId: string; hireDate: Date }, year: number, month: number, types: Prisma.LeaveTypeGetPayload<object>[]): Promise<number> {
    await this.lockEmployee(tx, e.id);
    let posted = 0;
    for (const t of types) {
      const target = entitledToDate(Number(t.annualDays), t.accrualMethod as 'upfront' | 'monthly', e.hireDate, year, month);
      const accrued = (await tx.leaveLedger.aggregate({ where: { employeeId: e.id, leaveTypeId: t.id, year, entryType: 'accrual' }, _sum: { days: true } }))._sum.days ?? D(0);
      const delta = round2(target - accrued.toNumber());
      if (delta <= 0) continue;
      const m = String(Math.min(12, Math.max(1, month))).padStart(2, '0'); // a future year has month 0: book it at the start of that year
      await tx.leaveLedger.create({
        data: { companyId: e.companyId, employeeId: e.id, leaveTypeId: t.id, year, entryType: 'accrual', days: D(delta), effectiveDate: toDate(`${year}-${m}-01`), note: `Accrual to ${year}-${m}` },
      });
      posted++;
    }
    return posted;
  }

  /** Accrues entitlements for every live employee of a company. Safe to run as often as you like. */
  async accrueCompany(companyId: string, year?: number): Promise<{ employees: number; entries: number }> {
    return this.prisma.withTenant({ companyId }, async (tx) => {
      const now = await this.companyNow(tx, companyId);
      const y = year ?? now.year;
      const month = y < now.year ? 12 : y > now.year ? 0 : now.month;
      const types = await tx.leaveType.findMany({ where: { isActive: true, annualDays: { gt: 0 } } });
      const employees = await tx.employee.findMany({ where: { companyId, status: { in: LIVE }, hireDate: { lte: toDate(`${y}-12-31`) } }, select: { id: true, companyId: true, hireDate: true } });
      let entries = 0;
      for (const e of employees) entries += await this.accrueEmployee(tx, e, y, month, types);
      return { employees: employees.length, entries };
    });
  }

  async accrueAll(): Promise<number> {
    const companies = await this.prisma.company.findMany({ select: { id: true } });
    let total = 0;
    for (const c of companies) total += (await this.accrueCompany(c.id)).entries;
    return total;
  }

  async accrueAs(ctx: RequestContext, meta: RequestMetadata, year?: number) {
    const result = await this.accrueCompany(ctx.companyId, year);
    await this.audit.record({ companyId: ctx.companyId, userId: ctx.userId, module: 'leave', action: 'accrue', entityType: 'company', entityId: ctx.companyId, after: { year: year ?? null, ...result }, ip: meta.ip, correlationId: meta.correlationId });
    return result;
  }

  /** Outbox consumer (integration I1): a new hire gets their entitlements without anyone doing anything. */
  async onEmployeeCreated(tx: Tx, event: OutboxEventRecord): Promise<void> {
    const employeeId = (event.payload as { employeeId?: string }).employeeId;
    if (!employeeId) return;
    const e = await tx.employee.findFirst({ where: { id: employeeId, companyId: event.companyId }, select: { id: true, companyId: true, hireDate: true, status: true } });
    if (!e || !LIVE.includes(e.status)) return;
    const now = await this.companyNow(tx, event.companyId);
    if (e.hireDate.getUTCFullYear() > now.year) return; // joins next year: nothing yet
    const types = await tx.leaveType.findMany({ where: { isActive: true, annualDays: { gt: 0 } } });
    await this.accrueEmployee(tx, e, now.year, now.month, types);
  }

  /**
   * Year-end: expires what is left of last year's balance and carries forward up to each type's limit.
   * Idempotent (guarded by a unique period key), and refused while requests for that year are still pending.
   */
  async rollover(ctx: RequestContext, meta: RequestMetadata, fromYear: number) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const now = await this.companyNow(tx, ctx.companyId);
      if (fromYear >= now.year) throw new BusinessRuleException('YEAR_NOT_ENDED', 'Only a year that has ended can be rolled over', 422);
      const pending = await tx.leaveRequest.count({ where: { companyId: ctx.companyId, status: 'pending', startDate: { gte: toDate(`${fromYear}-01-01`), lte: toDate(`${fromYear}-12-31`) } } });
      if (pending > 0) throw new BusinessRuleException('HAS_PENDING', `${pending} request(s) for ${fromYear} are still awaiting approval`, 422);

      const period = `rollover:${fromYear}`;
      const types = await tx.leaveType.findMany({ where: { isActive: true, annualDays: { gt: 0 } } });
      const employees = await tx.employee.findMany({ where: { companyId: ctx.companyId, status: { in: LIVE } }, select: { id: true } });
      let expired = D(0);
      let carried = D(0);
      for (const e of employees) {
        await this.lockEmployee(tx, e.id);
        for (const t of types) {
          if (await tx.leaveLedger.findFirst({ where: { employeeId: e.id, leaveTypeId: t.id, entryType: 'expiry', period }, select: { id: true } })) continue; // already done
          const balance = await this.balanceFor(tx, e.id, t.id, fromYear);
          if (balance.lte(0)) continue;
          const carry = Prisma.Decimal.min(balance, t.carryForwardMax);
          await tx.leaveLedger.create({ data: { companyId: ctx.companyId, employeeId: e.id, leaveTypeId: t.id, year: fromYear, entryType: 'expiry', days: balance.neg(), period, effectiveDate: toDate(`${fromYear}-12-31`), note: `Year-end ${fromYear}`, createdBy: ctx.userId } });
          expired = expired.plus(balance.minus(carry));
          if (carry.gt(0)) {
            await tx.leaveLedger.create({ data: { companyId: ctx.companyId, employeeId: e.id, leaveTypeId: t.id, year: fromYear + 1, entryType: 'carry_forward', days: carry, period, effectiveDate: toDate(`${fromYear + 1}-01-01`), note: `Carried from ${fromYear}`, createdBy: ctx.userId } });
            carried = carried.plus(carry);
          }
        }
      }
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'leave', action: 'rollover', entityType: 'company', entityId: ctx.companyId, after: { fromYear, carried: carried.toFixed(2), forfeited: expired.toFixed(2) } }));
      return { fromYear, employees: employees.length, carriedForward: carried.toFixed(2), forfeited: expired.toFixed(2) };
    });
  }

  /** Manual correction (e.g. a grant for long service). Always a new ledger entry with a reason; never an edit. */
  async adjust(ctx: RequestContext, meta: RequestMetadata, dto: AdjustLeaveDto) {
    if (dto.days === 0) throw new BusinessRuleException('INVALID_DAYS', 'Adjustment days cannot be zero', 422);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const e = await tx.employee.findFirst({ where: { id: dto.employeeId, companyId: ctx.companyId, ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}) } });
      if (!e) throw notFound('Employee');
      const t = await tx.leaveType.findFirst({ where: { id: dto.leaveTypeId } });
      if (!t) throw new BusinessRuleException('LEAVE_TYPE_NOT_FOUND', 'Leave type not found', 422);
      await this.lockEmployee(tx, e.id);
      const balance = await this.balanceFor(tx, e.id, t.id, dto.year);
      if (balance.plus(dto.days).lt(0)) throw new BusinessRuleException('NEGATIVE_BALANCE', `That would take the balance below zero (${balance.toFixed(2)} day(s) now)`, 422);
      const entry = await tx.leaveLedger.create({
        data: { companyId: ctx.companyId, employeeId: e.id, leaveTypeId: t.id, year: dto.year, entryType: 'adjustment', days: D(dto.days), effectiveDate: toDate(`${dto.year}-01-01`), note: dto.reason.trim(), createdBy: ctx.userId },
      });
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'leave', action: 'adjust', entityType: 'leave_ledger', entityId: entry.id, after: { employeeId: e.id, type: t.code, year: dto.year, days: dto.days, reason: dto.reason } }));
      return { entryId: entry.id, balance: balance.plus(dto.days).toFixed(2) };
    });
  }
}
