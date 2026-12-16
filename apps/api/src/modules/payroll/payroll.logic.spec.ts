import { Prisma } from '../../generated/prisma/client';
import {
  addDaysIso,
  calculateOvertimePay,
  calculateProgressiveTax,
  calculateUnpaidLeaveDeduction,
  computePayslip,
  dec,
  monthRangeIso,
  parseIsoDate,
  rangesOverlap,
  resolveComponentAmount,
  StatutoryRuleInput,
  StructureComponentInput,
  TaxBracket,
  validateTaxBrackets,
} from './payroll.logic';

const D = (v: string | number) => new Prisma.Decimal(v);

describe('payroll.logic (pure Decimal calculation engine)', () => {
  describe('calendar helpers', () => {
    it('parses valid YYYY-MM-DD dates and rejects invalid calendar dates', () => {
      expect(parseIsoDate('2026-03-15')).not.toBeNull();
      expect(parseIsoDate('2024-02-29')).not.toBeNull();
      expect(parseIsoDate('2026-02-29')).toBeNull();
      expect(parseIsoDate('2026-04-31')).toBeNull();
      expect(parseIsoDate('15-03-2026')).toBeNull();
    });

    it('adds days and computes month ranges accurately including leap years', () => {
      expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
      expect(addDaysIso('2024-03-01', -1)).toBe('2024-02-29');
      expect(monthRangeIso(2026, 2)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
      expect(monthRangeIso(2024, 2)).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    });

    it('detects inclusive date range overlaps including open-ended ranges', () => {
      expect(rangesOverlap('2026-01-01', '2026-06-30', '2026-07-01', null)).toBe(false);
      expect(rangesOverlap('2026-01-01', '2026-06-30', '2026-06-30', null)).toBe(true);
      expect(rangesOverlap('2026-01-01', null, '2026-05-01', '2026-12-31')).toBe(true);
      expect(rangesOverlap('2026-06-01', '2026-06-30', '2026-01-01', '2026-05-31')).toBe(false);
    });
  });

  describe('component resolution', () => {
    it('resolves fixed components and percent_of_basic components with Decimal rounding', () => {
      expect(resolveComponentAmount(D('100000'), 'fixed', D('15000.555')).toFixed(2)).toBe('15000.56');
      expect(resolveComponentAmount(D('100000'), 'percent_of_basic', D('12.5')).toFixed(2)).toBe('12500.00');
      expect(resolveComponentAmount(D('83333.33'), 'percent_of_basic', D('10')).toFixed(2)).toBe('8333.33');
      expect(resolveComponentAmount(D('100000'), 'fixed', D('0')).toFixed(2)).toBe('0.00');
    });
  });

  describe('overtime and unpaid leave', () => {
    it('computes overtime pay from minutes, workingDaysPerMonth, and multiplier', () => {
      // basic = 88,000, workingDays = 22, hoursPerDay = 8 => hourly = 500
      // 120 mins (2 hrs) * 500 * 1.5 = 1500.00
      expect(calculateOvertimePay(D('88000'), 120, 22, D('1.5')).toFixed(2)).toBe('1500.00');
      // 90 mins (1.5 hrs) * 500 * 2.0 = 1500.00
      expect(calculateOvertimePay(D('88000'), 90, 22, D('2')).toFixed(2)).toBe('1500.00');
      expect(calculateOvertimePay(D('88000'), 0, 22, D('1.5')).toFixed(2)).toBe('0.00');
    });

    it('computes unpaid leave deduction proportionally and caps at basic salary', () => {
      // basic = 110,000, 22 working days => 5,000/day; 2.5 days => 12,500.00
      expect(calculateUnpaidLeaveDeduction(D('110000'), D('2.5'), 22).toFixed(2)).toBe('12500.00');
      // 30 unpaid days in a 22-day month caps at basic salary
      expect(calculateUnpaidLeaveDeduction(D('110000'), D('30'), 22).toFixed(2)).toBe('110000.00');
      expect(calculateUnpaidLeaveDeduction(D('110000'), D('0'), 22).toFixed(2)).toBe('0.00');
    });
  });

  describe('progressive tax brackets', () => {
    const sampleBrackets: TaxBracket[] = [
      { min: D('0'), max: D('100000'), ratePercent: D('0') },
      { min: D('100000'), max: D('141667'), ratePercent: D('6') },
      { min: D('141667'), max: D('183333'), ratePercent: D('12') },
      { min: D('183333'), max: null, ratePercent: D('18') },
    ];

    it('validates ascending contiguous brackets', () => {
      expect(validateTaxBrackets(sampleBrackets)).toBeNull();
      expect(validateTaxBrackets([])).not.toBeNull();
      // Gap between 100000 and 120000
      expect(
        validateTaxBrackets([
          { min: D('0'), max: D('100000'), ratePercent: D('0') },
          { min: D('120000'), max: null, ratePercent: D('10') },
        ]),
      ).not.toBeNull();
      // Overlap between 100000 and 90000
      expect(
        validateTaxBrackets([
          { min: D('0'), max: D('100000'), ratePercent: D('0') },
          { min: D('90000'), max: null, ratePercent: D('10') },
        ]),
      ).not.toBeNull();
      // Unbounded bracket before end
      expect(
        validateTaxBrackets([
          { min: D('0'), max: null, ratePercent: D('0') },
          { min: D('100000'), max: null, ratePercent: D('10') },
        ]),
      ).not.toBeNull();
      // Invalid rate > 100
      expect(
        validateTaxBrackets([{ min: D('0'), max: null, ratePercent: D('105') }]),
      ).not.toBeNull();
    });

    it('calculates marginal tax across brackets accurately', () => {
      expect(calculateProgressiveTax(D('90000'), sampleBrackets).toFixed(2)).toBe('0.00');
      expect(calculateProgressiveTax(D('100000'), sampleBrackets).toFixed(2)).toBe('0.00');
      // 41667 * 6% = 2500.02
      expect(calculateProgressiveTax(D('141667'), sampleBrackets).toFixed(2)).toBe('2500.02');
      // 41667 * 6% (2500.02) + 41666 * 12% (4999.92) + 16667 * 18% (3000.06) = 10500.00
      expect(calculateProgressiveTax(D('200000'), sampleBrackets).toFixed(2)).toBe('10500.00');
    });
  });

  describe('computePayslip (end-to-end pure calculation)', () => {
    const components: StructureComponentInput[] = [
      {
        componentId: 'comp-transport',
        code: 'TRANS',
        name: 'Transport Allowance',
        kind: 'earning',
        calcType: 'fixed',
        amount: D('15000'),
        isTaxable: true,
        isStatutoryBase: false,
      },
      {
        componentId: 'comp-cola',
        code: 'COLA',
        name: 'Cost of Living Allowance',
        kind: 'earning',
        calcType: 'percent_of_basic',
        amount: D('10'),
        isTaxable: true,
        isStatutoryBase: true,
      },
      {
        componentId: 'comp-welfare',
        code: 'WELFARE',
        name: 'Staff Welfare Fund',
        kind: 'deduction',
        calcType: 'fixed',
        amount: D('1000'),
        isTaxable: false,
        isStatutoryBase: false,
      },
    ];

    const statutoryRules: StatutoryRuleInput[] = [
      {
        code: 'EPF_EMP',
        name: 'EPF Employee (8%)',
        ruleType: 'percentage_employee',
        ratePercent: D('8'),
        brackets: [],
        baseType: 'statutory_base',
      },
      {
        code: 'EPF_ER',
        name: 'EPF Employer (12%)',
        ruleType: 'percentage_employer',
        ratePercent: D('12'),
        brackets: [],
        baseType: 'statutory_base',
      },
      {
        code: 'ETF_ER',
        name: 'ETF Employer (3%)',
        ruleType: 'percentage_employer',
        ratePercent: D('3'),
        brackets: [],
        baseType: 'statutory_base',
      },
      {
        code: 'APIT',
        name: 'APIT Progressive Income Tax',
        ruleType: 'progressive_tax',
        ratePercent: null,
        brackets: [
          { min: D('0'), max: D('100000'), ratePercent: D('0') },
          { min: D('100000'), max: D('200000'), ratePercent: D('6') },
          { min: D('200000'), max: null, ratePercent: D('12') },
        ],
        baseType: 'taxable',
      },
    ];

    it('computes full payslip with components, override, overtime, bonus, and statutory rules', () => {
      // Basic = 176,000, workingDays = 22 => daily = 8,000, hourly = 1,000
      // TRANS overridden to 20,000 (earning, taxable, not statutory base)
      // COLA = 10% of 176,000 = 17,600 (earning, taxable, statutory base)
      // OT = 120 mins (2h) * 1,000 * 1.5 = 3,000 (earning, taxable)
      // Bonus = 5,000 (earning, taxable)
      // Gross = 176,000 + 20,000 + 17,600 + 3,000 + 5,000 = 221,600.00
      // Statutory base = 176,000 + 17,600 = 193,600.00
      //   EPF_EMP (8%) = 15,488.00
      //   EPF_ER (12%) = 23,232.00
      //   ETF_ER (3%)  = 5,808.00
      //   Total employer contrib = 29,040.00
      // Taxable base = 221,600.00
      //   APIT = (100,000 * 6%) + (21,600 * 12%) = 6,000 + 2,592 = 8,592.00
      // Deductions = WELFARE (1,000) + EPF_EMP (15,488) + APIT (8,592) = 25,080.00
      // Net = 221,600 - 25,080 = 196,520.00
      const res = computePayslip({
        basicSalary: D('176000'),
        components,
        overrides: [{ componentId: 'comp-transport', amount: D('20000') }],
        workingDaysPerMonth: 22,
        overtimeMinutes: 120,
        overtimeRateMultiplier: D('1.5'),
        unpaidLeaveDays: D('0'),
        bonusPay: D('5000'),
        statutoryRules,
      });

      expect(res.basicSalary.toFixed(2)).toBe('176000.00');
      expect(res.overtimePay.toFixed(2)).toBe('3000.00');
      expect(res.bonusPay.toFixed(2)).toBe('5000.00');
      expect(res.unpaidLeaveDeduction.toFixed(2)).toBe('0.00');
      expect(res.grossPay.toFixed(2)).toBe('221600.00');
      expect(res.totalDeductions.toFixed(2)).toBe('25080.00');
      expect(res.netPay.toFixed(2)).toBe('196520.00');
      expect(res.employerContrib.toFixed(2)).toBe('29040.00');
      // Accounting identity: gross = deductions + net
      expect(res.totalDeductions.plus(res.netPay).toFixed(2)).toBe(res.grossPay.toFixed(2));
      expect(res.lines.find((l) => l.code === 'TRANS')?.amount).toBe('20000.00');
      expect(res.lines.find((l) => l.code === 'EPF_EMP')?.amount).toBe('15488.00');
      expect(res.lines.find((l) => l.code === 'APIT')?.amount).toBe('8592.00');
      expect(res.lines.find((l) => l.code === 'ETF_ER')?.amount).toBe('5808.00');
    });

    it('reduces statutory and taxable bases when unpaid leave is taken and preserves gross = deductions + net', () => {
      // Basic = 110,000, workingDays = 22 => daily = 5,000
      // 2 days unpaid leave => deduction = 10,000
      // Effective basic = 100,000
      // No components, EPF 8% on statutory_base (= 100,000) => 8,000
      // APIT on taxable (= 100,000) => 0
      const res = computePayslip({
        basicSalary: D('110000'),
        components: [],
        workingDaysPerMonth: 22,
        overtimeMinutes: 0,
        overtimeRateMultiplier: D('1.5'),
        unpaidLeaveDays: D('2'),
        statutoryRules,
      });

      expect(res.unpaidLeaveDeduction.toFixed(2)).toBe('10000.00');
      expect(res.grossPay.toFixed(2)).toBe('110000.00');
      expect(res.totalDeductions.toFixed(2)).toBe('18000.00'); // 10,000 unpaid + 8,000 EPF
      expect(res.netPay.toFixed(2)).toBe('92000.00');
      expect(res.employerContrib.toFixed(2)).toBe('15000.00'); // 12% + 3% on 100,000
      expect(dec(res.totalDeductions).plus(res.netPay).toFixed(2)).toBe(res.grossPay.toFixed(2));
    });

    it('computes daily-rated factory payroll sheet with approved paid leave, target bonus, advances, and EPF daily rate', () => {
      // Matches 11-NOV-salary.xlsm Row 6 (V.M.DHAMITH SURANGA):
      // Day salary = 1,000, Leave salary = 2,400, Days worked = 23.5 -> Earned basic = 23,500
      // Approved paid leave = 0.5 days -> Leave pay = 1,200
      // Target bonus = 38,900, Attendance bonus = 800 -> Gross = 64,400
      // Advances = 10,000 + 10,000 = 20,000, Recovery = 1,500
      // EPF daily rate = 1,200 -> EPF basic = 23.5 * 1,200 = 28,200 -> Employee EPF 8% = 2,256, Employer EPF 12% = 3,384
      // Net salary = 64,400 - (20,000 + 1,500 + 2,256) = 40,644.00
      const epfOnlyRules: StatutoryRuleInput[] = [
        { code: 'EPF_EMP', name: 'EPF Employee 8%', ruleType: 'percentage_employee', ratePercent: D('8'), brackets: [], baseType: 'statutory_base' },
        { code: 'EPF_ER', name: 'EPF Employer 12%', ruleType: 'percentage_employer', ratePercent: D('12'), brackets: [], baseType: 'statutory_base' },
      ];
      const res = computePayslip({
        basicSalary: D('1000'),
        components: [],
        workingDaysPerMonth: 25,
        overtimeMinutes: 0,
        overtimeRateMultiplier: D('1.5'),
        unpaidLeaveDays: D('0'),
        statutoryRules: epfOnlyRules,
        payType: 'daily',
        daysWorked: D('23.5'),
        approvedPaidLeaveDays: D('0.5'),
        leaveSalaryRate: D('2400'),
        targetBonus: D('38900'),
        attendanceBonus: D('800'),
        salaryAdvance1: D('10000'),
        salaryAdvance2: D('10000'),
        recovery: D('1500'),
        epfNo: '30',
        epfEnabled: true,
        epfDailyRate: D('1200'),
      });

      expect(res.basicSalary.toFixed(2)).toBe('23500.00');
      expect(res.grossPay.toFixed(2)).toBe('64400.00');
      expect(res.totalDeductions.toFixed(2)).toBe('23756.00');
      expect(res.netPay.toFixed(2)).toBe('40644.00');
      expect(res.employerContrib.toFixed(2)).toBe('3384.00');
      expect(res.sheet.payableLeaveAmount).toBe('1200.00');
      expect(res.sheet.epfBasicSalary).toBe('28200.00');
      expect(res.sheet.employeeEpf).toBe('2256.00');
      expect(res.sheet.employerEpf).toBe('3384.00');
      expect(res.sheet.totalEpf).toBe('5640.00');
      expect(dec(res.totalDeductions).plus(res.netPay).toFixed(2)).toBe(res.grossPay.toFixed(2));
    });

    it('skips EPF rules when epfEnabled is false and tracks loan closing balance', () => {
      // Matches 11-NOV-salary.xlsm Row 5 (RIZWAN):
      // Monthly = 71,500, Target = 18,500, Advance = 20,000, Recovery = 1,000, Loan open = 125,000, deduct = 5,000 -> close = 120,000, EPF disabled
      // Net = 71,500 + 18,500 - (20,000 + 1,000 + 5,000) = 64,000.00
      const epfOnlyRules: StatutoryRuleInput[] = [
        { code: 'EPF_EMP', name: 'EPF Employee 8%', ruleType: 'percentage_employee', ratePercent: D('8'), brackets: [], baseType: 'statutory_base' },
        { code: 'EPF_ER', name: 'EPF Employer 12%', ruleType: 'percentage_employer', ratePercent: D('12'), brackets: [], baseType: 'statutory_base' },
      ];
      const res = computePayslip({
        basicSalary: D('71500'),
        components: [],
        workingDaysPerMonth: 25,
        overtimeMinutes: 0,
        overtimeRateMultiplier: D('1.5'),
        unpaidLeaveDays: D('0'),
        statutoryRules: epfOnlyRules,
        payType: 'monthly',
        targetBonus: D('18500'),
        salaryAdvance3: D('20000'),
        recovery: D('1000'),
        loanOpenBalance: D('125000'),
        loanDeduct: D('5000'),
        epfEnabled: false,
      });

      expect(res.grossPay.toFixed(2)).toBe('90000.00');
      expect(res.totalDeductions.toFixed(2)).toBe('26000.00');
      expect(res.netPay.toFixed(2)).toBe('64000.00');
      expect(res.employerContrib.toFixed(2)).toBe('0.00');
      expect(res.sheet.loanCloseBalance).toBe('120000.00');
      expect(res.sheet.otRate).toBe('536.25');
    });
  });
});
