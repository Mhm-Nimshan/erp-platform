import {
  addDays, computeDay, csvCell, dayKind, eachIsoDate, isRealDate, localDate, localParts, monthRange, pairSessions, parseInstant,
  ShiftRules, toSecond, validateSequence, zonedInstant, pickPeriod, periodsOverlap, summarizeDays, SummaryRecord,
} from './attendance.calc';

const TZ = 'Asia/Colombo'; // UTC+05:30, no daylight saving
const shift: ShiftRules = {
  startTime: '09:00', endTime: '17:00', breakMinutes: 60, lateGraceMinutes: 10, earlyGraceMinutes: 10,
  overtimeAfterMinutes: 480, minOvertimeMinutes: 30, halfDayBelowMinutes: 240, workingDays: [1, 2, 3, 4, 5],
};
const at = (date: string, hhmm: string) => zonedInstant(date, hhmm, TZ);
const p = (date: string, hhmm: string, direction: 'in' | 'out') => ({ at: at(date, hhmm), direction });
const D = '2026-03-04'; // a Wednesday

describe('time zones', () => {
  it('converts between instants and company wall-clock time', () => {
    expect(at(D, '09:00').toISOString()).toBe('2026-03-04T03:30:00.000Z');
    expect(localParts(new Date('2026-03-04T20:00:00Z'), TZ)).toEqual({ date: '2026-03-05', minutes: 90 }); // after midnight locally
    expect(localDate(new Date('2026-03-04T18:29:59Z'), TZ)).toBe('2026-03-04');
  });

  it('handles zones with daylight saving on both sides of the change', () => {
    expect(zonedInstant('2026-01-15', '09:00', 'America/New_York').toISOString()).toBe('2026-01-15T14:00:00.000Z');
    expect(zonedInstant('2026-07-15', '09:00', 'America/New_York').toISOString()).toBe('2026-07-15T13:00:00.000Z');
  });
});

