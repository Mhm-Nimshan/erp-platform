/**
 * Pure attendance logic: no database, no clock. Everything is a function of its arguments so it can be unit tested
 * exhaustively. Calendar dates are YYYY-MM-DD strings; instants are Date; the company time zone is an IANA name.
 */

export const MINUTE = 60_000;
const DAY_MS = 86_400_000;

export type Direction = 'in' | 'out';
export type DayStatus = 'present' | 'absent' | 'late' | 'half_day' | 'on_leave' | 'holiday' | 'weekend';
export type DayKind = 'working' | 'weekend' | 'holiday';

export interface ShiftRules {
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyGraceMinutes: number;
  overtimeAfterMinutes: number | null;
  minOvertimeMinutes: number;
  halfDayBelowMinutes: number | null;
  workingDays: readonly number[]; // 0 = Sunday
}

export interface PunchLite {
  at: Date;
  direction: Direction;
}

// ------------------------------------------------------------------------------------------------ time zones

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(timeZone: string): Intl.DateTimeFormat {
  let f = fmtCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    fmtCache.set(timeZone, f);
  }
  return f;
}

/** Local calendar date and clock of an instant in a time zone. */
export function localParts(at: Date, timeZone: string): { date: string; minutes: number } {
  const p: Record<string, string> = {};
  for (const part of fmt(timeZone).formatToParts(at)) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const localDate = (at: Date, timeZone: string): string => localParts(at, timeZone).date;

/** Offset (ms) of the zone from UTC at an instant: local wall clock minus UTC. */
function zoneOffsetMs(at: Date, timeZone: string): number {
  const p: Record<string, string> = {};
  for (const part of fmt(timeZone).formatToParts(at)) p[part.type] = part.value;
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant at which the wall clock in `timeZone` reads `date` `HH:MM`. (Ambiguous/skipped local times resolve to the earlier valid instant.) */
export function zonedInstant(date: string, hhmm: string, timeZone: string): Date {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const [h, mi] = hhmm.split(':').map(Number) as [number, number];
  const wall = Date.UTC(y, mo - 1, d, h, mi, 0);
  let guess = wall - zoneOffsetMs(new Date(wall), timeZone);
  guess = wall - zoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

// ------------------------------------------------------------------------------------------------ calendar helpers

export const toDate = (s: string): Date => new Date(`${s}T00:00:00Z`);
export const toIso = (d: Date): string => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number): string => toIso(new Date(toDate(s).getTime() + n * DAY_MS));
export const weekday = (s: string): number => toDate(s).getUTCDay();

export function isRealDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toDate(s).getTime()) && toIso(toDate(s)) === s;
}

export function eachIsoDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function monthRange(year: number, month: number): { from: string; to: string } {
  const mm = String(month).padStart(2, '0');
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}

/**
 * What kind of day it is for someone. A holiday beats everything; otherwise the shift's working weekdays decide, and
 * without a shift the company weekend does.
 */
export function dayKind(date: string, shiftWorkingDays: readonly number[] | null, companyWeekend: ReadonlySet<number>, holidays: ReadonlySet<string>): DayKind {
  if (holidays.has(date)) return 'holiday';
  const wd = weekday(date);
  if (shiftWorkingDays) return shiftWorkingDays.includes(wd) ? 'working' : 'weekend';
  return companyWeekend.has(wd) ? 'weekend' : 'working';
}

const MINUTES_OF = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const shiftLengthMinutes = (s: Pick<ShiftRules, 'startTime' | 'endTime'>): number => MINUTES_OF(s.endTime) - MINUTES_OF(s.startTime);

// ------------------------------------------------------------------------------------------------ punch sequencing

export type SequenceError = 'ALREADY_CHECKED_IN' | 'NOT_CHECKED_IN' | 'OUT_OF_ORDER';

/**
 * Would adding `candidate` keep the day's punches alternating in, out, in, out ...?
 * `existing` are the punches of the same local day. Returns null when fine.
 */
export function validateSequence(existing: readonly PunchLite[], candidate: PunchLite): SequenceError | null {
  const sorted = [...existing].sort((a, b) => a.at.getTime() - b.at.getTime());
  const t = candidate.at.getTime();
  const same = sorted.find((p) => p.at.getTime() === t);
  if (same) return same.direction === candidate.direction ? (candidate.direction === 'in' ? 'ALREADY_CHECKED_IN' : 'NOT_CHECKED_IN') : 'OUT_OF_ORDER'; // a double tap, or an ambiguous tie
  const prev = [...sorted].reverse().find((p) => p.at.getTime() < t);
  const next = sorted.find((p) => p.at.getTime() > t);
  if (candidate.direction === 'in') {
    if (prev?.direction === 'in') return 'ALREADY_CHECKED_IN';
    if (next?.direction === 'in') return 'OUT_OF_ORDER';
  } else {
    if (!prev || prev.direction === 'out') return 'NOT_CHECKED_IN';
    if (next?.direction === 'out') return 'OUT_OF_ORDER';
  }
  return null;
}

