import { Injectable } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import { Prisma } from '../../generated/prisma/client';
import { LeaveConfigService } from '../leave/leave-config.service';
import { dayNumber } from '../leave/leave.calendar';
import { notFound } from '../rbac/guards';
import { SettingsService } from '../settings/settings.service';
import {
  computeDay, DayKind, dayKind, DayResult, eachIsoDate, localDate, monthRange, pickPeriod, ShiftRules, SummaryRecord, summarizeDays, MonthSummary, toDate, toIso,
} from './attendance.calc';

export type Tx = Prisma.TransactionClient;
type ShiftRow = Prisma.ShiftGetPayload<object>;

export const LIVE = ['active', 'suspended'];

export interface CompanyCalendar {
  timeZone: string;
  /** The company's current calendar date. */
  today: string;
  weekend: Set<number>;
  holidays: Set<string>;
}

export interface AssignmentPeriod {
  validFrom: string;
  validTo: string | null;
  shift: ShiftRow;
}

/** `working_days` is a JSON array of weekday numbers (0 = Sunday); MySQL has no native int[] column. */
export const workingDaysOf = (v: Prisma.JsonValue): number[] => (Array.isArray(v) ? v.map(Number) : []);

export const shiftRules = (s: ShiftRow): ShiftRules => ({
  startTime: s.startTime, endTime: s.endTime, breakMinutes: s.breakMinutes, lateGraceMinutes: s.lateGraceMinutes, earlyGraceMinutes: s.earlyGraceMinutes,
  overtimeAfterMinutes: s.overtimeAfterMinutes, minOvertimeMinutes: s.minOvertimeMinutes, halfDayBelowMinutes: s.halfDayBelowMinutes, workingDays: workingDaysOf(s.workingDays),
});

export interface Coverage {
  requestId: string;
  half: boolean;
  mode: 'set' | 'clear';
}

export interface RecomputeStats {
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
}

/**
 * Turns raw punches, the assigned shift, approved corrections and approved leave into one attendance record per
 * employee per day. Everything here runs inside the caller's transaction and is idempotent: running it twice gives the
 * same rows (and does not bump versions when nothing changed).
 */
@Injectable()
export class AttendanceComputeService {
  constructor(
    private readonly settings: SettingsService,
    private readonly leaveConfig: LeaveConfigService,
  ) {}

