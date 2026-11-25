import { Prisma } from '../../generated/prisma/client';
import {
  computeNextRunAt,
  csvCell,
  csvRow,
  decStr,
  isRealDate,
  isReportType,
  MAX_REPORT_RANGE_DAYS,
  monthBounds,
  resolveDefaultRange,
  safeReportFilename,
  serializeCsv,
  sumDecimals,
  validateDateRange,
  zonedDayEndExclusive,
  zonedDayStart,
} from './reporting.logic';

describe('reporting.logic', () => {
  describe('csvCell & serializeCsv (RFC 4180 + formula injection neutralisation)', () => {
    it('leaves benign strings and numbers unquoted', () => {
      expect(csvCell('Alice')).toBe('Alice');
      expect(csvCell(42)).toBe('42');
      expect(csvCell('1250.00')).toBe('1250.00');
      expect(csvCell(null)).toBe('');
      expect(csvCell(undefined)).toBe('');
    });

    it('formats Date and Prisma.Decimal values cleanly', () => {
      expect(csvCell(new Date('2026-06-01T12:00:00.000Z'))).toBe('2026-06-01T12:00:00.000Z');
      expect(csvCell(new Prisma.Decimal('1234.50'))).toBe('1234.5');
    });

    it('quotes cells containing commas, double quotes, CR, or LF per RFC 4180', () => {
      expect(csvCell('Acme, Ltd')).toBe('"Acme, Ltd"');
      expect(csvCell('He said "Hi"')).toBe('"He said ""Hi"""');
      expect(csvCell('Line1\nLine2')).toBe('"Line1\nLine2"');
      expect(csvCell('Line1\r\nLine2')).toBe('"Line1\r\nLine2"');
    });

    it('neutralises spreadsheet formula triggers (=, +, -, @, \\t, \\r) with a leading single quote', () => {
      expect(csvCell('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
      expect(csvCell('+cmd|\' /C calc\'!A0')).toBe("'+cmd|' /C calc'!A0");
      expect(csvCell('-2+3+cmd|\' /C calc\'!A0')).toBe("'-2+3+cmd|' /C calc'!A0");
      expect(csvCell('@SUM(1+1)*cmd|\' /C calc\'!A0')).toBe("'@SUM(1+1)*cmd|' /C calc'!A0");
      expect(csvCell('\t=1+1')).toBe("'\t=1+1");
      expect(csvCell('\r=1+1')).toBe('"\'\r=1+1"');
    });

    it('quotes formula cells that also contain commas or double quotes', () => {
      expect(csvCell('=HYPERLINK("http://evil.invalid","Click")')).toBe(
        '"\'=HYPERLINK(""http://evil.invalid"",""Click"")"',
      );
    });

    it('serializes header and rows with CRLF line endings', () => {
      const csv = serializeCsv(
        ['name', 'formula', 'amount'],
        [
          { name: 'Jane, Doe', formula: '=SUM(A1)', amount: '150.00' },
          { name: 'Bob', formula: '+1234', amount: '200.50' },
        ],
      );
      expect(csv).toBe(
        'name,formula,amount\r\n"Jane, Doe",\'=SUM(A1),150.00\r\nBob,\'+1234,200.50\r\n',
      );
    });

    it('handles empty row lists with header only', () => {
      expect(serializeCsv(['a', 'b'], [])).toBe('a,b\r\n');
      expect(csvRow(['=A1', 'ok'])).toBe("'=A1,ok");
    });
  });

  describe('computeNextRunAt', () => {
    it('adds 1 UTC day for daily cadence', () => {
      const base = new Date('2026-03-10T08:30:00.000Z');
      expect(computeNextRunAt('daily', base).toISOString()).toBe('2026-03-11T08:30:00.000Z');
    });

    it('adds 7 UTC days for weekly cadence', () => {
      const base = new Date('2026-03-28T09:15:00.000Z');
      expect(computeNextRunAt('weekly', base).toISOString()).toBe('2026-04-04T09:15:00.000Z');
    });

    it('adds 1 calendar month and clamps month-end days accurately', () => {
      // Non-leap year: Jan 31 -> Feb 28
      expect(computeNextRunAt('monthly', new Date('2026-01-31T06:00:00.000Z')).toISOString()).toBe(
        '2026-02-28T06:00:00.000Z',
      );
      // Leap year: Jan 31 -> Feb 29
      expect(computeNextRunAt('monthly', new Date('2028-01-31T06:00:00.000Z')).toISOString()).toBe(
        '2028-02-29T06:00:00.000Z',
      );
      // Mar 31 -> Apr 30
      expect(computeNextRunAt('monthly', new Date('2026-03-31T06:00:00.000Z')).toISOString()).toBe(
        '2026-04-30T06:00:00.000Z',
      );
      // Dec -> Jan year rollover
      expect(computeNextRunAt('monthly', new Date('2026-12-15T10:00:00.000Z')).toISOString()).toBe(
        '2027-01-15T10:00:00.000Z',
      );
    });
  });

  describe('validateDateRange & calendar helpers', () => {
    it('validates real calendar dates and rejects impossible dates', () => {
      expect(isRealDate('2026-02-28')).toBe(true);
      expect(isRealDate('2028-02-29')).toBe(true);
      expect(isRealDate('2026-02-29')).toBe(false);
      expect(isRealDate('2026-02-30')).toBe(false);
      expect(isRealDate('not-a-date')).toBe(false);

      const badFrom = validateDateRange('2026-02-30', '2026-03-01');
      expect(badFrom.ok).toBe(false);
      if (!badFrom.ok) {
        expect(badFrom.code).toBe('INVALID_DATE');
        expect(badFrom.field).toBe('from');
        expect(badFrom.status).toBe(400);
      }

      const badTo = validateDateRange('2026-02-01', '2026-04-31');
      expect(badTo.ok).toBe(false);
      if (!badTo.ok) {
        expect(badTo.code).toBe('INVALID_DATE');
        expect(badTo.field).toBe('to');
        expect(badTo.status).toBe(400);
      }
    });

    it('enforces from <= to', () => {
      const reversed = validateDateRange('2026-05-10', '2026-05-09');
      expect(reversed.ok).toBe(false);
      if (!reversed.ok) {
        expect(reversed.code).toBe('INVALID_RANGE');
        expect(reversed.status).toBe(422);
      }

      const sameDay = validateDateRange('2026-05-10', '2026-05-10');
      expect(sameDay).toEqual({ ok: true, from: '2026-05-10', to: '2026-05-10', days: 1 });
    });

    it('enforces max 366 days inclusive boundary', () => {
      // 2026-01-01 .. 2027-01-01 = 366 inclusive days -> allowed
      const exactMax = validateDateRange('2026-01-01', '2027-01-01');
      expect(exactMax).toEqual({
        ok: true,
        from: '2026-01-01',
        to: '2027-01-01',
        days: MAX_REPORT_RANGE_DAYS,
      });

      // 2026-01-01 .. 2027-01-02 = 367 inclusive days -> rejected
      const tooWide = validateDateRange('2026-01-01', '2027-01-02');
      expect(tooWide.ok).toBe(false);
      if (!tooWide.ok) {
        expect(tooWide.code).toBe('RANGE_TOO_LARGE');
        expect(tooWide.status).toBe(422);
      }
    });

    it('resolves default month-to-date ranges and month bounds', () => {
      expect(resolveDefaultRange('2026-07-15')).toEqual({ from: '2026-07-01', to: '2026-07-15' });
      expect(resolveDefaultRange('2026-07-15', '2026-07-05')).toEqual({
        from: '2026-07-05',
        to: '2026-07-15',
      });
      expect(resolveDefaultRange('2026-07-15', undefined, '2026-06-20')).toEqual({
        from: '2026-06-01',
        to: '2026-06-20',
      });
      expect(monthBounds(2028, 2)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    });

    it('computes zoned day start and exclusive end in Asia/Colombo (UTC+05:30)', () => {
      expect(zonedDayStart('2026-05-01', 'Asia/Colombo').toISOString()).toBe(
        '2026-04-30T18:30:00.000Z',
      );
      expect(zonedDayEndExclusive('2026-05-01', 'Asia/Colombo').toISOString()).toBe(
        '2026-05-01T18:30:00.000Z',
      );
    });
  });

  describe('decimal, report type & filename helpers', () => {
    it('sums Prisma.Decimal values without float drift', () => {
      const sum = sumDecimals([
        new Prisma.Decimal('0.10'),
        new Prisma.Decimal('0.20'),
        null,
        undefined,
        new Prisma.Decimal('1000.70'),
      ]);
      expect(decStr(sum)).toBe('1001.00');
      expect(decStr(null)).toBe('0.00');
      expect(decStr('12.3456', 4)).toBe('12.3456');
    });

    it('checks valid report types and builds safe filenames', () => {
      expect(isReportType('hr_headcount')).toBe(true);
      expect(isReportType('finance_trial_balance')).toBe(true);
      expect(isReportType('project_costs')).toBe(true);
      expect(isReportType('bogus_report')).toBe(false);
      expect(safeReportFilename('sales_summary', 'csv', '2026-06-15')).toBe(
        'sales_summary_2026-06-15.csv',
      );
    });
  });
});
