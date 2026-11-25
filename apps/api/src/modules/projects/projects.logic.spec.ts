import {
  calculateBudgetVariance,
  calculateLineCost,
  calculateProjectProgress,
  canTransitionProjectStatus,
  parseIsoDate,
  resolveEffectiveCostRate,
  sumTimesheetHours,
  timesheetWeekBounds,
  wouldCreateCycle,
} from './projects.logic';

describe('projects.logic', () => {
  describe('parseIsoDate', () => {
    it('accepts valid YYYY-MM-DD and rejects impossible calendar dates', () => {
      expect(parseIsoDate('2026-03-15')?.toISOString().slice(0, 10)).toBe('2026-03-15');
      expect(parseIsoDate('2024-02-29')?.toISOString().slice(0, 10)).toBe('2024-02-29'); // leap year
      expect(parseIsoDate('2026-02-29')).toBeNull();
      expect(parseIsoDate('2026-02-30')).toBeNull();
      expect(parseIsoDate('15-03-2026')).toBeNull();
    });
  });

  describe('canTransitionProjectStatus', () => {
    it('enforces valid lifecycle transitions', () => {
      expect(canTransitionProjectStatus('planning', 'active')).toBe(true);
      expect(canTransitionProjectStatus('planning', 'completed')).toBe(false);
      expect(canTransitionProjectStatus('active', 'on_hold')).toBe(true);
      expect(canTransitionProjectStatus('active', 'completed')).toBe(true);
      expect(canTransitionProjectStatus('on_hold', 'active')).toBe(true);
      expect(canTransitionProjectStatus('completed', 'active')).toBe(false);
      expect(canTransitionProjectStatus('cancelled', 'active')).toBe(false);
    });
  });

  describe('wouldCreateCycle (DAG check)', () => {
    it('rejects self-dependencies', () => {
      expect(wouldCreateCycle([], 'A', 'A')).toBe(true);
    });

    it('rejects direct 2-node cycles', () => {
      const edges = [{ taskId: 'B', dependsOnTaskId: 'A' }];
      expect(wouldCreateCycle(edges, 'A', 'B')).toBe(true);
      expect(wouldCreateCycle(edges, 'C', 'B')).toBe(false);
    });

    it('rejects transitive cycles across multiple hops', () => {
      const edges = [
        { taskId: 'B', dependsOnTaskId: 'A' },
        { taskId: 'C', dependsOnTaskId: 'B' },
        { taskId: 'D', dependsOnTaskId: 'C' },
      ];
      expect(wouldCreateCycle(edges, 'A', 'D')).toBe(true);
      expect(wouldCreateCycle(edges, 'B', 'D')).toBe(true);
      expect(wouldCreateCycle(edges, 'D', 'A')).toBe(false);
    });

    it('allows valid diamond DAGs without false positives', () => {
      const edges = [
        { taskId: 'B', dependsOnTaskId: 'A' },
        { taskId: 'C', dependsOnTaskId: 'A' },
        { taskId: 'D', dependsOnTaskId: 'B' },
      ];
      // D also depends on C -> diamond DAG, acyclic
      expect(wouldCreateCycle(edges, 'D', 'C')).toBe(false);
      // A depends on D -> cycle
      expect(wouldCreateCycle([...edges, { taskId: 'D', dependsOnTaskId: 'C' }], 'A', 'D')).toBe(true);
    });
  });

  describe('calculateProjectProgress', () => {
    it('handles empty and all-cancelled task sets', () => {
      expect(calculateProjectProgress([])).toEqual({
        totalTasks: 0,
        activeTasks: 0,
        doneTasks: 0,
        cancelledTasks: 0,
        progressPct: '0.00',
      });
      expect(calculateProjectProgress(['cancelled', 'cancelled'])).toEqual({
        totalTasks: 2,
        activeTasks: 0,
        doneTasks: 0,
        cancelledTasks: 2,
        progressPct: '0.00',
      });
    });

    it('excludes cancelled tasks from denominator and rounds half-up', () => {
      expect(calculateProjectProgress(['done', 'in_progress', 'todo', 'cancelled'])).toEqual({
        totalTasks: 4,
        activeTasks: 3,
        doneTasks: 1,
        cancelledTasks: 1,
        progressPct: '33.33',
      });
      expect(calculateProjectProgress(['done', 'done', 'in_review'])).toEqual({
        totalTasks: 3,
        activeTasks: 3,
        doneTasks: 2,
        cancelledTasks: 0,
        progressPct: '66.67',
      });
    });
  });

  describe('timesheetWeekBounds', () => {
    it('computes Monday-to-Sunday bounds for any weekday', () => {
      // 2026-06-10 is a Wednesday -> Mon 2026-06-08 .. Sun 2026-06-14
      expect(timesheetWeekBounds('2026-06-10')).toEqual({
        periodStart: '2026-06-08',
        periodEnd: '2026-06-14',
      });
      // Monday itself
      expect(timesheetWeekBounds('2026-06-08')).toEqual({
        periodStart: '2026-06-08',
        periodEnd: '2026-06-14',
      });
      // Sunday itself
      expect(timesheetWeekBounds('2026-06-14')).toEqual({
        periodStart: '2026-06-08',
        periodEnd: '2026-06-14',
      });
    });

    it('handles year boundary and custom Sunday week start', () => {
      // 2026-01-01 is Thursday -> Mon 2025-12-29 .. Sun 2026-01-04
      expect(timesheetWeekBounds('2026-01-01')).toEqual({
        periodStart: '2025-12-29',
        periodEnd: '2026-01-04',
      });
      // Sunday start: 2026-06-10 (Wed) -> Sun 2026-06-07 .. Sat 2026-06-13
      expect(timesheetWeekBounds('2026-06-10', 0)).toEqual({
        periodStart: '2026-06-07',
        periodEnd: '2026-06-13',
      });
    });
  });

  describe('sumTimesheetHours', () => {
    it('totals hours accurately with Decimal and detects days exceeding 24h', () => {
      const ok = sumTimesheetHours([
        { workDate: '2026-06-08', hours: '7.50' },
        { workDate: '2026-06-08', hours: '4.25' },
        { workDate: '2026-06-09', hours: '24.00' },
      ]);
      expect(ok.totalHours.toFixed(2)).toBe('35.75');
      expect(ok.byDate.get('2026-06-08')?.toFixed(2)).toBe('11.75');
      expect(ok.exceededDates).toEqual([]);

      const bad = sumTimesheetHours([
        { workDate: '2026-06-09', hours: '16.00' },
        { workDate: '2026-06-09', hours: '8.25' },
        { workDate: '2026-06-08', hours: '12.50' },
        { workDate: '2026-06-08', hours: '12.50' },
      ]);
      expect(bad.totalHours.toFixed(2)).toBe('49.25');
      expect(bad.exceededDates).toEqual(['2026-06-08', '2026-06-09']);
    });
  });

  describe('resolveEffectiveCostRate & calculateLineCost', () => {
    const rates = [
      { effectiveFrom: '2025-01-01', hourlyRate: '50.0000' },
      { effectiveFrom: '2026-01-01', hourlyRate: '65.5000' },
      { effectiveFrom: '2026-07-01', hourlyRate: '80.0000' },
    ];

    it('prefers project member override over general effective-dated rates', () => {
      expect(resolveEffectiveCostRate('95.25', rates, '2026-06-10').toFixed(4)).toBe('95.2500');
      expect(resolveEffectiveCostRate('0', rates, '2026-06-10').toFixed(4)).toBe('0.0000');
    });

    it('resolves the latest rate on or before the work date', () => {
      expect(resolveEffectiveCostRate(null, rates, '2024-12-31').toFixed(4)).toBe('0.0000');
      expect(resolveEffectiveCostRate(null, rates, '2025-01-01').toFixed(4)).toBe('50.0000');
      expect(resolveEffectiveCostRate(null, rates, '2025-12-31').toFixed(4)).toBe('50.0000');
      expect(resolveEffectiveCostRate(null, rates, '2026-01-01').toFixed(4)).toBe('65.5000');
      expect(resolveEffectiveCostRate(null, rates, '2026-06-30').toFixed(4)).toBe('65.5000');
      expect(resolveEffectiveCostRate(null, rates, '2026-07-01').toFixed(4)).toBe('80.0000');
    });

    it('computes exact line cost without floating point drift', () => {
      expect(calculateLineCost('7.50', '65.3333').toFixed(4)).toBe('489.9998');
      expect(calculateLineCost('0.30', '100.10').toFixed(4)).toBe('30.0300');
    });
  });

  describe('calculateBudgetVariance', () => {
    it('computes exact category and total actuals, variances, burn % and reversals', () => {
      const report = calculateBudgetVariance(
        [
          { category: 'labour', amount: '10000.00' },
          { category: 'materials', amount: '2500.00' },
          { category: 'travel', amount: '500.00' },
        ],
        [
          { category: 'labour', amount: '3250.50', hours: '50.00' },
          { category: 'labour', amount: '1249.50', hours: '18.50' },
          { category: 'materials', amount: '1000.00', hours: '0' },
          { category: 'materials', amount: '-250.00', hours: '0' }, // reversal
          { category: 'travel', amount: '600.00', hours: '0' }, // over budget
        ],
      );

      expect(report.budgetTotal).toBe('13000.00');
      expect(report.actualTotal).toBe('5850.00');
      expect(report.labourCost).toBe('4500.00');
      expect(report.expenseCost).toBe('1350.00');
      expect(report.variance).toBe('7150.00');
      expect(report.burnPct).toBe('45.00');
      expect(report.loggedHours).toBe('68.50');

      const labour = report.byCategory.find((c) => c.category === 'labour')!;
      expect(labour).toEqual({
        category: 'labour',
        budget: '10000.00',
        actual: '4500.00',
        variance: '5500.00',
        burnPct: '45.00',
      });

      const travel = report.byCategory.find((c) => c.category === 'travel')!;
      expect(travel).toEqual({
        category: 'travel',
        budget: '500.00',
        actual: '600.00',
        variance: '-100.00',
        burnPct: '120.00',
      });

      const other = report.byCategory.find((c) => c.category === 'other')!;
      expect(other.burnPct).toBeNull();
    });
  });
});
