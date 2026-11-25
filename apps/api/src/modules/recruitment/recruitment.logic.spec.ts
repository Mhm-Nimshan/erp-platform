import {
  calculateRetentionDate,
  canTransitionVacancy,
  computePipelineFunnel,
  isRetentionDue,
  normalizeEmail,
  normalizePhone,
  parseCalendarDate,
  parseOffsetTimestamp,
  validateStageMove,
} from './recruitment.logic';

describe('recruitment.logic', () => {
  describe('normalizeEmail', () => {
    it('trims and lowercases emails and returns null for blanks', () => {
      expect(normalizeEmail('  Alice.Smith@Example.COM  ')).toBe('alice.smith@example.com');
      expect(normalizeEmail('   ')).toBeNull();
      expect(normalizeEmail(null)).toBeNull();
      expect(normalizeEmail(undefined)).toBeNull();
    });
  });

  describe('normalizePhone', () => {
    it('normalises national, +international, 00-international and bare formats to identical digits', () => {
      expect(normalizePhone('077 123 4567', '94')).toBe('94771234567');
      expect(normalizePhone('+94 77-123-4567', '94')).toBe('94771234567');
      expect(normalizePhone('0094 (77) 123-4567', '94')).toBe('94771234567');
      expect(normalizePhone('771234567', '94')).toBe('94771234567');
      expect(normalizePhone('94771234567', '94')).toBe('94771234567');
    });

    it('preserves foreign country calling codes when explicit + or 00 is given', () => {
      expect(normalizePhone('+1 (415) 555-0199', '94')).toBe('14155550199');
      expect(normalizePhone('0044 20 7946 0958', '94')).toBe('442079460958');
    });

    it('uses the configured company calling code', () => {
      expect(normalizePhone('0412 345 678', '61')).toBe('61412345678');
    });

    it('returns null for empty or null input', () => {
      expect(normalizePhone(null, '94')).toBeNull();
      expect(normalizePhone('', '94')).toBeNull();
      expect(normalizePhone('   ', '94')).toBeNull();
    });
  });

  describe('retention date calculation', () => {
    it('adds months cleanly across year boundaries', () => {
      expect(calculateRetentionDate('2026-06-15', 24)).toBe('2028-06-15');
      expect(calculateRetentionDate('2026-11-10', 3)).toBe('2027-02-10');
    });

    it('clamps month-end dates to valid calendar days including leap years', () => {
      expect(calculateRetentionDate('2026-01-31', 1)).toBe('2026-02-28');
      expect(calculateRetentionDate('2028-01-31', 1)).toBe('2028-02-29');
      expect(calculateRetentionDate('2026-03-31', 1)).toBe('2026-04-30');
    });

    it('identifies when retention is due', () => {
      expect(isRetentionDue('2026-05-01', '2026-05-01')).toBe(true);
      expect(isRetentionDue('2026-04-30', '2026-05-01')).toBe(true);
      expect(isRetentionDue('2026-05-02', '2026-05-01')).toBe(false);
      expect(isRetentionDue(null, '2026-05-01')).toBe(false);
    });
  });

  describe('date and timestamp parsing', () => {
    it('rejects impossible calendar dates', () => {
      expect(parseCalendarDate('2026-03-15', 'startDate').toISOString().slice(0, 10)).toBe('2026-03-15');
      expect(() => parseCalendarDate('2026-02-30', 'startDate')).toThrow();
      expect(() => parseCalendarDate('not-a-date', 'startDate')).toThrow();
    });

    it('requires explicit timezone offsets on interview timestamps', () => {
      expect(parseOffsetTimestamp('2026-06-01T09:30:00+05:30', 'scheduledAt')).toBeInstanceOf(Date);
      expect(parseOffsetTimestamp('2026-06-01T04:00:00Z', 'scheduledAt')).toBeInstanceOf(Date);
      expect(() => parseOffsetTimestamp('2026-06-01T09:30:00', 'scheduledAt')).toThrow();
    });
  });

  describe('vacancy transitions', () => {
    it('permits valid lifecycle transitions and rejects terminal ones', () => {
      expect(canTransitionVacancy('draft', 'pending_approval')).toBe(true);
      expect(canTransitionVacancy('draft', 'open')).toBe(true);
      expect(canTransitionVacancy('pending_approval', 'open')).toBe(true);
      expect(canTransitionVacancy('pending_approval', 'draft')).toBe(true);
      expect(canTransitionVacancy('open', 'on_hold')).toBe(true);
      expect(canTransitionVacancy('on_hold', 'open')).toBe(true);
      expect(canTransitionVacancy('open', 'filled')).toBe(true);
      expect(canTransitionVacancy('closed', 'open')).toBe(false);
      expect(canTransitionVacancy('filled', 'open')).toBe(false);
      expect(canTransitionVacancy('draft', 'filled')).toBe(false);
    });
  });

  describe('stage move validation', () => {
    it('enforces active application, active target, distinct stage and explicit terminal flows', () => {
      expect(validateStageMove('active', 's1', { id: 's2', kind: 'in_progress', isActive: true })).toEqual({ ok: true });
      expect(validateStageMove('rejected', 's1', { id: 's2', kind: 'in_progress', isActive: true })).toMatchObject({
        ok: false,
        code: 'APPLICATION_CLOSED',
      });
      expect(validateStageMove('active', 's1', { id: 's2', kind: 'in_progress', isActive: false })).toMatchObject({
        ok: false,
        code: 'STAGE_INACTIVE',
      });
      expect(validateStageMove('active', 's1', { id: 's1', kind: 'in_progress', isActive: true })).toMatchObject({
        ok: false,
        code: 'SAME_STAGE',
      });
      expect(validateStageMove('active', 's1', { id: 's5', kind: 'hired', isActive: true })).toMatchObject({
        ok: false,
        code: 'USE_HIRE_FLOW',
      });
      expect(validateStageMove('active', 's1', { id: 's6', kind: 'rejected', isActive: true })).toMatchObject({
        ok: false,
        code: 'USE_REJECT_FLOW',
      });
    });
  });

  describe('computePipelineFunnel', () => {
    it('computes stage reach, conversion rates, source breakdown and totals', () => {
      const report = computePipelineFunnel(
        [
          { status: 'open', headcount: 2, filledCount: 1 },
          { status: 'closed', headcount: 1, filledCount: 0 },
        ],
        [
          { id: 's1', code: 'applied', name: 'Applied', kind: 'initial', position: 0, isActive: true },
          { id: 's2', code: 'interview', name: 'Interview', kind: 'in_progress', position: 1, isActive: true },
          { id: 's3', code: 'hired', name: 'Hired', kind: 'hired', position: 2, isActive: true },
          { id: 's4', code: 'rejected', name: 'Rejected', kind: 'rejected', position: 3, isActive: true },
        ],
        [
          { id: 'a1', stageId: 's3', status: 'hired', candidateSource: 'referral' },
          { id: 'a2', stageId: 's4', status: 'rejected', candidateSource: 'job_board' },
          { id: 'a3', stageId: 's2', status: 'active', candidateSource: 'referral' },
          { id: 'a4', stageId: 's1', status: 'active', candidateSource: 'job_board' },
        ],
        [
          { applicationId: 'a1', toStageId: 's1' },
          { applicationId: 'a1', toStageId: 's2' },
          { applicationId: 'a1', toStageId: 's3' },
          { applicationId: 'a2', toStageId: 's1' },
          { applicationId: 'a2', toStageId: 's4' },
          { applicationId: 'a3', toStageId: 's1' },
          { applicationId: 'a3', toStageId: 's2' },
          { applicationId: 'a4', toStageId: 's1' },
        ],
      );

      expect(report.summary).toEqual({
        totalVacancies: 2,
        openVacancies: 1,
        totalHeadcount: 3,
        totalFilled: 1,
        totalApplications: 4,
        activeApplications: 2,
        hiredApplications: 1,
        rejectedApplications: 1,
        overallHireRate: '25.00',
      });
      expect(report.stages).toEqual([
        { stageId: 's1', code: 'applied', name: 'Applied', kind: 'initial', position: 0, currentCount: 1, reachedCount: 4, conversionRate: '100.00' },
        { stageId: 's2', code: 'interview', name: 'Interview', kind: 'in_progress', position: 1, currentCount: 1, reachedCount: 2, conversionRate: '50.00' },
        { stageId: 's3', code: 'hired', name: 'Hired', kind: 'hired', position: 2, currentCount: 1, reachedCount: 1, conversionRate: '25.00' },
        { stageId: 's4', code: 'rejected', name: 'Rejected', kind: 'rejected', position: 3, currentCount: 1, reachedCount: 1, conversionRate: '25.00' },
      ]);
      expect(report.sources).toEqual([
        { source: 'job_board', applications: 2, active: 1, hired: 0, rejected: 1, hireRate: '0.00' },
        { source: 'referral', applications: 2, active: 1, hired: 1, rejected: 0, hireRate: '50.00' },
      ]);
    });

    it('handles empty datasets safely without NaN', () => {
      const report = computePipelineFunnel([], [], [], []);
      expect(report.summary.overallHireRate).toBe('0.00');
      expect(report.stages).toEqual([]);
      expect(report.sources).toEqual([]);
    });
  });
});