  async companyNow(tx: Tx, companyId: string): Promise<{ timeZone: string; today: string; now: Date }> {
    const c = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { timezone: true } });
    const now = new Date();
    return { timeZone: c.timezone, today: localDate(now, c.timezone), now };
  }

  async calendar(tx: Tx, companyId: string, from: string, to: string): Promise<CompanyCalendar> {
    const [{ timeZone, today }, names, holidays] = await Promise.all([
      this.companyNow(tx, companyId),
      this.settings.getInTx<string[]>(tx, companyId, 'leave.weekendDays'),
      this.leaveConfig.holidaySet(tx, toDate(from), toDate(to)),
    ]);
    return { timeZone, today, weekend: new Set(names.map(dayNumber)), holidays };
  }

  async lockEmployee(tx: Tx, id: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${id} FOR UPDATE`;
  }

  async assignments(tx: Tx, employeeIds: string[], from: string, to: string): Promise<Map<string, AssignmentPeriod[]>> {
    const rows = await tx.shiftAssignment.findMany({
      where: { employeeId: { in: employeeIds }, validFrom: { lte: toDate(to) }, OR: [{ validTo: null }, { validTo: { gte: toDate(from) } }] },
      include: { shift: true },
      orderBy: { validFrom: 'asc' },
    });
    const out = new Map<string, AssignmentPeriod[]>();
    for (const r of rows) {
      const list = out.get(r.employeeId) ?? [];
      list.push({ validFrom: toIso(r.validFrom), validTo: r.validTo ? toIso(r.validTo) : null, shift: r.shift });
      out.set(r.employeeId, list);
    }
    return out;
  }

  /** Shift and day kind for one date. */
  dayContext(periods: readonly AssignmentPeriod[], cal: CompanyCalendar, date: string): { shift: ShiftRow | null; kind: DayKind } {
    const shift = pickPeriod(periods, date)?.shift ?? null;
    return { shift, kind: dayKind(date, shift ? workingDaysOf(shift.workingDays) : null, cal.weekend, cal.holidays) };
  }

  /**
   * Recomputes the records of one employee for an inclusive date range. Days before the hire date or after the
   * termination date are ignored. `coverage` (used by the leave integration) marks or unmarks approved leave on the
   * working days of the range in the same pass.
   */
  async recomputeRange(tx: Tx, companyId: string, employeeId: string, from: string, to: string, coverage?: Coverage, calIn?: CompanyCalendar): Promise<RecomputeStats> {
    const stats: RecomputeStats = { created: 0, updated: 0, deleted: 0, unchanged: 0 };
    await this.lockEmployee(tx, employeeId);
    const emp = await tx.employee.findFirst({ where: { id: employeeId, companyId }, select: { hireDate: true, terminationDate: true } });
    if (!emp) throw notFound('Employee');
    const start = toIso(emp.hireDate) > from ? toIso(emp.hireDate) : from;
    const end = emp.terminationDate && toIso(emp.terminationDate) < to ? toIso(emp.terminationDate) : to;
    if (start > end) return stats;

    const cal = calIn ?? (await this.calendar(tx, companyId, start, end));
    const [periodsMap, punches, corrections, existing] = await Promise.all([
      this.assignments(tx, [employeeId], start, end),
      tx.attendancePunch.findMany({ where: { employeeId, workDate: { gte: toDate(start), lte: toDate(end) } }, select: { punchedAt: true, direction: true, workDate: true } }),
      tx.attendanceCorrection.findMany({ where: { employeeId, status: 'approved', date: { gte: toDate(start), lte: toDate(end) } }, orderBy: [{ decidedAt: 'asc' }, { createdAt: 'asc' }] }),
      tx.attendanceRecord.findMany({ where: { employeeId, date: { gte: toDate(start), lte: toDate(end) } } }),
    ]);
    const periods = periodsMap.get(employeeId) ?? [];
    const punchesByDate = new Map<string, { at: Date; direction: 'in' | 'out' }[]>();
    for (const p of punches) {
      const k = toIso(p.workDate);
      const list = punchesByDate.get(k) ?? [];
      list.push({ at: p.punchedAt, direction: p.direction as 'in' | 'out' });
      punchesByDate.set(k, list);
    }
    const overrides = new Map<string, { in: Date | null; out: Date | null }>();
    for (const c of corrections) overrides.set(toIso(c.date), { in: c.proposedIn, out: c.proposedOut }); // the latest decision wins
    const records = new Map(existing.map((r) => [toIso(r.date), r]));

    for (const date of eachIsoDate(start, end)) {
      const { shift, kind } = this.dayContext(periods, cal, date);
      const prev = records.get(date);
      let leaveId = prev?.leaveRequestId ?? null;
      let half = prev?.leaveHalfDay ?? false;
      if (coverage?.mode === 'set' && kind === 'working') {
        leaveId = coverage.requestId;
        half = coverage.half;
      } else if (coverage?.mode === 'clear' && leaveId === coverage.requestId) {
        leaveId = null;
        half = false;
      }
      const res = computeDay({
        date, timeZone: cal.timeZone, punches: punchesByDate.get(date) ?? [], shift: shift ? shiftRules(shift) : null, kind,
        override: overrides.get(date) ?? null, onLeave: leaveId !== null && !half,
      });
      const hasActivity = res.firstIn !== null || res.lastOut !== null;
      if (leaveId !== null && half && !hasActivity && res.status === 'absent') {
        res.status = 'half_day'; // a half day of approved leave and nothing else recorded
        res.source = 'leave';
      }

      if (!hasActivity && leaveId === null) {
        // Nothing happened that day. A day someone explicitly marked absent stays so; anything else disappears.
        if (prev?.source === 'system' && res.status === 'absent') {
          await this.write(tx, companyId, employeeId, date, res, shift?.id ?? null, null, false, prev, stats);
        } else if (prev) {
          await tx.attendanceRecord.delete({ where: { id: prev.id } });
          stats.deleted++;
        }
        continue;
      }
      await this.write(tx, companyId, employeeId, date, res, shift?.id ?? null, leaveId, half, prev, stats);
    }
    return stats;
  }

  private async write(
    tx: Tx, companyId: string, employeeId: string, date: string, r: DayResult, shiftId: string | null, leaveId: string | null, half: boolean,
    prev: Prisma.AttendanceRecordGetPayload<object> | undefined, stats: RecomputeStats,
  ): Promise<void> {
    const data = {
      firstIn: r.firstIn, lastOut: r.lastOut, workedMinutes: r.workedMinutes, lateMinutes: r.lateMinutes, earlyLeaveMinutes: r.earlyLeaveMinutes,
      overtimeMinutes: r.overtimeMinutes, status: r.status, source: r.source, shiftId, leaveRequestId: leaveId, leaveHalfDay: half,
    };
    if (!prev) {
      await tx.attendanceRecord.create({ data: { companyId, employeeId, date: toDate(date), ...data } });
      stats.created++;
      return;
    }
    const same =
      prev.firstIn?.getTime() === data.firstIn?.getTime() && prev.lastOut?.getTime() === data.lastOut?.getTime() && prev.workedMinutes === data.workedMinutes &&
      prev.lateMinutes === data.lateMinutes && prev.earlyLeaveMinutes === data.earlyLeaveMinutes && prev.overtimeMinutes === data.overtimeMinutes &&
      prev.status === data.status && prev.source === data.source && prev.shiftId === data.shiftId && prev.leaveRequestId === data.leaveRequestId && prev.leaveHalfDay === data.leaveHalfDay;
    if (same) {
      stats.unchanged++;
      return;
    }
    await tx.attendanceRecord.update({ where: { id: prev.id }, data: { ...data, version: { increment: 1 } } });
    stats.updated++;
  }

  /** Recomputes a single day. */
  async recomputeDay(tx: Tx, companyId: string, employeeId: string, date: string): Promise<RecomputeStats> {
    return this.recomputeRange(tx, companyId, employeeId, date, date);
  }

  // ------------------------------------------------------------------------------------------ summaries

  /**
   * One employee's month: counts of each kind of day and minute totals. Public API for payroll (call it inside your own
   * tenant transaction). The employee must exist in the transaction's company; nothing here reads another company.
   */
  async monthlySummary(tx: Tx, employeeId: string, year: number, month: number): Promise<MonthSummary & { employeeId: string; year: number; month: number; from: string; to: string }> {
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12 || year < 2000 || year > 2100) {
      throw new BusinessRuleException('INVALID_PERIOD', 'Choose a year between 2000 and 2100 and a month between 1 and 12', 422);
    }
    const emp = await tx.employee.findFirst({ where: { id: employeeId }, select: { id: true, companyId: true, hireDate: true, terminationDate: true } });
    if (!emp) throw notFound('Employee');
    const { from, to } = monthRange(year, month);
    const cal = await this.calendar(tx, emp.companyId, from, to);
    return { employeeId, year, month, from, to, ...(await this.summarizeEmployee(tx, emp, from, to, cal)) };
  }

  private async summarizeEmployee(tx: Tx, emp: { id: string; hireDate: Date; terminationDate: Date | null }, from: string, to: string, cal: CompanyCalendar): Promise<MonthSummary> {
    const start = toIso(emp.hireDate) > from ? toIso(emp.hireDate) : from;
    const end = emp.terminationDate && toIso(emp.terminationDate) < to ? toIso(emp.terminationDate) : to;
    if (start > end) return summarizeDays([], cal.today);
    const [periods, rows] = await Promise.all([
      this.assignments(tx, [emp.id], start, end),
      tx.attendanceRecord.findMany({ where: { employeeId: emp.id, date: { gte: toDate(start), lte: toDate(end) } } }),
    ]);
    const byDate = new Map(rows.map((r) => [toIso(r.date), r]));
    const list = periods.get(emp.id) ?? [];
    const days = eachIsoDate(start, end).map((date) => {
      const r = byDate.get(date);
      const record: SummaryRecord | null = r ? { status: r.status as SummaryRecord['status'], workedMinutes: r.workedMinutes, lateMinutes: r.lateMinutes, earlyLeaveMinutes: r.earlyLeaveMinutes, overtimeMinutes: r.overtimeMinutes } : null;
      return { date, kind: this.dayContext(list, cal, date).kind, record };
    });
    return summarizeDays(days, cal.today);
  }

  /** Monthly summaries for many employees at once (same numbers as `monthlySummary`). */
  async monthlySummaries(tx: Tx, companyId: string, employees: { id: string; hireDate: Date; terminationDate: Date | null }[], year: number, month: number) {
    const { from, to } = monthRange(year, month);
    const cal = await this.calendar(tx, companyId, from, to);
    const out = new Map<string, MonthSummary>();
    for (const e of employees) out.set(e.id, await this.summarizeEmployee(tx, e, from, to, cal));
    return { from, to, summaries: out };
  }
}