describe('calendar helpers', () => {
  it('validates real calendar dates', () => {
    expect(isRealDate('2026-02-28')).toBe(true);
    expect(isRealDate('2026-02-30')).toBe(false);
    expect(isRealDate('26-02-28')).toBe(false);
  });
  it('walks dates and months across year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(eachIsoDate('2026-12-30', '2027-01-02')).toHaveLength(4);
    expect(monthRange(2028, 2)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
  it('classifies days: holiday beats shift days beats company weekend', () => {
    const weekend = new Set([0, 6]);
    expect(dayKind('2026-03-04', null, weekend, new Set())).toBe('working');
    expect(dayKind('2026-03-07', null, weekend, new Set())).toBe('weekend');
    expect(dayKind('2026-03-04', null, weekend, new Set(['2026-03-04']))).toBe('holiday');
    expect(dayKind('2026-03-07', [1, 2, 3, 4, 5, 6], weekend, new Set())).toBe('working'); // the shift works Saturdays
    expect(dayKind('2026-03-04', [6], weekend, new Set())).toBe('weekend');
  });
});

describe('punch sequencing', () => {
  it('accepts alternating punches and refuses broken order', () => {
    expect(validateSequence([], p(D, '09:00', 'in'))).toBeNull();
    expect(validateSequence([p(D, '09:00', 'in')], p(D, '09:05', 'in'))).toBe('ALREADY_CHECKED_IN');
    expect(validateSequence([], p(D, '17:00', 'out'))).toBe('NOT_CHECKED_IN');
    expect(validateSequence([p(D, '09:00', 'in'), p(D, '12:00', 'out')], p(D, '12:30', 'out'))).toBe('NOT_CHECKED_IN');
    expect(validateSequence([p(D, '09:00', 'in'), p(D, '12:00', 'out')], p(D, '13:00', 'in'))).toBeNull();
  });
  it('checks the neighbour after a back-dated punch too', () => {
    const existing = [p(D, '09:00', 'in'), p(D, '17:00', 'out')];
    expect(validateSequence(existing, p(D, '12:00', 'out'))).toBe('OUT_OF_ORDER'); // would leave two outs in a row
    expect(validateSequence([p(D, '10:00', 'in')], p(D, '09:00', 'in'))).toBe('OUT_OF_ORDER');
    expect(validateSequence([p(D, '09:00', 'in')], p(D, '09:00', 'out'))).toBe('OUT_OF_ORDER'); // same instant
    expect(validateSequence([p(D, '09:00', 'in')], p(D, '09:00', 'in'))).toBe('ALREADY_CHECKED_IN'); // a double tap in the same second
    expect(validateSequence([p(D, '09:00', 'in'), p(D, '12:00', 'out')], p(D, '12:00', 'out'))).toBe('NOT_CHECKED_IN');
  });
});

describe('pairSessions', () => {
  it('pairs in/out, ignores stray outs and repeated ins, keeps a trailing open session', () => {
    const s = pairSessions([p(D, '07:00', 'out'), p(D, '09:00', 'in'), p(D, '09:01', 'in'), p(D, '12:00', 'out'), p(D, '13:00', 'in')]);
    expect(s).toHaveLength(2);
    expect(s[0]!.end).toEqual(at(D, '12:00'));
    expect(s[1]!.end).toBeNull();
  });
});

describe('computeDay', () => {
  const base = { date: D, timeZone: TZ, shift, kind: 'working' as const, onLeave: false };

  it('a punctual full day: break deducted, no late/early/overtime', () => {
    const r = computeDay({ ...base, punches: [p(D, '09:00', 'in'), p(D, '17:00', 'out')] });
    expect(r).toMatchObject({ workedMinutes: 420, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0, status: 'present', source: 'punches' });
  });

  it('applies the late grace: within grace is not late, beyond it counts from shift start', () => {
    expect(computeDay({ ...base, punches: [p(D, '09:10', 'in'), p(D, '17:00', 'out')] }).lateMinutes).toBe(0);
    const r = computeDay({ ...base, punches: [p(D, '09:11', 'in'), p(D, '17:00', 'out')] });
    expect(r.lateMinutes).toBe(11);
    expect(r.status).toBe('late');
  });

  it('applies the early-departure grace', () => {
    expect(computeDay({ ...base, punches: [p(D, '09:00', 'in'), p(D, '16:50', 'out')] }).earlyLeaveMinutes).toBe(0);
    expect(computeDay({ ...base, punches: [p(D, '09:00', 'in'), p(D, '16:30', 'out')] }).earlyLeaveMinutes).toBe(30);
  });

  it('overtime starts after the threshold and respects the minimum block', () => {
    const long = computeDay({ ...base, punches: [p(D, '08:00', 'in'), p(D, '19:00', 'out')] }); // 11h - 1h break = 600
    expect(long).toMatchObject({ workedMinutes: 600, overtimeMinutes: 120 });
    const small = computeDay({ ...base, punches: [p(D, '08:00', 'in'), p(D, '17:20', 'out')] }); // 500 -> 20 over, below the 30 block
    expect(small.overtimeMinutes).toBe(0);
    const none = computeDay({ ...base, shift: { ...shift, overtimeAfterMinutes: null }, punches: [p(D, '08:00', 'in'), p(D, '19:00', 'out')] });
    expect(none.overtimeMinutes).toBe(0); // a shift without an overtime rule never earns overtime
  });

  it('several sessions use their real gaps instead of the fixed break', () => {
    const r = computeDay({ ...base, punches: [p(D, '09:00', 'in'), p(D, '12:30', 'out'), p(D, '13:15', 'in'), p(D, '17:00', 'out')] });
    expect(r.workedMinutes).toBe(210 + 225);
  });

  it('an open session is not worked time yet', () => {
    const r = computeDay({ ...base, punches: [p(D, '09:00', 'in')] });
    expect(r).toMatchObject({ workedMinutes: 0, lastOut: null, status: 'present' });
    expect(r.firstIn).toEqual(at(D, '09:00'));
  });

  it('a short day becomes a half day', () => {
    const r = computeDay({ ...base, shift: { ...shift, breakMinutes: 0 }, punches: [p(D, '09:00', 'in'), p(D, '12:30', 'out')] });
    expect(r).toMatchObject({ workedMinutes: 210, status: 'half_day' });
  });

  it('a correction overrides the punches', () => {
    const r = computeDay({ ...base, punches: [p(D, '10:30', 'in'), p(D, '17:00', 'out')], override: { in: at(D, '09:00'), out: null } });
    expect(r).toMatchObject({ source: 'correction', workedMinutes: 420, lateMinutes: 0, status: 'present' });
  });

  it('no punches: leave, holiday, weekend or absent', () => {
    expect(computeDay({ ...base, punches: [], onLeave: true })).toMatchObject({ status: 'on_leave', source: 'leave' });
    expect(computeDay({ ...base, punches: [], kind: 'holiday' }).status).toBe('holiday');
    expect(computeDay({ ...base, punches: [], kind: 'weekend' }).status).toBe('weekend');
    expect(computeDay({ ...base, punches: [] }).status).toBe('absent');
  });

  it('work on a rest day is all overtime (when the shift has an overtime rule) and never late', () => {
    const r = computeDay({ ...base, kind: 'weekend', punches: [p(D, '10:00', 'in'), p(D, '14:00', 'out')] });
    expect(r).toMatchObject({ workedMinutes: 180, overtimeMinutes: 180, lateMinutes: 0, status: 'present' });
  });

  it('works without a shift: no late, early or overtime, just worked time', () => {
    const r = computeDay({ ...base, shift: null, punches: [p(D, '10:00', 'in'), p(D, '15:00', 'out')] });
    expect(r).toMatchObject({ workedMinutes: 300, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0, status: 'present' });
  });
});

describe('timestamps and csv', () => {
  it('only accepts ISO timestamps with an explicit offset', () => {
    expect(parseInstant('2026-03-04T09:00:00Z')).toBeInstanceOf(Date);
    expect(parseInstant('2026-03-04T09:00:00+05:30')!.toISOString()).toBe('2026-03-04T03:30:00.000Z');
    expect(parseInstant('2026-03-04T09:00:00')).toBeNull();
    expect(parseInstant('2026-03-04')).toBeNull();
    expect(parseInstant('2026-13-04T09:00:00Z')).toBeNull();
    expect(parseInstant(12345)).toBeNull();
  });
  it('truncates to whole seconds', () => {
    expect(toSecond(new Date('2026-03-04T09:00:00.987Z')).toISOString()).toBe('2026-03-04T09:00:00.000Z');
  });
  it('quotes cells and neutralises formula injection', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell(null)).toBe('');
    expect(csvCell(42)).toBe('42');
  });
});