/**
 * Pairs a day's punches into work sessions. Tolerant of messy device data: an "out" with no open session and a repeated
 * "in" inside an open session are ignored; a trailing open session has no end.
 */
export function pairSessions(punches: readonly PunchLite[]): { start: Date; end: Date | null }[] {
  const sorted = [...punches].sort((a, b) => a.at.getTime() - b.at.getTime());
  const sessions: { start: Date; end: Date | null }[] = [];
  let open: Date | null = null;
  for (const p of sorted) {
    if (p.direction === 'in') {
      if (!open) open = p.at;
    } else if (open) {
      sessions.push({ start: open, end: p.at });
      open = null;
    }
  }
  if (open) sessions.push({ start: open, end: null });
  return sessions;
}

// ------------------------------------------------------------------------------------------------ the daily computation

export interface DayInput {
  date: string;
  timeZone: string;
  punches: readonly PunchLite[];
  shift: ShiftRules | null;
  kind: DayKind;
  /** An approved correction replaces the first-in and/or last-out. */
  override?: { in: Date | null; out: Date | null } | null;
  /** Approved leave covers this day. */
  onLeave: boolean;
}

export interface DayResult {
  firstIn: Date | null;
  lastOut: Date | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  status: DayStatus;
  source: 'punches' | 'correction' | 'leave' | 'system';
}

const wholeMinutes = (ms: number): number => Math.max(0, Math.floor(ms / MINUTE));

/**
 * Derives one day's attendance. Rules (all numbers come from the shift, none are hardcoded):
 *  - worked = sum of closed in/out sessions; a single session loses the shift's break, several sessions are taken to
 *    contain the real breaks in their gaps. An open session counts for nothing until it is closed.
 *  - a correction replaces first-in/last-out; worked is then (last-out - first-in) minus the shift's break.
 *  - late = minutes after shift start, but only once the grace is exceeded; early leave likewise against shift end.
 *  - overtime = worked beyond the shift's overtime threshold, ignored below the minimum block. Work on a weekend or
 *    holiday counts entirely as overtime when the person has a shift with overtime enabled.
 *  - no punches: leave -> on_leave, otherwise holiday / weekend / absent by the calendar.
 */
export function computeDay(input: DayInput): DayResult {
  const { punches, shift, kind, override, onLeave } = input;
  const sessions = pairSessions(punches);
  let firstIn: Date | null = sessions[0]?.start ?? null;
  let lastOut: Date | null = [...sessions].reverse().find((s) => s.end)?.end ?? null;
  let worked = 0;
  let source: DayResult['source'] = 'punches';

  if (override && (override.in || override.out)) {
    source = 'correction';
    firstIn = override.in ?? firstIn;
    lastOut = override.out ?? lastOut;
    worked = firstIn && lastOut && lastOut > firstIn ? Math.max(0, wholeMinutes(lastOut.getTime() - firstIn.getTime()) - (shift?.breakMinutes ?? 0)) : 0;
  } else {
    const closed = sessions.filter((s) => s.end);
    worked = closed.reduce((sum, s) => sum + wholeMinutes(s.end!.getTime() - s.start.getTime()), 0);
    if (closed.length === 1) worked = Math.max(0, worked - (shift?.breakMinutes ?? 0));
  }

  const hasActivity = firstIn !== null || lastOut !== null;
  if (!hasActivity) {
    const status: DayStatus = onLeave ? 'on_leave' : kind === 'holiday' ? 'holiday' : kind === 'weekend' ? 'weekend' : 'absent';
    return { firstIn: null, lastOut: null, workedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0, status, source: onLeave ? 'leave' : 'system' };
  }

  let late = 0;
  let early = 0;
  let overtime = 0;
  if (shift && kind === 'working') {
    const start = zonedInstant(input.date, shift.startTime, input.timeZone);
    const end = zonedInstant(input.date, shift.endTime, input.timeZone);
    if (firstIn) {
      const after = wholeMinutes(firstIn.getTime() - start.getTime());
      late = after > shift.lateGraceMinutes ? after : 0;
    }
    if (lastOut) {
      const before = wholeMinutes(end.getTime() - lastOut.getTime());
      early = before > shift.earlyGraceMinutes ? before : 0;
    }
  }
  if (shift && shift.overtimeAfterMinutes !== null) {
    const base = kind === 'working' ? shift.overtimeAfterMinutes : 0;
    const extra = Math.max(0, worked - base);
    overtime = extra >= shift.minOvertimeMinutes && extra > 0 ? extra : 0;
  }

  let status: DayStatus = 'present';
  if (kind === 'working' && shift?.halfDayBelowMinutes != null && worked > 0 && worked < shift.halfDayBelowMinutes) status = 'half_day';
  else if (late > 0) status = 'late';

  return { firstIn, lastOut, workedMinutes: worked, lateMinutes: late, earlyLeaveMinutes: early, overtimeMinutes: overtime, status, source };
}

