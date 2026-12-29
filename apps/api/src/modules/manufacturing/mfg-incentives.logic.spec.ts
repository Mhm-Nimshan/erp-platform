import { computeDailyEarnings, computeProgressiveIncentive, distributeTeamIncentive } from './mfg-incentives.logic';

describe('mfg-incentives.logic', () => {
  const sofaSlabs = [
    { slabOrder: 1, fromSet: 1, toSet: 1, incentivePerSet: '500' },
    { slabOrder: 2, fromSet: 2, toSet: 2, incentivePerSet: '750' },
    { slabOrder: 3, fromSet: 3, toSet: 3, incentivePerSet: '1000' },
    { slabOrder: 4, fromSet: 4, toSet: null, incentivePerSet: '1250' },
  ];

  it('computes progressive target slabs accurately (1st=500, 2nd=750, 3rd=1000, 4th+=1250)', () => {
    expect(computeProgressiveIncentive('1', '1', '1', 'pro_rata', '50', sofaSlabs).grossIncentive.toFixed(2)).toBe('500.00');
    expect(computeProgressiveIncentive('2', '1', '1', 'pro_rata', '50', sofaSlabs).grossIncentive.toFixed(2)).toBe('1250.00');
    expect(computeProgressiveIncentive('3', '1', '1', 'pro_rata', '50', sofaSlabs).grossIncentive.toFixed(2)).toBe('2250.00');
    expect(computeProgressiveIncentive('4', '1', '1', 'pro_rata', '50', sofaSlabs).grossIncentive.toFixed(2)).toBe('3500.00');
    expect(computeProgressiveIncentive('5', '1', '1', 'pro_rata', '50', sofaSlabs).grossIncentive.toFixed(2)).toBe('4750.00');
  });

  it('supports partial completion rules (pro_rata vs none)', () => {
    const proRata = computeProgressiveIncentive('1.5', '1', '1', 'pro_rata', '50', sofaSlabs);
    // 1st set = 500, 0.5 of 2nd set (750) = 375 -> 875.00
    expect(proRata.grossIncentive.toFixed(2)).toBe('875.00');

    const wholeOnly = computeProgressiveIncentive('1.5', '1', '1', 'none', '50', sofaSlabs);
    expect(wholeOnly.grossIncentive.toFixed(2)).toBe('500.00');
  });

  it('distributes team incentives with exact cent reconciliation', () => {
    const shares = distributeTeamIncentive(
      '1000.00',
      [
        { employeeId: 'e1', shareWeight: '1' },
        { employeeId: 'e2', shareWeight: '1' },
        { employeeId: 'e3', shareWeight: '1' },
      ],
      'equal',
    );
    const total = shares.reduce((acc, s) => acc + Number(s.amount), 0);
    expect(total.toFixed(2)).toBe('1000.00');
    expect(shares[0]!.amount.toFixed(2)).toBe('333.33');
    expect(shares[2]!.amount.toFixed(2)).toBe('333.34');
  });

  it('calculates daily earnings without allowing negative incentives to reduce basic salary', () => {
    const res = computeDailyEarnings({
      basicDailySalary: '2500',
      approvedIncentives: '2250',
      overtimePay: '400',
      otherAllowances: '200',
      authorizedDeductions: '150',
    });
    expect(res.netDailyEarnings.toFixed(2)).toBe('5200.00');

    const floored = computeDailyEarnings({
      basicDailySalary: '2500',
      approvedIncentives: '-500',
      overtimePay: '0',
      otherAllowances: '0',
      authorizedDeductions: '0',
    });
    expect(floored.approvedIncentives.toFixed(2)).toBe('0.00');
    expect(floored.netDailyEarnings.toFixed(2)).toBe('2500.00');
  });
});