describe('assignment periods', () => {
  const periods = [{ validFrom: '2026-01-01', validTo: '2026-01-31' }, { validFrom: '2026-02-01', validTo: null }];
  it('picks the period in force, including both boundaries and open ends', () => {
    expect(pickPeriod(periods, '2025-12-31')).toBeNull();
    expect(pickPeriod(periods, '2026-01-01')).toBe(periods[0]);
    expect(pickPeriod(periods, '2026-01-31')).toBe(periods[0]);
    expect(pickPeriod(periods, '2026-02-01')).toBe(periods[1]);
    expect(pickPeriod(periods, '2099-01-01')).toBe(periods[1]);
  });

  it('detects overlaps (inclusive ends, open ends)', () => {
    expect(periodsOverlap(periods[0]!, periods[1]!)).toBe(false); // back to back is fine
    expect(periodsOverlap({ validFrom: '2026-01-31', validTo: '2026-02-05' }, periods[0]!)).toBe(true); // share one day
    expect(periodsOverlap({ validFrom: '2030-01-01', validTo: null }, periods[1]!)).toBe(true); // both open ended
    expect(periodsOverlap({ validFrom: '2025-01-01', validTo: '2025-12-31' }, periods[0]!)).toBe(false);
  });
});

describe('summarizeDays', () => {
  const rec = (status: SummaryRecord['status'], worked = 0, late = 0, early = 0, ot = 0): SummaryRecord => ({ status, workedMinutes: worked, lateMinutes: late, earlyLeaveMinutes: early, overtimeMinutes: ot });
  it('counts every kind of day, sums minutes and flags only finished working days without a record as missing', () => {
    const s = summarizeDays(
      [
        { date: '2026-03-02', kind: 'working', record: rec('present', 420, 0, 0, 30) },
        { date: '2026-03-03', kind: 'working', record: rec('late', 400, 25, 10, 0) },
        { date: '2026-03-04', kind: 'working', record: rec('half_day', 200) },
        { date: '2026-03-05', kind: 'working', record: rec('on_leave') },
        { date: '2026-03-06', kind: 'working', record: rec('absent') },
        { date: '2026-03-07', kind: 'weekend', record: null },
        { date: '2026-03-08', kind: 'holiday', record: null },
        { date: '2026-03-09', kind: 'working', record: null }, // past, nobody accounted for it
        { date: '2026-03-10', kind: 'working', record: null }, // today: not over yet
        { date: '2026-03-11', kind: 'working', record: null }, // future
        { date: '2026-03-14', kind: 'weekend', record: rec('present', 120, 0, 0, 120) }, // worked on a rest day
      ],
      '2026-03-10',
    );
    expect(s).toEqual({
      workingDays: 8, attendedDays: 4, presentDays: 2, lateDays: 1, halfDays: 1, onLeaveDays: 1, absentDays: 1, missingDays: 1, holidayDays: 1, weekendDays: 1,
      workedMinutes: 1140, lateMinutes: 25, earlyLeaveMinutes: 10, overtimeMinutes: 150,
    });
  });

  it('is all zeros for an empty period', () => {
    expect(Object.values(summarizeDays([], '2026-03-10')).every((v) => v === 0)).toBe(true);
  });
});
