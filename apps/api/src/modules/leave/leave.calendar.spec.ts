import { countLeaveDays, dayNumber, eachDate, entitledToDate, roundToHalf, toDate, toIso } from './leave.calendar';

const WEEKEND = new Set([dayNumber('saturday'), dayNumber('sunday')]);
const none = new Set<string>();

describe('leave day counting', () => {
  it('counts working days only, skipping weekends', () => {
    // Mon 2026-03-02 .. Fri 2026-03-06
    expect(countLeaveDays(toDate('2026-03-02'), toDate('2026-03-06'), WEEKEND, none)).toBe(5);
    // Mon .. next Mon spans a weekend
    expect(countLeaveDays(toDate('2026-03-02'), toDate('2026-03-09'), WEEKEND, none)).toBe(6);
    // a pure weekend is zero
    expect(countLeaveDays(toDate('2026-03-07'), toDate('2026-03-08'), WEEKEND, none)).toBe(0);
  });

  it('skips holidays, including ones that fall inside the range', () => {
    expect(countLeaveDays(toDate('2026-03-02'), toDate('2026-03-06'), WEEKEND, new Set(['2026-03-04']))).toBe(4);
    expect(countLeaveDays(toDate('2026-03-04'), toDate('2026-03-04'), WEEKEND, new Set(['2026-03-04']))).toBe(0);
  });

  it('honours a configurable weekend (e.g. Friday-Saturday)', () => {
    const friSat = new Set([dayNumber('friday'), dayNumber('saturday')]);
    expect(countLeaveDays(toDate('2026-03-02'), toDate('2026-03-08'), friSat, none)).toBe(5); // Sun..Thu are working days
  });

  it('charges half a day for a half-day request on a working day only', () => {
    expect(countLeaveDays(toDate('2026-03-04'), toDate('2026-03-04'), WEEKEND, none, true)).toBe(0.5);
    expect(countLeaveDays(toDate('2026-03-07'), toDate('2026-03-07'), WEEKEND, none, true)).toBe(0);
  });

  it('handles leap days and year boundaries without drifting', () => {
    expect(eachDate(toDate('2028-02-27'), toDate('2028-03-01')).map(toIso)).toEqual(['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01']);
    expect(eachDate(toDate('2026-12-30'), toDate('2027-01-02')).length).toBe(4);
  });
});

describe('entitlement accrual', () => {
  it('grants the full year upfront for someone hired before the year', () => {
    expect(entitledToDate(14, 'upfront', toDate('2020-06-01'), 2026, 12)).toBe(14);
    expect(entitledToDate(14, 'upfront', toDate('2020-06-01'), 2026, 1)).toBe(14); // month is irrelevant for upfront
  });

  it('pro-rates upfront entitlements by whole months from the hire month, to the nearest half day', () => {
    expect(entitledToDate(14, 'upfront', toDate('2026-01-10'), 2026, 12)).toBe(14); // joins in January: all 12 months
    expect(entitledToDate(14, 'upfront', toDate('2026-07-20'), 2026, 12)).toBe(7); // 6/12
    expect(entitledToDate(14, 'upfront', toDate('2026-10-01'), 2026, 12)).toBe(3.5); // 3/12
    expect(entitledToDate(14, 'upfront', toDate('2026-12-31'), 2026, 12)).toBe(1); // 1/12 = 1.1667 -> 1
    expect(entitledToDate(14, 'upfront', toDate('2027-02-01'), 2026, 12)).toBe(0); // not hired yet
  });

  it('accrues monthly one twelfth at a time without rounding drift', () => {
    const hire = toDate('2020-01-01');
    expect(entitledToDate(14, 'monthly', hire, 2026, 1)).toBe(1.17);
    expect(entitledToDate(14, 'monthly', hire, 2026, 6)).toBe(7);
    expect(entitledToDate(14, 'monthly', hire, 2026, 12)).toBe(14); // exactly the annual total, not 13.96
    expect(entitledToDate(14, 'monthly', toDate('2026-07-15'), 2026, 6)).toBe(0); // before the hire month
    expect(entitledToDate(14, 'monthly', toDate('2026-07-15'), 2026, 8)).toBe(2.33); // July and August
  });

  it('rounds to half days', () => {
    expect(roundToHalf(1.1667)).toBe(1);
    expect(roundToHalf(1.25)).toBe(1.5);
    expect(roundToHalf(3.49)).toBe(3.5);
  });
});
