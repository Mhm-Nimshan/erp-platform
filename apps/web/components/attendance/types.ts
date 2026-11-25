export interface AttendanceEmployeeBrief {
  id: string;
  employeeNo: string;
  fullName: string;
}

export interface AttendancePunch {
  id: string;
  employeeId: string;
  punchedAt: string;
  workDate: string;
  direction: 'in' | 'out';
  source: 'web' | 'manual' | 'biometric';
  deviceId: string | null;
  reason: string | null;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  employee: AttendanceEmployeeBrief;
  date: string;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  status: 'present' | 'absent' | 'late' | 'half_day' | 'on_leave' | 'holiday' | 'weekend';
  source: string;
  shiftId: string | null;
  leaveRequestId: string | null;
  leaveHalfDay: string | null;
  version: number;
}

export interface MyTodayResponse {
  employeeId: string;
  date: string;
  state: 'not_started' | 'checked_in' | 'checked_out';
  punches: AttendancePunch[];
  record: AttendanceRecord | null;
  dayKind: 'working' | 'weekend' | 'holiday';
  shift: { id: string; name: string; startTime: string; endTime: string } | null;
}

export interface DailySummaryResponse {
  date: string;
  employees: number;
  working: number;
  present: number;
  late: number;
  halfDay: number;
  onLeave: number;
  absent: number;
  missing: number;
  holiday: number;
  weekend: number;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
}

export interface Shift {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  lateGraceMinutes: number;
  earlyGraceMinutes: number;
  overtimeAfterMinutes: number | null;
  minOvertimeMinutes: number;
  halfDayBelowMinutes: number | null;
  workingDays: number[];
  isActive: boolean;
  version: number;
}

export interface ShiftAssignment {
  id: string;
  employee: AttendanceEmployeeBrief;
  shift: { id: string; name: string; startTime: string; endTime: string };
  validFrom: string;
  validTo: string | null;
  version: number;
}

export interface AttendanceCorrection {
  id: string;
  correctionNo: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  employee: AttendanceEmployeeBrief;
  date: string;
  proposedIn: string | null;
  proposedOut: string | null;
  reason: string;
  workflowInstanceId: string | null;
  decidedAt: string | null;
  version: number;
  createdAt: string;
}

export interface MissingRow {
  employeeId: string;
  employeeNo: string;
  fullName: string;
  date: string;
}

export interface MissingResponse {
  from: string;
  to: string;
  rows: MissingRow[];
  truncated: boolean;
}

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function formatMinutes(mins: number | null | undefined): string {
  if (mins === null || mins === undefined) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatTimeOnly(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function toLocalOffsetIso(dateStr: string, timeStr: string): string {
  const cleanTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  const dt = new Date(`${dateStr}T${cleanTime}`);
  const offsetMin = Number.isNaN(dt.getTime()) ? -new Date().getTimezoneOffset() : -dt.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${dateStr}T${cleanTime}${sign}${hh}:${mm}`;
}

export function daysAgoIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