// ------------------------------------------------------------------------------------------------ timestamps

/** ISO 8601 with an explicit offset (`Z` or `+05:30`); anything ambiguous is refused. */
export function parseInstant(s: unknown): Date | null {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(s)) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Drops sub-second precision: devices report whole seconds and the idempotency key must not depend on jitter. */
export const toSecond = (d: Date): Date => new Date(Math.floor(d.getTime() / 1000) * 1000);

// ------------------------------------------------------------------------------------------------ CSV

/** Quotes a CSV cell and neutralises spreadsheet formula injection (cells starting with = + - @ or a control character). */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvRow = (cells: readonly unknown[]): string => cells.map(csvCell).join(',');

// ------------------------------------------------------------------------------------------------ shift lookup

export interface Period {
  validFrom: string;
  validTo: string | null;
}

/** The entry of `periods` in force on `date` (assignments never overlap, so there is at most one). */
export function pickPeriod<T extends Period>(periods: readonly T[], date: string): T | null {
  return periods.find((p) => p.validFrom <= date && (p.validTo === null || date <= p.validTo)) ?? null;
}

/** True when two inclusive date ranges (open end = null) share a day. */
export function periodsOverlap(a: Period, b: Period): boolean {
  return a.validFrom <= (b.validTo ?? '9999-12-31') && b.validFrom <= (a.validTo ?? '9999-12-31');
}

// ------------------------------------------------------------------------------------------------ summaries

export interface SummaryRecord {
  status: DayStatus;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
}

export interface MonthSummary {
  /** Scheduled working days in the period (holidays and weekends excluded), whether or not anyone showed up. */
  workingDays: number;
  /** present + late + half_day records. */
  attendedDays: number;
  presentDays: number;
  lateDays: number;
  halfDays: number;
  onLeaveDays: number;
  /** Days explicitly recorded as absent. */
  absentDays: number;
  /** Working days already over with no record at all: nobody has accounted for them yet. */
  missingDays: number;
  holidayDays: number;
  weekendDays: number;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
}

/** Folds a period's days into counts and minute totals. `today` is the company's current date: only earlier days can be "missing". */
export function summarizeDays(days: readonly { date: string; kind: DayKind; record: SummaryRecord | null }[], today: string): MonthSummary {
  const s: MonthSummary = {
    workingDays: 0, attendedDays: 0, presentDays: 0, lateDays: 0, halfDays: 0, onLeaveDays: 0, absentDays: 0, missingDays: 0,
    holidayDays: 0, weekendDays: 0, workedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0,
  };
  for (const d of days) {
    if (d.kind === 'working') s.workingDays++;
    const r = d.record;
    if (!r) {
      if (d.kind === 'holiday') s.holidayDays++;
      else if (d.kind === 'weekend') s.weekendDays++;
      else if (d.date < today) s.missingDays++;
      continue;
    }
    switch (r.status) {
      case 'present': s.presentDays++; s.attendedDays++; break;
      case 'late': s.lateDays++; s.attendedDays++; break;
      case 'half_day': s.halfDays++; s.attendedDays++; break;
      case 'on_leave': s.onLeaveDays++; break;
      case 'absent': s.absentDays++; break;
      case 'holiday': s.holidayDays++; break;
      case 'weekend': s.weekendDays++; break;
    }
    s.workedMinutes += r.workedMinutes;
    s.lateMinutes += r.lateMinutes;
    s.earlyLeaveMinutes += r.earlyLeaveMinutes;
    s.overtimeMinutes += r.overtimeMinutes;
  }
  return s;
}
