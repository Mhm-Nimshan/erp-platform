import {
  calculateCommission,
  calculateDocumentTotals,
  calculateLine,
  calculateLoyaltyPoints,
  calculatePaymentSummary,
  calculateShiftCash,
  checkCashierDiscountCap,
  fmtMoney,
  fmtRate,
} from './sales-pos.logic';

describe('sales-pos.logic', () => {
  describe('calculateLine', () => {
    it('computes gross, discount, tax, and lineTotal with Decimal precision', () => {
      const res = calculateLine({ qty: '3', unitPrice: '19.99', discountPercent: '10', taxRate: '15' });
      expect(fmtMoney(res.gross)).toBe('59.9700');
      expect(fmtMoney(res.discountAmount)).toBe('5.9970');
      expect(fmtMoney(res.netBeforeTax)).toBe('53.9730');
      expect(fmtMoney(res.taxAmount)).toBe('8.0960');
      expect(fmtMoney(res.lineTotal)).toBe('62.0690');
    });

    it('rejects non-positive qty, negative price, and out-of-range percentages', () => {
      expect(() => calculateLine({ qty: '0', unitPrice: '10' })).toThrow('Quantity must be positive');
      expect(() => calculateLine({ qty: '1', unitPrice: '-5' })).toThrow('Unit price cannot be negative');
      expect(() => calculateLine({ qty: '1', unitPrice: '10', discountPercent: '101' })).toThrow('Discount percent');
      expect(() => calculateLine({ qty: '1', unitPrice: '10', taxRate: '-1' })).toThrow('Tax rate');
    });
  });

  describe('calculateDocumentTotals', () => {
    it('aggregates multiple lines and preserves subtotal - discount + tax = total', () => {
      const doc = calculateDocumentTotals([
        { qty: '2', unitPrice: '100.00', discountPercent: '10', taxRate: '15' },
        { qty: '1', unitPrice: '50.00', discountPercent: '0', taxRate: '0' },
      ]);
      expect(fmtMoney(doc.subtotal)).toBe('250.0000');
      expect(fmtMoney(doc.discountAmount)).toBe('20.0000');
      expect(fmtMoney(doc.taxAmount)).toBe('27.0000');
      expect(fmtMoney(doc.totalAmount)).toBe('257.0000');
      expect(fmtRate(doc.effectiveDiscountPercent)).toBe('8.000000');
    });

    it('allocates cart-level discount across lines before tax and preserves identity', () => {
      const doc = calculateDocumentTotals(
        [
          { qty: '1', unitPrice: '200.00', discountPercent: '0', taxRate: '10' },
          { qty: '1', unitPrice: '200.00', discountPercent: '0', taxRate: '20' },
        ],
        { amount: '40.00' },
      );
      expect(fmtMoney(doc.subtotal)).toBe('400.0000');
      expect(fmtMoney(doc.cartDiscountAmount)).toBe('40.0000');
      expect(fmtMoney(doc.discountAmount)).toBe('40.0000');
      // Each line gets 20.00 discount -> taxable 180.00 each -> tax 18.00 + 36.00 = 54.00
      expect(fmtMoney(doc.taxAmount)).toBe('54.0000');
      expect(fmtMoney(doc.totalAmount)).toBe('414.0000');
      expect(fmtRate(doc.effectiveDiscountPercent)).toBe('10.000000');
    });

    it('throws when cart discount exceeds net subtotal', () => {
      expect(() =>
        calculateDocumentTotals([{ qty: '1', unitPrice: '100', discountPercent: '50' }], { amount: '60' }),
      ).toThrow('Cart discount cannot exceed net subtotal');
    });
  });

  describe('checkCashierDiscountCap', () => {
    it('allows discounts at or below maxCashierDiscountPercent', () => {
      const r = checkCashierDiscountCap({
        maxCashierDiscountPercent: 10,
        lineDiscountPercents: ['5', '10'],
        effectiveDiscountPercent: '7.5',
        hasOverridePermission: false,
      });
      expect(r.allowed).toBe(true);
      expect(fmtRate(r.highestDiscountPercent)).toBe('10.000000');
    });

    it('blocks line or cart discounts exceeding cap when caller lacks override permission', () => {
      const r = checkCashierDiscountCap({
        maxCashierDiscountPercent: 10,
        lineDiscountPercents: ['15', '0'],
        effectiveDiscountPercent: '8',
        hasOverridePermission: false,
      });
      expect(r.allowed).toBe(false);
      expect(fmtRate(r.highestDiscountPercent)).toBe('15.000000');
    });

    it('permits discounts above cap when caller holds pos.discounts.override', () => {
      const r = checkCashierDiscountCap({
        maxCashierDiscountPercent: 10,
        lineDiscountPercents: ['25'],
        effectiveDiscountPercent: '25',
        hasOverridePermission: true,
      });
      expect(r.allowed).toBe(true);
    });
  });

  describe('calculatePaymentSummary', () => {
    it('supports split payments and computes change and net drawer cash', () => {
      const p = calculatePaymentSummary('750.00', [
        { method: 'card', amount: '500.00' },
        { method: 'cash', amount: '300.00' },
      ]);
      expect(p.sufficient).toBe(true);
      expect(fmtMoney(p.paidTotal)).toBe('800.0000');
      expect(fmtMoney(p.changeDue)).toBe('50.0000');
      expect(fmtMoney(p.netCashInDrawer)).toBe('250.0000');
    });

    it('detects underpayment', () => {
      const p = calculatePaymentSummary('100.00', [{ method: 'cash', amount: '99.99' }]);
      expect(p.sufficient).toBe(false);
    });
  });

  describe('calculateShiftCash', () => {
    it('computes expectedCash and shortage/overage variance accurately', () => {
      // 1000 float + 2500 cash sales + 200 cash in - 300 cash out - 150 cash refunds = 3250 expected
      const short = calculateShiftCash({
        openingFloat: '1000.00',
        cashSales: '2500.00',
        cashIn: '200.00',
        cashOut: '300.00',
        cashRefunds: '150.00',
        actualCash: '3225.50',
      });
      expect(fmtMoney(short.expectedCash)).toBe('3250.0000');
      expect(fmtMoney(short.variance!)).toBe('-24.5000');

      const over = calculateShiftCash({
        openingFloat: '500',
        cashSales: '100',
        cashIn: '0',
        cashOut: '0',
        cashRefunds: '0',
        actualCash: '610',
      });
      expect(fmtMoney(over.expectedCash)).toBe('600.0000');
      expect(fmtMoney(over.variance!)).toBe('10.0000');
    });
  });

  describe('calculateLoyaltyPoints', () => {
    it('computes points from totalAmount and loyaltyPointsPerUnit', () => {
      expect(fmtMoney(calculateLoyaltyPoints('1250.50', 0.01))).toBe('12.5050');
      expect(fmtMoney(calculateLoyaltyPoints('0', 0.01))).toBe('0.0000');
      expect(fmtMoney(calculateLoyaltyPoints('500', 0))).toBe('0.0000');
    });
  });

  describe('calculateCommission', () => {
    it('computes commission as subtotal * commissionRate / 100', () => {
      expect(fmtMoney(calculateCommission('10000.00', '2.5'))).toBe('250.0000');
      expect(fmtMoney(calculateCommission('1234.56', '7.5'))).toBe('92.5920');
      expect(fmtMoney(calculateCommission('1000.00', '0'))).toBe('0.0000');
    });
  });
});
