import { isInterBranchTransfer, priceTransferLine, splitTransferMargin } from './inventory.logic';

describe('inter-branch transfer pricing', () => {
  describe('priceTransferLine', () => {
    it('transfers at cost when no margin is included', () => {
      const p = priceTransferLine('10', '25.5', false, 'percent', '15');
      expect(p.unitMargin.toFixed(4)).toBe('0.0000');
      expect(p.unitTransferPrice.toFixed(4)).toBe('25.5000');
      expect(p.lineCost.toFixed(4)).toBe('255.0000');
      expect(p.lineTransferValue.toFixed(4)).toBe('255.0000');
      expect(p.lineMargin.toFixed(4)).toBe('0.0000');
    });

    it('adds a percent-of-cost margin per unit', () => {
      const p = priceTransferLine('4', '120', true, 'percent', '12.5');
      expect(p.unitMargin.toFixed(4)).toBe('15.0000');
      expect(p.unitTransferPrice.toFixed(4)).toBe('135.0000');
      expect(p.lineCost.toFixed(4)).toBe('480.0000');
      expect(p.lineTransferValue.toFixed(4)).toBe('540.0000');
      expect(p.lineMargin.toFixed(4)).toBe('60.0000');
    });

    it('adds a fixed margin per unit', () => {
      const p = priceTransferLine('2.5', '100', true, 'fixed', '7.25');
      expect(p.unitTransferPrice.toFixed(4)).toBe('107.2500');
      expect(p.lineMargin.toFixed(4)).toBe('18.1250');
    });

    it('rounds unit margin to 4 dp and keeps value = cost + margin', () => {
      const p = priceTransferLine('3', '33.3333', true, 'percent', '10');
      expect(p.unitMargin.toFixed(4)).toBe('3.3333');
      expect(p.lineCost.plus(p.lineMargin).eq(p.lineTransferValue)).toBe(true);
    });

    it('rejects invalid inputs', () => {
      expect(() => priceTransferLine('0', '10', false, 'percent', '0')).toThrow();
      expect(() => priceTransferLine('1', '-1', false, 'percent', '0')).toThrow();
      expect(() => priceTransferLine('1', '10', true, 'fixed', '-1')).toThrow();
    });
  });

  describe('splitTransferMargin', () => {
    it('reports a gain when value exceeds cost', () => {
      const s = splitTransferMargin('100', '110');
      expect(s.marginGain.toFixed(4)).toBe('10.0000');
      expect(s.marginLoss.toFixed(4)).toBe('0.0000');
    });

    it('reports a loss as a positive amount when cost exceeds value', () => {
      const s = splitTransferMargin('105.5', '100');
      expect(s.marginGain.toFixed(4)).toBe('0.0000');
      expect(s.marginLoss.toFixed(4)).toBe('5.5000');
    });

    it('reports neither at cost', () => {
      const s = splitTransferMargin('50', '50');
      expect(s.marginGain.isZero() && s.marginLoss.isZero()).toBe(true);
    });
  });

  describe('isInterBranchTransfer', () => {
    it('is false within one branch and between two company-wide warehouses', () => {
      expect(isInterBranchTransfer('b1', 'b1')).toBe(false);
      expect(isInterBranchTransfer(null, null)).toBe(false);
      expect(isInterBranchTransfer(undefined, null)).toBe(false);
    });

    it('is true across branches, including to or from a company-wide warehouse', () => {
      expect(isInterBranchTransfer('b1', 'b2')).toBe(true);
      expect(isInterBranchTransfer(null, 'b2')).toBe(true);
      expect(isInterBranchTransfer('b1', null)).toBe(true);
    });
  });
});
