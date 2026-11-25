import { Prisma } from '../../generated/prisma/client';
import {
  anonymousOrderKey,
  APPRAISAL_STATUSES,
  AppraisalStatus,
  canTransition,
  DEFAULT_RATING_SCALE,
  nearestLevel,
  nextStatus,
  overallScore,
  scaleProblem,
  visibility,
  weightedMean,
  weightsFit,
} from './performance.logic';

const D = (n: number | string) => new Prisma.Decimal(n);

describe('performance.logic', () => {
  describe('appraisal state machine', () => {
    it('follows the strict 6-state linear path', () => {
      expect(APPRAISAL_STATUSES).toEqual([
        'draft',
        'self_submitted',
        'manager_submitted',
        'calibrated',
        'finalized',
        'acknowledged',
      ]);
      expect(nextStatus('draft')).toBe('self_submitted');
      expect(nextStatus('self_submitted')).toBe('manager_submitted');
      expect(nextStatus('manager_submitted')).toBe('calibrated');
      expect(nextStatus('calibrated')).toBe('finalized');
      expect(nextStatus('finalized')).toBe('acknowledged');
      expect(nextStatus('acknowledged')).toBeNull();
    });

    it('permits only single-step forward transitions and rejects skips, self-loops, and rollbacks', () => {
      for (let i = 0; i < APPRAISAL_STATUSES.length; i++) {
        for (let j = 0; j < APPRAISAL_STATUSES.length; j++) {
          const from = APPRAISAL_STATUSES[i]!;
          const to = APPRAISAL_STATUSES[j]!;
          expect(canTransition(from, to)).toBe(j === i + 1);
        }
      }
    });
  });

  describe('weightedMean', () => {
    it('returns null for empty list or when all weights are zero/negative', () => {
      expect(weightedMean([])).toBeNull();
      expect(weightedMean([{ rating: 5, weight: 0 }, { rating: 4, weight: -10 }])).toBeNull();
    });

    it('computes exact unrounded weighted mean ignoring zero-weight items', () => {
      const m = weightedMean([
        { rating: 4, weight: 60 },
        { rating: 2, weight: 40 },
        { rating: 5, weight: 0 },
      ]);
      expect(m?.toFixed(2)).toBe('3.20');

      const thirds = weightedMean([
        { rating: 5, weight: D('33.33') },
        { rating: 4, weight: D('66.67') },
      ]);
      expect(thirds?.toFixed(4)).toBe('4.3333');
    });
  });

  describe('overallScore', () => {
    it('returns null when neither goals nor competencies carry weight', () => {
      expect(overallScore([], [], 70)).toBeNull();
      expect(overallScore([{ rating: 4, weight: 0 }], [{ rating: 3, weight: 0 }], 70)).toBeNull();
    });

    it('hands 100% share to whichever group has weighted items', () => {
      const goalsOnly = overallScore(
        [{ rating: 4, weight: 50 }, { rating: 3, weight: 50 }],
        [],
        70,
      );
      expect(goalsOnly?.toFixed(2)).toBe('3.50');

      const compsOnly = overallScore(
        [],
        [{ rating: 5, weight: 20 }, { rating: 2, weight: 80 }],
        70,
      );
      expect(compsOnly?.toFixed(2)).toBe('2.60');
    });

    it('combines goals and competencies using goalsShare with half-up rounding to 2 decimals', () => {
      // goals mean = 4.0, comps mean = 3.0, 70/30 -> 3.70
      expect(
        overallScore([{ rating: 4, weight: 100 }], [{ rating: 3, weight: 100 }], 70)?.toFixed(2),
      ).toBe('3.70');

      // goals mean = 3.5 (4@50, 3@50), comps mean = 4.25 (5@25, 4@75)
      // 70% * 3.5 + 30% * 4.25 = 2.45 + 1.275 = 3.725 -> half up -> 3.73
      expect(
        overallScore(
          [{ rating: 4, weight: 50 }, { rating: 3, weight: 50 }],
          [{ rating: 5, weight: 25 }, { rating: 4, weight: 75 }],
          70,
        )?.toFixed(2),
      ).toBe('3.73');

      // Edge shares: 0% goals and 100% goals
      expect(
        overallScore([{ rating: 5, weight: 100 }], [{ rating: 2, weight: 100 }], 0)?.toFixed(2),
      ).toBe('2.00');
      expect(
        overallScore([{ rating: 5, weight: 100 }], [{ rating: 2, weight: 100 }], 100)?.toFixed(2),
      ).toBe('5.00');
    });
  });

  describe('nearestLevel', () => {
    it('throws on empty scale', () => {
      expect(() => nearestLevel(3, [])).toThrow('empty rating scale');
    });

    it('rounds half-up and clamps to scale bounds even with unsorted input', () => {
      const shuffled = [...DEFAULT_RATING_SCALE].reverse();
      expect(nearestLevel('2.49', shuffled).value).toBe(2);
      expect(nearestLevel('2.50', shuffled).value).toBe(3);
      expect(nearestLevel('3.50', shuffled).value).toBe(4);
      expect(nearestLevel(D('0.20'), shuffled).value).toBe(1);
      expect(nearestLevel(D('8.90'), shuffled).value).toBe(5);
      expect(nearestLevel('4.00', shuffled).label).toBe('Exceeds expectations');
    });
  });

  describe('scaleProblem', () => {
    it('accepts valid 3..10 scales with contiguous 1..N values and unique non-empty labels', () => {
      expect(scaleProblem(DEFAULT_RATING_SCALE)).toBeNull();
      expect(
        scaleProblem([
          { value: 3, label: 'High' },
          { value: 1, label: 'Low' },
          { value: 2, label: 'Mid' },
        ]),
      ).toBeNull();
      const ten = Array.from({ length: 10 }, (_, i) => ({ value: i + 1, label: `Level ${i + 1}` }));
      expect(scaleProblem(ten)).toBeNull();
    });

    it('rejects too few/many levels, gaps, duplicates, and empty/duplicate labels', () => {
      expect(scaleProblem([{ value: 1, label: 'A' }, { value: 2, label: 'B' }])).toMatch(/between 3 and 10/);
      const eleven = Array.from({ length: 11 }, (_, i) => ({ value: i + 1, label: `L${i + 1}` }));
      expect(scaleProblem(eleven)).toMatch(/between 3 and 10/);

      expect(
        scaleProblem([
          { value: 1, label: 'A' },
          { value: 2, label: 'B' },
          { value: 4, label: 'C' },
        ]),
      ).toMatch(/1\.\.N/);

      expect(
        scaleProblem([
          { value: 2, label: 'A' },
          { value: 3, label: 'B' },
          { value: 4, label: 'C' },
        ]),
      ).toMatch(/1\.\.N/);

      expect(
        scaleProblem([
          { value: 1, label: 'A' },
          { value: 2, label: '   ' },
          { value: 3, label: 'C' },
        ]),
      ).toMatch(/unique and not empty/);

      expect(
        scaleProblem([
          { value: 1, label: 'Good' },
          { value: 2, label: ' good ' },
          { value: 3, label: 'Great' },
        ]),
      ).toMatch(/unique and not empty/);
    });
  });

  describe('weightsFit', () => {
    it('uses exact decimal arithmetic without floating-point drift', () => {
      expect(weightsFit(['33.33', '33.33'], '33.34')).toBe(true);
      expect(weightsFit(['33.33', '33.33'], '33.35')).toBe(false);
      expect(weightsFit([0.1, 0.2], 99.7)).toBe(true);
      expect(weightsFit([], 100)).toBe(true);
      expect(weightsFit([], '100.01')).toBe(false);
    });
  });

  describe('visibility', () => {
    it('hides manager and outcome from the employee until finalized even when isHr/isManager are also true', () => {
      const preFinal: AppraisalStatus[] = ['draft', 'self_submitted', 'manager_submitted', 'calibrated'];
      for (const s of preFinal) {
        expect(visibility(s, { isOwn: true, isManager: true, isHr: true })).toEqual({
          self: true,
          manager: false,
          outcome: false,
        });
      }
      for (const s of ['finalized', 'acknowledged'] as AppraisalStatus[]) {
        expect(visibility(s, { isOwn: true, isManager: false, isHr: false })).toEqual({
          self: true,
          manager: true,
          outcome: true,
        });
      }
    });

    it('gates manager and HR views cleanly by appraisal status', () => {
      expect(visibility('draft', { isOwn: false, isManager: true, isHr: false })).toEqual({
        self: false,
        manager: true,
        outcome: false,
      });
      expect(visibility('self_submitted', { isOwn: false, isManager: true, isHr: false })).toEqual({
        self: true,
        manager: true,
        outcome: false,
      });
      expect(visibility('manager_submitted', { isOwn: false, isManager: true, isHr: false })).toEqual({
        self: true,
        manager: true,
        outcome: true,
      });

      expect(visibility('draft', { isOwn: false, isManager: false, isHr: true })).toEqual({
        self: false,
        manager: false,
        outcome: false,
      });
      expect(visibility('self_submitted', { isOwn: false, isManager: false, isHr: true })).toEqual({
        self: true,
        manager: false,
        outcome: false,
      });
      expect(visibility('manager_submitted', { isOwn: false, isManager: false, isHr: true })).toEqual({
        self: true,
        manager: true,
        outcome: true,
      });

      expect(visibility('acknowledged', { isOwn: false, isManager: false, isHr: false })).toEqual({
        self: false,
        manager: false,
        outcome: false,
      });
    });
  });

  describe('anonymousOrderKey', () => {
    it('is deterministic 8-hex-char hash sensitive to text and salt', () => {
      const a = anonymousOrderKey('Great collaborator', 'cycle-1:emp-1');
      const b = anonymousOrderKey('Great collaborator', 'cycle-1:emp-1');
      const diffText = anonymousOrderKey('Needs clearer docs', 'cycle-1:emp-1');
      const diffSalt = anonymousOrderKey('Great collaborator', 'cycle-2:emp-1');

      expect(a).toMatch(/^[0-9a-f]{8}$/);
      expect(a).toBe(b);
      expect(a).not.toBe(diffText);
      expect(a).not.toBe(diffSalt);
    });
  });
});
