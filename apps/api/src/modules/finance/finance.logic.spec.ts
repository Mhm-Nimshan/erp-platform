import { Prisma } from '../../generated/prisma/client';
import {
  AccountSummaryInput,
  buildAgeingReport,
  buildBalanceSheet,
  buildCashFlow,
  buildProfitAndLoss,
  buildTrialBalance,
  calculateTaxAmount,
  checkJournalBalance,
  classifyAgeingBucket,
  defaultNormalBalance,
  generateMonthlyPeriods,
  wouldCreateCycle,
} from './finance.logic';
import { parseIsoDate } from './finance.shared';

const d = (v: string | number) => new Prisma.Decimal(v);

describe('finance.logic', () => {
  describe('checkJournalBalance', () => {
    it('accepts balanced two-sided journal lines', () => {
      const res = checkJournalBalance([
        { debit: '1250.5000', credit: '0' },
        { debit: '0', credit: '1000.0000' },
        { debit: '0', credit: '250.5000' },
      ]);
      expect(res.isBalanced).toBe(true);
      expect(res.allOneSided).toBe(true);
      expect(res.totalDebit.toFixed(4)).toBe('1250.5000');
      expect(res.totalCredit.toFixed(4)).toBe('1250.5000');
      expect(res.difference.toFixed(4)).toBe('0.0000');
    });

    it('rejects unbalanced journal lines', () => {
      const res = checkJournalBalance([
        { debit: '100.00', credit: '0' },
        { debit: '0', credit: '99.99' },
      ]);
      expect(res.isBalanced).toBe(false);
      expect(res.difference.toFixed(2)).toBe('0.01');
    });

    it('rejects two-sided, zero, negative, or single-line entries', () => {
      expect(checkJournalBalance([{ debit: '10', credit: '10' }, { debit: '10', credit: '10' }]).allOneSided).toBe(false);
      expect(checkJournalBalance([{ debit: '0', credit: '0' }, { debit: '0', credit: '0' }]).isBalanced).toBe(false);
      expect(checkJournalBalance([{ debit: '-10', credit: '0' }, { debit: '0', credit: '-10' }]).isBalanced).toBe(false);
      expect(checkJournalBalance([{ debit: '10', credit: '0' }]).isBalanced).toBe(false);
    });
  });

  describe('calculateTaxAmount', () => {
    it('calculates exclusive tax with high-precision DECIMAL(9,6) rates', () => {
      const res = calculateTaxAmount('1000.0000', '18.000000', false);
      expect(res.net.toFixed(4)).toBe('1000.0000');
      expect(res.tax.toFixed(4)).toBe('180.0000');
      expect(res.gross.toFixed(4)).toBe('1180.0000');
    });

    it('calculates fractional exclusive tax accurately without float drift', () => {
      const res = calculateTaxAmount('333.33', '7.525000', false, 4);
      // 333.33 * 0.07525 = 25.0830825 -> 25.0831
      expect(res.net.toFixed(4)).toBe('333.3300');
      expect(res.tax.toFixed(4)).toBe('25.0831');
      expect(res.gross.toFixed(4)).toBe('358.4131');
    });

    it('calculates inclusive tax and preserves net + tax === gross', () => {
      const res = calculateTaxAmount('1150.0000', '15.000000', true);
      expect(res.gross.toFixed(4)).toBe('1150.0000');
      expect(res.net.toFixed(4)).toBe('1000.0000');
      expect(res.tax.toFixed(4)).toBe('150.0000');
      expect(res.net.plus(res.tax).eq(res.gross)).toBe(true);
    });

    it('handles non-terminating inclusive division without rounding drift', () => {
      const res = calculateTaxAmount('100.00', '18.000000', true, 2);
      // 100 / 1.18 = 84.74576... -> 84.75, tax = 15.25
      expect(res.net.toFixed(2)).toBe('84.75');
      expect(res.tax.toFixed(2)).toBe('15.25');
      expect(res.gross.toFixed(2)).toBe('100.00');
      expect(res.net.plus(res.tax).eq(res.gross)).toBe(true);
    });

    it('handles zero tax rate', () => {
      const res = calculateTaxAmount('500', '0', false);
      expect(res.tax.toFixed(4)).toBe('0.0000');
      expect(res.gross.toFixed(4)).toBe('500.0000');
    });

    it('rejects out-of-range rates and negative amounts', () => {
      expect(() => calculateTaxAmount('-1', '10', false)).toThrow();
      expect(() => calculateTaxAmount('100', '-1', false)).toThrow();
      expect(() => calculateTaxAmount('100', '100.000001', false)).toThrow();
    });
  });

  describe('wouldCreateCycle & defaultNormalBalance', () => {
    it('detects direct and indirect cycles', () => {
      const parents = new Map<string, string | null>([
        ['A', null],
        ['B', 'A'],
        ['C', 'B'],
      ]);
      expect(wouldCreateCycle(parents, 'A', 'A')).toBe(true);
      expect(wouldCreateCycle(parents, 'A', 'C')).toBe(true);
      expect(wouldCreateCycle(parents, 'B', 'C')).toBe(true);
      expect(wouldCreateCycle(parents, 'C', 'A')).toBe(false);
      expect(wouldCreateCycle(parents, 'C', null)).toBe(false);
    });

    it('maps normal balance by account type', () => {
      expect(defaultNormalBalance('asset')).toBe('debit');
      expect(defaultNormalBalance('expense')).toBe('debit');
      expect(defaultNormalBalance('liability')).toBe('credit');
      expect(defaultNormalBalance('equity')).toBe('credit');
      expect(defaultNormalBalance('revenue')).toBe('credit');
    });
  });

  describe('generateMonthlyPeriods', () => {
    it('generates 12 contiguous periods for a calendar year', () => {
      const start = parseIsoDate('2026-01-01')!;
      const end = parseIsoDate('2026-12-31')!;
      const periods = generateMonthlyPeriods(start, end);
      expect(periods).toHaveLength(12);
      expect(periods[0]!.startDate.toISOString().slice(0, 10)).toBe('2026-01-01');
      expect(periods[0]!.endDate.toISOString().slice(0, 10)).toBe('2026-01-31');
      expect(periods[1]!.endDate.toISOString().slice(0, 10)).toBe('2026-02-28');
      expect(periods[11]!.startDate.toISOString().slice(0, 10)).toBe('2026-12-01');
      expect(periods[11]!.endDate.toISOString().slice(0, 10)).toBe('2026-12-31');
    });

    it('handles non-calendar fiscal years (Apr-Mar)', () => {
      const periods = generateMonthlyPeriods(parseIsoDate('2026-04-01')!, parseIsoDate('2027-03-31')!);
      expect(periods).toHaveLength(12);
      expect(periods[0]!.startDate.toISOString().slice(0, 10)).toBe('2026-04-01');
      expect(periods[11]!.endDate.toISOString().slice(0, 10)).toBe('2027-03-31');
    });
  });

  describe('financial statements (Trial Balance, P&L, Balance Sheet, Cash Flow)', () => {
    // Scenario:
    // 1. Owner invests 10,000 cash -> DR Cash 10,000, CR Equity 10,000
    // 2. Buy equipment 3,000 cash -> DR Equipment 3,000, CR Cash 3,000
    // 3. Sales on credit 5,000 -> DR AR 5,000, CR Revenue 5,000
    // 4. Collect 2,000 cash from customer -> DR Cash 2,000, CR AR 2,000
    // 5. Rent expense 1,200 payable -> DR Rent 1,200, CR AP 1,200
    const summaries: AccountSummaryInput[] = [
      { accountId: '1', code: '1000', name: 'Cash', type: 'asset', normalBalance: 'debit', isCash: true, cashFlowSection: null, debit: d(12000), credit: d(3000) },
      { accountId: '2', code: '1100', name: 'AR', type: 'asset', normalBalance: 'debit', isCash: false, cashFlowSection: 'operating', debit: d(5000), credit: d(2000) },
      { accountId: '3', code: '1500', name: 'Equipment', type: 'asset', normalBalance: 'debit', isCash: false, cashFlowSection: 'investing', debit: d(3000), credit: d(0) },
      { accountId: '4', code: '2000', name: 'AP', type: 'liability', normalBalance: 'credit', isCash: false, cashFlowSection: 'operating', debit: d(0), credit: d(1200) },
      { accountId: '5', code: '3000', name: 'Capital', type: 'equity', normalBalance: 'credit', isCash: false, cashFlowSection: 'financing', debit: d(0), credit: d(10000) },
      { accountId: '6', code: '4000', name: 'Sales', type: 'revenue', normalBalance: 'credit', isCash: false, cashFlowSection: 'operating', debit: d(0), credit: d(5000) },
      { accountId: '7', code: '5000', name: 'Rent', type: 'expense', normalBalance: 'debit', isCash: false, cashFlowSection: 'operating', debit: d(1200), credit: d(0) },
    ];

    it('builds a balanced Trial Balance', () => {
      const tb = buildTrialBalance(summaries);
      expect(tb.isBalanced).toBe(true);
      expect(tb.totalDebit).toBe('21200.0000');
      expect(tb.totalCredit).toBe('21200.0000');
      expect(tb.totalDebitBalance).toBe('16200.0000');
      expect(tb.totalCreditBalance).toBe('16200.0000');
    });

    it('builds Profit & Loss accurately', () => {
      const pnl = buildProfitAndLoss(summaries);
      expect(pnl.totalRevenue).toBe('5000.0000');
      expect(pnl.totalExpenses).toBe('1200.0000');
      expect(pnl.netIncome).toBe('3800.0000');
    });

    it('builds a balanced Balance Sheet satisfying A = L + E + NetIncome', () => {
      const bs = buildBalanceSheet(summaries);
      expect(bs.isBalanced).toBe(true);
      // Assets: Cash 9000 + AR 3000 + Equipment 3000 = 15000
      expect(bs.totalAssets).toBe('15000.0000');
      // Liabilities: AP 1200
      expect(bs.totalLiabilities).toBe('1200.0000');
      // Equity: Capital 10000 + Current Earnings 3800 = 13800
      expect(bs.totalEquity).toBe('10000.0000');
      expect(bs.currentEarnings).toBe('3800.0000');
      expect(bs.totalLiabilitiesAndEquity).toBe('15000.0000');
    });

    it('builds Cash Flow Statement reconciling opening + O/I/F = closing', () => {
      const cf = buildCashFlow(d(0), [
        {
          entryId: 'e1',
          lines: [
            { accountId: '1', code: '1000', name: 'Cash', type: 'asset', isCash: true, cashFlowSection: null, debit: d(10000), credit: d(0) },
            { accountId: '5', code: '3000', name: 'Capital', type: 'equity', isCash: false, cashFlowSection: 'financing', debit: d(0), credit: d(10000) },
          ],
        },
        {
          entryId: 'e2',
          lines: [
            { accountId: '3', code: '1500', name: 'Equipment', type: 'asset', isCash: false, cashFlowSection: 'investing', debit: d(3000), credit: d(0) },
            { accountId: '1', code: '1000', name: 'Cash', type: 'asset', isCash: true, cashFlowSection: null, debit: d(0), credit: d(3000) },
          ],
        },
        {
          entryId: 'e4',
          lines: [
            { accountId: '1', code: '1000', name: 'Cash', type: 'asset', isCash: true, cashFlowSection: null, debit: d(2000), credit: d(0) },
            { accountId: '2', code: '1100', name: 'AR', type: 'asset', isCash: false, cashFlowSection: 'operating', debit: d(0), credit: d(2000) },
          ],
        },
      ]);
      expect(cf.isReconciled).toBe(true);
      expect(cf.operating).toBe('2000.0000');
      expect(cf.investing).toBe('-3000.0000');
      expect(cf.financing).toBe('10000.0000');
      expect(cf.netCashChange).toBe('9000.0000');
      expect(cf.closingCash).toBe('9000.0000');
    });
  });

  describe('AR/AP Ageing', () => {
    it('classifies boundary days accurately', () => {
      const asOf = parseIsoDate('2026-06-30')!;
      expect(classifyAgeingBucket(parseIsoDate('2026-07-05')!, asOf)).toBe('current');
      expect(classifyAgeingBucket(parseIsoDate('2026-06-30')!, asOf)).toBe('current');
      expect(classifyAgeingBucket(parseIsoDate('2026-06-29')!, asOf)).toBe('1-30');
      expect(classifyAgeingBucket(parseIsoDate('2026-05-31')!, asOf)).toBe('1-30');
      expect(classifyAgeingBucket(parseIsoDate('2026-05-30')!, asOf)).toBe('31-60');
      expect(classifyAgeingBucket(parseIsoDate('2026-05-01')!, asOf)).toBe('31-60');
      expect(classifyAgeingBucket(parseIsoDate('2026-04-30')!, asOf)).toBe('61-90');
      expect(classifyAgeingBucket(parseIsoDate('2026-04-01')!, asOf)).toBe('61-90');
      expect(classifyAgeingBucket(parseIsoDate('2026-03-31')!, asOf)).toBe('90+');
    });

    it('aggregates invoices and subtracts open credit notes per party', () => {
      const report = buildAgeingReport(
        [
          { partyId: 'p1', partyName: 'Acme Corp', kind: 'invoice', dueDate: parseIsoDate('2026-07-10')!, amount: d(1000), allocated: d(200) },
          { partyId: 'p1', partyName: 'Acme Corp', kind: 'invoice', dueDate: parseIsoDate('2026-06-10')!, amount: d(500), allocated: d(0) },
          { partyId: 'p1', partyName: 'Acme Corp', kind: 'credit_note', dueDate: parseIsoDate('2026-06-15')!, amount: d(100), allocated: d(0) },
          { partyId: 'p2', partyName: 'Beta Ltd', kind: 'invoice', dueDate: parseIsoDate('2026-02-01')!, amount: d(750), allocated: d(0) },
        ],
        '2026-06-30',
      );
      expect(report.parties).toHaveLength(2);
      const acme = report.parties[0]!;
      expect(acme.current).toBe('800.0000');
      expect(acme['1-30']).toBe('400.0000');
      expect(acme.total).toBe('1200.0000');
      expect(report.totals['90+']).toBe('750.0000');
      expect(report.totals.total).toBe('1950.0000');
    });
  });
});
