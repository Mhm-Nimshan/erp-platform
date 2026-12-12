import { ForbiddenException, Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { RequestContext, toTenant } from '../../common/auth/request-context';
import { auditEntry, RequestMetadata } from '../../common/auth/request-meta';
import { buildOrderBy, pageArgs, toPage } from '../../common/http/pagination';
import { advisoryLocks } from '../../database/advisory-lock';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { OutboxEventRecord } from '../outbox/outbox.service';
import { notFound } from '../rbac/guards';
import { SettingsService } from '../settings/settings.service';
import { AttendanceComputeService, LIVE, Tx } from './attendance-compute.service';
import {
  addDays, csvRow, Direction, eachIsoDate, isRealDate, localDate, localParts, parseInstant, toDate, toIso, toSecond, validateSequence, SequenceError,
} from './attendance.calc';
import {
  DailySummaryDto, ExportRecordsDto, ImportPunchesDto, ListPunchesDto, ListRecordsDto, ManualPunchDto, MissingDto, MonthlySummaryDto, RecomputeDto,
} from './dto/attendance.dto';

const MAX_RANGE_DAYS = 93;
const MAX_MISSING_DAYS = 62;
const MAX_EXPORT_ROWS = 20_000;
const MAX_RECOMPUTE_UNITS = 20_000;
const MAX_MISSING_ROWS = 5_000;

const SEQUENCE_MESSAGES: Record<SequenceError, [string, number]> = {
  ALREADY_CHECKED_IN: ['You are already checked in; check out first', 409],
  NOT_CHECKED_IN: ['There is no open check-in to close; check in first', 409],
  OUT_OF_ORDER: ['That punch does not fit the day\'s sequence of check-ins and check-outs', 409],
};

const empSelect = { id: true, employeeNo: true, firstName: true, lastName: true, userId: true, branchId: true, hireDate: true, terminationDate: true, status: true } satisfies Prisma.EmployeeSelect;
type EmpRow = Prisma.EmployeeGetPayload<{ select: typeof empSelect }>;

export const punchView = (p: Prisma.AttendancePunchGetPayload<object>) => ({
  id: p.id, employeeId: p.employeeId, punchedAt: p.punchedAt, workDate: toIso(p.workDate), direction: p.direction, source: p.source,
  deviceId: p.deviceId || null, reason: p.reason, createdAt: p.createdAt,
});

const recordInclude = { employee: { select: { id: true, employeeNo: true, firstName: true, lastName: true } } } satisfies Prisma.AttendanceRecordInclude;
type RecordRow = Prisma.AttendanceRecordGetPayload<{ include: typeof recordInclude }>;

export const recordView = (r: RecordRow) => ({
  id: r.id, employee: { id: r.employee.id, employeeNo: r.employee.employeeNo, fullName: `${r.employee.firstName} ${r.employee.lastName}` },
  date: toIso(r.date), firstIn: r.firstIn, lastOut: r.lastOut, workedMinutes: r.workedMinutes, lateMinutes: r.lateMinutes,
  earlyLeaveMinutes: r.earlyLeaveMinutes, overtimeMinutes: r.overtimeMinutes, status: r.status, source: r.source, shiftId: r.shiftId,
  leaveRequestId: r.leaveRequestId, leaveHalfDay: r.leaveHalfDay, version: r.version,
});

export type ImportOutcome = 'created' | 'duplicate' | 'rejected';
export interface ImportRowResult {
  row: number;
  employeeNo: string;
  status: ImportOutcome;
  code?: string;
  reason?: string;
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly compute: AttendanceComputeService,
  ) {}

  // ------------------------------------------------------------------ helpers

  private async ownEmployee(tx: Tx, ctx: RequestContext) {
    return tx.employee.findFirst({ where: { userId: ctx.userId, companyId: ctx.companyId }, select: empSelect });
  }

  private scope(ctx: RequestContext): Prisma.EmployeeWhereInput {
    return { companyId: ctx.companyId, ...(ctx.branchIds ? { branchId: { in: [...ctx.branchIds] } } : {}) };
  }

  /** An employee HR may act on (company + branch scope), otherwise 404. */
  private async managed(tx: Tx, ctx: RequestContext, employeeId: string): Promise<EmpRow> {
    const e = await tx.employee.findFirst({ where: { id: employeeId, ...this.scope(ctx) }, select: empSelect });
    if (!e) throw notFound('Employee');
    return e;
  }

  /** Employees see only their own data (ess.access); attendance.view widens that to the caller's branch scope. */
  private async viewer(tx: Tx, ctx: RequestContext): Promise<{ all: boolean; own: EmpRow | null }> {
    const all = ctx.permissions.has('attendance.view');
    const own = await this.ownEmployee(tx, ctx);
    if (!all && !(ctx.permissions.has('ess.access') && own)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
    return { all, own };
  }

  private async skewMs(tx: Tx, companyId: string): Promise<number> {
    return (await this.settings.getInTx<number>(tx, companyId, 'attendance.clockSkewMinutes')) * 60_000;
  }

  private assertDate(field: string, v: string): void {
    if (!isRealDate(v)) {
      throw new BusinessRuleException('VALIDATION_ERROR', `${field} is not a real calendar date`, 400);
    }
  }

  private assertRange(from: string, to: string, maxDays: number): void {
    this.assertDate('from', from);
    this.assertDate('to', to);
    if (to < from) throw new BusinessRuleException('INVALID_RANGE', 'The end date cannot be before the start date', 422);
    if (eachIsoDate(from, to).length > maxDays) throw new BusinessRuleException('RANGE_TOO_LARGE', `Choose a range of at most ${maxDays} days`, 422);
  }

  private liveOrThrow(e: EmpRow): void {
    if (!LIVE.includes(e.status)) throw new BusinessRuleException('EMPLOYEE_INACTIVE', 'This employee has left the company', 422);
  }

  /** The punch's calendar day must lie inside the employment period. */
  private employmentCheck(e: EmpRow, date: string): void {
    if (date < toIso(e.hireDate)) throw new BusinessRuleException('BEFORE_HIRE', 'That time is before the hire date', 422);
    if (e.terminationDate && date > toIso(e.terminationDate)) throw new BusinessRuleException('AFTER_TERMINATION', 'That time is after the termination date', 422);
  }

  // ------------------------------------------------------------------ self check-in / check-out

  async punchSelf(ctx: RequestContext, meta: RequestMetadata, direction: Direction) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const own = await this.ownEmployee(tx, ctx);
      if (!own) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
      this.liveOrThrow(own);
      await this.compute.lockEmployee(tx, own.id); // two simultaneous taps are processed one after the other
      const { timeZone, now } = await this.compute.companyNow(tx, ctx.companyId);
      const at = toSecond(now);
      const date = localDate(at, timeZone);
      this.employmentCheck(own, date);
      await this.assertSequence(tx, own.id, date, { at, direction });
      const punch = await tx.attendancePunch.create({
        data: { companyId: ctx.companyId, employeeId: own.id, punchedAt: at, workDate: toDate(date), direction, source: 'web', createdBy: ctx.userId },
      });
      await this.compute.recomputeDay(tx, ctx.companyId, own.id, date);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'attendance', action: direction === 'in' ? 'check_in' : 'check_out', entityType: 'attendance_punch', entityId: punch.id,
        after: { employeeId: own.id, punchedAt: at.toISOString(), direction, source: 'web' },
      }));
      return { punch: punchView(punch), ...(await this.todayState(tx, own.id, date)) };
    });
  }

  private async assertSequence(tx: Tx, employeeId: string, date: string, candidate: { at: Date; direction: Direction }): Promise<void> {
    const existing = await tx.attendancePunch.findMany({ where: { employeeId, workDate: toDate(date) }, select: { punchedAt: true, direction: true } });
    const err = validateSequence(existing.map((p) => ({ at: p.punchedAt, direction: p.direction as Direction })), candidate);
    if (err) throw new BusinessRuleException(err, SEQUENCE_MESSAGES[err][0], SEQUENCE_MESSAGES[err][1]);
  }

  private async todayState(tx: Tx, employeeId: string, date: string) {
    const [punches, record] = await Promise.all([
      tx.attendancePunch.findMany({ where: { employeeId, workDate: toDate(date) }, orderBy: { punchedAt: 'asc' } }),
      tx.attendanceRecord.findFirst({ where: { employeeId, date: toDate(date) }, include: recordInclude }),
    ]);
    const last = punches[punches.length - 1];
    return {
      date, state: !last ? 'not_started' : last.direction === 'in' ? 'checked_in' : 'checked_out',
      punches: punches.map(punchView), record: record ? recordView(record) : null,
    };
  }

  /** The caller's own day: what they can do next and what has been recorded. */
  async myToday(ctx: RequestContext) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const own = await this.ownEmployee(tx, ctx);
      if (!own) throw new BusinessRuleException('NO_EMPLOYEE_RECORD', 'No employee record is linked to your login', 404);
      const { timeZone, now } = await this.compute.companyNow(tx, ctx.companyId);
      const date = localDate(now, timeZone);
      const cal = await this.compute.calendar(tx, ctx.companyId, date, date);
      const periods = (await this.compute.assignments(tx, [own.id], date, date)).get(own.id) ?? [];
      const { shift, kind } = this.compute.dayContext(periods, cal, date);
      return {
        employeeId: own.id, ...(await this.todayState(tx, own.id, date)), dayKind: kind,
        shift: shift ? { id: shift.id, name: shift.name, startTime: shift.startTime, endTime: shift.endTime } : null,
      };
    });
  }

  // ------------------------------------------------------------------ HR manual entry

  async manualPunch(ctx: RequestContext, meta: RequestMetadata, dto: ManualPunchDto) {
    const at0 = parseInstant(dto.timestamp);
    if (!at0) {
      throw new BusinessRuleException('VALIDATION_ERROR', 'timestamp must be an ISO 8601 time with an offset, e.g. 2026-03-02T08:30:00+05:30', 400);
    }
    const reason = dto.reason.trim();
    if (reason.length < 3) throw new BusinessRuleException('VALIDATION_ERROR', 'A reason is required for a manual entry', 400);
    const at = toSecond(at0);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const e = await this.managed(tx, ctx, dto.employeeId);
      this.liveOrThrow(e);
      await this.compute.lockEmployee(tx, e.id);
      const { timeZone, now } = await this.compute.companyNow(tx, ctx.companyId);
      if (at.getTime() > now.getTime() + (await this.skewMs(tx, ctx.companyId))) throw new BusinessRuleException('FUTURE_TIMESTAMP', 'A punch cannot be in the future', 422);
      const date = localDate(at, timeZone);
      this.employmentCheck(e, date);
      if (await tx.attendancePunch.findFirst({ where: { employeeId: e.id, punchedAt: at, direction: dto.direction, deviceId: '' }, select: { id: true } })) {
        throw new BusinessRuleException('DUPLICATE_PUNCH', 'That punch already exists', 409);
      }
      await this.assertSequence(tx, e.id, date, { at, direction: dto.direction });
      const punch = await tx.attendancePunch.create({
        data: { companyId: ctx.companyId, employeeId: e.id, punchedAt: at, workDate: toDate(date), direction: dto.direction, source: 'manual', reason, createdBy: ctx.userId },
      });
      const stats = await this.compute.recomputeDay(tx, ctx.companyId, e.id, date);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'attendance', action: 'manual_punch', entityType: 'attendance_punch', entityId: punch.id,
        after: { employeeId: e.id, employeeNo: e.employeeNo, punchedAt: at.toISOString(), direction: dto.direction, reason, recomputed: stats },
      }));
      return punchView(punch);
    });
  }

  // ------------------------------------------------------------------ biometric import

  /**
   * Idempotent bulk import. Each row is judged on its own: created, duplicate (same employee, instant, direction and
   * device already stored) or rejected with a reason. One bad row never fails the batch, and re-sending a file is safe.
   */
  async importPunches(ctx: RequestContext, meta: RequestMetadata, dto: ImportPunchesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      // Two imports of overlapping files would otherwise deadlock on each other's unique-key locks. Imports are batch jobs,
      // so one at a time per company is fine; the second waits, then reports the first one's rows as duplicates.
      await advisoryLocks(tx, [`attendance-import:${ctx.companyId}`]);
      const { timeZone, now } = await this.compute.companyNow(tx, ctx.companyId);
      const limit = now.getTime() + (await this.skewMs(tx, ctx.companyId));
      const numbers = [...new Set(dto.punches.map((r) => r.employeeNo.trim()))];
      const employees = new Map((await tx.employee.findMany({ where: { employeeNo: { in: numbers }, ...this.scope(ctx) }, select: empSelect })).map((e) => [e.employeeNo, e]));
      const defaultDevice = dto.deviceId?.trim() ?? '';

      const results: ImportRowResult[] = [];
      const touched = new Map<string, { from: string; to: string }>();
      for (const [i, r] of dto.punches.entries()) {
        const base = { row: i + 1, employeeNo: r.employeeNo };
        const reject = (code: string, reason: string) => results.push({ ...base, status: 'rejected', code, reason });
        const e = employees.get(r.employeeNo.trim());
        if (!e) { reject('UNKNOWN_EMPLOYEE', `Unknown employee number "${r.employeeNo}"`); continue; }
        if (r.direction !== 'in' && r.direction !== 'out') { reject('INVALID_DIRECTION', 'direction must be "in" or "out"'); continue; }
        const parsed = parseInstant(r.timestamp);
        if (!parsed) { reject('INVALID_TIMESTAMP', 'timestamp must be ISO 8601 with an offset, e.g. 2026-03-02T08:30:00+05:30'); continue; }
        const at = toSecond(parsed);
        if (at.getTime() > limit) { reject('FUTURE_TIMESTAMP', 'The timestamp is in the future'); continue; }
        if (!LIVE.includes(e.status)) { reject('EMPLOYEE_INACTIVE', 'This employee has left the company'); continue; }
        const date = localDate(at, timeZone);
        if (date < toIso(e.hireDate)) { reject('BEFORE_HIRE', 'The timestamp is before the hire date'); continue; }
        if (e.terminationDate && date > toIso(e.terminationDate)) { reject('AFTER_TERMINATION', 'The timestamp is after the termination date'); continue; }

        const deviceId = (r.deviceId?.trim() || defaultDevice).slice(0, 80);
        // The unique key decides (employee, instant, direction, device), so concurrent imports of the same file cannot
        // double-insert. MySQL does not abort the transaction on a duplicate-key error, so we just catch it.
        const created = await tx.attendancePunch
          .create({
            data: {
              companyId: ctx.companyId, employeeId: e.id, punchedAt: at, workDate: toDate(date), direction: r.direction,
              source: 'biometric', deviceId, createdBy: ctx.userId,
            },
            select: { id: true },
          })
          .catch((err: unknown) => {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
            throw err;
          });
        if (!created) {
          results.push({ ...base, status: 'duplicate' });
          continue;
        }
        results.push({ ...base, status: 'created' });
        const t = touched.get(e.id);
        touched.set(e.id, { from: t && t.from < date ? t.from : date, to: t && t.to > date ? t.to : date });
      }

      for (const id of [...touched.keys()].sort()) {
        const t = touched.get(id)!;
        await this.compute.recomputeRange(tx, ctx.companyId, id, t.from, t.to);
      }
      const count = (s: ImportOutcome) => results.filter((x) => x.status === s).length;
      const summary = { received: dto.punches.length, created: count('created'), duplicate: count('duplicate'), rejected: count('rejected') };
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, {
        module: 'attendance', action: 'import', entityType: 'attendance_punch', after: { ...summary, deviceId: defaultDevice || null, employees: touched.size },
      }));
      return { ...summary, results };
    });
  }

  // ------------------------------------------------------------------ queries

  async listPunches(ctx: RequestContext, q: ListPunchesDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { all, own } = await this.viewer(tx, ctx);
      if (q.employeeId && !all && q.employeeId !== own?.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
      for (const [f, v] of [['from', q.from], ['to', q.to]] as const) if (v) this.assertDate(f, v);
      const where: Prisma.AttendancePunchWhereInput = {
        companyId: ctx.companyId,
        ...(all ? (ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}) : { employeeId: own!.id }),
        ...(q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.source ? { source: q.source } : {}),
        ...(q.from || q.to ? { workDate: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
      };
      const items = await tx.attendancePunch.findMany({ where, orderBy: buildOrderBy(q.sort, ['punchedAt', 'workDate', 'createdAt'], '-punchedAt'), ...pageArgs(q) });
      return toPage(items.map(punchView), await tx.attendancePunch.count({ where }), q);
    });
  }

  async listRecords(ctx: RequestContext, q: ListRecordsDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { all, own } = await this.viewer(tx, ctx);
      if (q.employeeId && !all && q.employeeId !== own?.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
      for (const [f, v] of [['from', q.from], ['to', q.to]] as const) if (v) this.assertDate(f, v);
      const where = this.recordWhere(ctx, all, own, q);
      const items = await tx.attendanceRecord.findMany({
        where, include: recordInclude, orderBy: buildOrderBy(q.sort, ['date', 'status', 'workedMinutes', 'lateMinutes', 'overtimeMinutes'], '-date'), ...pageArgs(q),
      });
      return toPage(items.map(recordView), await tx.attendanceRecord.count({ where }), q);
    });
  }

  private recordWhere(ctx: RequestContext, all: boolean, own: EmpRow | null, q: { employeeId?: string; from?: string; to?: string; status?: string }): Prisma.AttendanceRecordWhereInput {
    return {
      companyId: ctx.companyId,
      ...(all ? (ctx.branchIds ? { employee: { branchId: { in: [...ctx.branchIds] } } } : {}) : { employeeId: own!.id }),
      ...(q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.status ? { status: q.status } : {}),
      ...(q.from || q.to ? { date: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {}),
    };
  }

  /** Counts for one day across everyone in the caller's scope. */
  async dailySummary(ctx: RequestContext, q: DailySummaryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { today } = await this.compute.companyNow(tx, ctx.companyId);
      const date = q.date ?? today;
      this.assertDate('date', date);
      const cal = await this.compute.calendar(tx, ctx.companyId, date, date);
      const employees = await tx.employee.findMany({
        where: { ...this.scope(ctx), hireDate: { lte: toDate(date) }, OR: [{ terminationDate: null }, { terminationDate: { gte: toDate(date) } }] },
        select: { id: true },
      });
      const ids = employees.map((e) => e.id);
      const [records, periods] = await Promise.all([
        tx.attendanceRecord.findMany({ where: { companyId: ctx.companyId, date: toDate(date), employeeId: { in: ids } } }),
        this.compute.assignments(tx, ids, date, date),
      ]);
      const byEmp = new Map(records.map((r) => [r.employeeId, r]));
      const totals = { employees: ids.length, working: 0, present: 0, late: 0, halfDay: 0, onLeave: 0, absent: 0, missing: 0, holiday: 0, weekend: 0, workedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0 };
      for (const id of ids) {
        const { kind } = this.compute.dayContext(periods.get(id) ?? [], cal, date);
        const r = byEmp.get(id);
        if (kind === 'working') totals.working++;
        if (!r) {
          if (kind === 'holiday') totals.holiday++;
          else if (kind === 'weekend') totals.weekend++;
          else if (date < today) totals.missing++;
          continue;
        }
        if (r.status === 'present') totals.present++;
        else if (r.status === 'late') totals.late++;
        else if (r.status === 'half_day') totals.halfDay++;
        else if (r.status === 'on_leave') totals.onLeave++;
        else if (r.status === 'absent') totals.absent++;
        else if (r.status === 'holiday') totals.holiday++;
        else if (r.status === 'weekend') totals.weekend++;
        totals.workedMinutes += r.workedMinutes;
        totals.lateMinutes += r.lateMinutes;
        totals.earlyLeaveMinutes += r.earlyLeaveMinutes;
        totals.overtimeMinutes += r.overtimeMinutes;
      }
      return { date, ...totals };
    });
  }

  /** Per-employee month: employees see their own, attendance.view sees everyone in scope (paginated). */
  async monthlyReport(ctx: RequestContext, q: MonthlySummaryDto) {
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const { all, own } = await this.viewer(tx, ctx);
      if (q.employeeId && !all && q.employeeId !== own?.id) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
      const { today } = await this.compute.companyNow(tx, ctx.companyId);
      const year = q.year ?? Number(today.slice(0, 4));
      const month = q.month ?? Number(today.slice(5, 7));
      const where: Prisma.EmployeeWhereInput = all
        ? { ...this.scope(ctx), ...(q.employeeId ? { id: q.employeeId } : {}) }
        : { id: own!.id, companyId: ctx.companyId };
      const [employees, total] = await Promise.all([
        tx.employee.findMany({ where, select: empSelect, orderBy: { employeeNo: 'asc' }, ...pageArgs(q) }),
        tx.employee.count({ where }),
      ]);
      const { from, to, summaries } = await this.compute.monthlySummaries(tx, ctx.companyId, employees, year, month);
      const items = employees.map((e) => ({
        employee: { id: e.id, employeeNo: e.employeeNo, fullName: `${e.firstName} ${e.lastName}` }, year, month, from, to, ...summaries.get(e.id)!,
      }));
      return toPage(items, total, q);
    });
  }

  /** Public API for payroll: call inside your own tenant transaction. */
  monthlySummary(tx: Tx, employeeId: string, year: number, month: number) {
    return this.compute.monthlySummary(tx, employeeId, year, month);
  }

  // ------------------------------------------------------------------ missing attendance

  /**
   * Working days (already over) on which nobody recorded anything for an employee, e.g. a forgotten check-in. Public API
   * for scheduled jobs: `detectMissingForCompany` opens its own tenant transaction.
   */
  async detectMissing(tx: Tx, companyId: string, from: string, to: string, branchIds: readonly string[] | null = null) {
    const { today } = await this.compute.companyNow(tx, companyId);
    const last = addDays(today, -1) < to ? addDays(today, -1) : to; // today is not over yet
    const rows: { employeeId: string; employeeNo: string; fullName: string; date: string }[] = [];
    if (last < from) return { from, to: last, rows, truncated: false };
    const cal = await this.compute.calendar(tx, companyId, from, last);
    const employees = await tx.employee.findMany({
      where: { companyId, hireDate: { lte: toDate(last) }, OR: [{ terminationDate: null }, { terminationDate: { gte: toDate(from) } }], ...(branchIds ? { branchId: { in: [...branchIds] } } : {}) },
      select: empSelect, orderBy: { employeeNo: 'asc' },
    });
    const ids = employees.map((e) => e.id);
    const [periods, records] = await Promise.all([
      this.compute.assignments(tx, ids, from, last),
      tx.attendanceRecord.findMany({ where: { companyId, employeeId: { in: ids }, date: { gte: toDate(from), lte: toDate(last) } }, select: { employeeId: true, date: true } }),
    ]);
    const have = new Set(records.map((r) => `${r.employeeId}|${toIso(r.date)}`));
    let truncated = false;
    outer: for (const e of employees) {
      const list = periods.get(e.id) ?? [];
      const hire = toIso(e.hireDate);
      const end = e.terminationDate ? toIso(e.terminationDate) : null;
      for (const date of eachIsoDate(from, last)) {
        if (date < hire || (end && date > end)) continue;
        if (this.compute.dayContext(list, cal, date).kind !== 'working' || have.has(`${e.id}|${date}`)) continue;
        if (rows.length >= MAX_MISSING_ROWS) { truncated = true; break outer; }
        rows.push({ employeeId: e.id, employeeNo: e.employeeNo, fullName: `${e.firstName} ${e.lastName}`, date });
      }
    }
    return { from, to: last, rows, truncated };
  }

  /** Scheduled-job entry point: detection for a whole company without a request context. */
  detectMissingForCompany(companyId: string, from: string, to: string) {
    return this.prisma.withTenant({ companyId }, (tx) => this.detectMissing(tx, companyId, from, to));
  }

  async missing(ctx: RequestContext, q: MissingDto) {
    this.assertRange(q.from, q.to, MAX_MISSING_DAYS);
    return this.prisma.withTenant(toTenant(ctx), (tx) => this.detectMissing(tx, ctx.companyId, q.from, q.to, ctx.branchIds));
  }

  /** Records the detected gaps as explicit "absent" days (source system). Idempotent. Also the entry point for a nightly job. */
  async markAbsentInTx(tx: Tx, companyId: string, from: string, to: string, branchIds: readonly string[] | null = null): Promise<{ marked: number; truncated: boolean }> {
    const found = await this.detectMissing(tx, companyId, from, to, branchIds);
    if (found.rows.length === 0) return { marked: 0, truncated: found.truncated };
    const created = await tx.attendanceRecord.createMany({
      data: found.rows.map((r) => ({ companyId, employeeId: r.employeeId, date: toDate(r.date), status: 'absent', source: 'system' })),
      skipDuplicates: true,
    });
    return { marked: created.count, truncated: found.truncated };
  }

  markAbsentForCompany(companyId: string, from: string, to: string) {
    return this.prisma.withTenant({ companyId }, (tx) => this.markAbsentInTx(tx, companyId, from, to));
  }

  async markAbsent(ctx: RequestContext, meta: RequestMetadata, q: MissingDto) {
    this.assertRange(q.from, q.to, MAX_MISSING_DAYS);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const r = await this.markAbsentInTx(tx, ctx.companyId, q.from, q.to, ctx.branchIds);
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'attendance', action: 'mark_absent', entityType: 'attendance_record', after: { from: q.from, to: q.to, ...r } }));
      return r;
    });
  }

  // ------------------------------------------------------------------ recompute

  async recompute(ctx: RequestContext, meta: RequestMetadata, dto: RecomputeDto) {
    this.assertRange(dto.from, dto.to, MAX_RANGE_DAYS);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      const employees = dto.employeeId
        ? [await this.managed(tx, ctx, dto.employeeId)]
        : await tx.employee.findMany({ where: { ...this.scope(ctx), status: { in: LIVE } }, select: empSelect, orderBy: { id: 'asc' } });
      const days = eachIsoDate(dto.from, dto.to).length;
      if (employees.length * days > MAX_RECOMPUTE_UNITS) {
        throw new BusinessRuleException('RANGE_TOO_LARGE', 'That is too many employee-days for one request; narrow the dates or pick an employee', 422);
      }
      const cal = await this.compute.calendar(tx, ctx.companyId, dto.from, dto.to);
      const total = { employees: employees.length, created: 0, updated: 0, deleted: 0, unchanged: 0 };
      for (const e of employees) {
        const s = await this.compute.recomputeRange(tx, ctx.companyId, e.id, dto.from, dto.to, undefined, cal);
        total.created += s.created; total.updated += s.updated; total.deleted += s.deleted; total.unchanged += s.unchanged;
      }
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'attendance', action: 'recompute', entityType: 'attendance_record', after: { from: dto.from, to: dto.to, employeeId: dto.employeeId ?? null, ...total } }));
      return total;
    });
  }

  // ------------------------------------------------------------------ CSV export

  async exportCsv(ctx: RequestContext, meta: RequestMetadata, q: ExportRecordsDto): Promise<{ filename: string; csv: string }> {
    this.assertRange(q.from, q.to, MAX_RANGE_DAYS);
    return this.prisma.withTenant(toTenant(ctx), async (tx) => {
      if (!ctx.permissions.has('attendance.view')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Access denied' });
      const { timeZone } = await this.compute.companyNow(tx, ctx.companyId);
      const where = this.recordWhere(ctx, true, null, q);
      const rows = await tx.attendanceRecord.findMany({
        where, include: recordInclude, orderBy: [{ date: 'asc' }, { employee: { employeeNo: 'asc' } }], take: MAX_EXPORT_ROWS + 1,
      });
      if (rows.length > MAX_EXPORT_ROWS) throw new BusinessRuleException('TOO_MANY_ROWS', `The export is limited to ${MAX_EXPORT_ROWS} rows; narrow the dates or pick an employee`, 422);
      const hhmm = (d: Date | null) => {
        if (!d) return '';
        const m = localParts(d, timeZone).minutes;
        return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      };
      const lines = [csvRow(['employee_no', 'employee_name', 'date', 'status', 'first_in', 'last_out', 'worked_minutes', 'late_minutes', 'early_leave_minutes', 'overtime_minutes', 'source'])];
      for (const r of rows) {
        lines.push(csvRow([
          r.employee.employeeNo, `${r.employee.firstName} ${r.employee.lastName}`, toIso(r.date), r.status, hhmm(r.firstIn), hhmm(r.lastOut),
          r.workedMinutes, r.lateMinutes, r.earlyLeaveMinutes, r.overtimeMinutes, r.source,
        ]));
      }
      await this.audit.recordInTx(tx, auditEntry(ctx, meta, { module: 'attendance', action: 'export', entityType: 'attendance_record', after: { from: q.from, to: q.to, employeeId: q.employeeId ?? null, rows: rows.length } }));
      return { filename: `attendance_${q.from}_${q.to}.csv`, csv: `${lines.join('\r\n')}\r\n` };
    });
  }

  // ------------------------------------------------------------------ outbox consumers (leave integration)

  /** leave.approved: the covered working days become on_leave (a half day keeps the punch-based status). Idempotent. */
  async onLeaveApproved(tx: Tx, event: OutboxEventRecord): Promise<void> {
    const p = event.payload as { requestId?: string; employeeId?: string; startDate?: string; endDate?: string; halfDay?: string | null };
    if (!p.requestId || !p.employeeId || !p.startDate || !p.endDate || !isRealDate(p.startDate) || !isRealDate(p.endDate)) return;
    if (!(await tx.employee.findFirst({ where: { id: p.employeeId, companyId: event.companyId }, select: { id: true } }))) return;
    await this.compute.recomputeRange(tx, event.companyId, p.employeeId, p.startDate, p.endDate, { requestId: p.requestId, half: !!p.halfDay, mode: 'set' });
  }

  /** leave.cancelled: the days it covered lose the marker and fall back to what the punches say. Idempotent. */
  async onLeaveCancelled(tx: Tx, event: OutboxEventRecord): Promise<void> {
    const p = event.payload as { requestId?: string; employeeId?: string; startDate?: string; endDate?: string };
    if (!p.requestId || !p.employeeId || !p.startDate || !p.endDate || !isRealDate(p.startDate) || !isRealDate(p.endDate)) return;
    if (!(await tx.employee.findFirst({ where: { id: p.employeeId, companyId: event.companyId }, select: { id: true } }))) return;
    await this.compute.recomputeRange(tx, event.companyId, p.employeeId, p.startDate, p.endDate, { requestId: p.requestId, half: false, mode: 'clear' });
  }
}

