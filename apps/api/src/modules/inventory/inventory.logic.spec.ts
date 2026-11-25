import {
  composeConversionFactor,
  computeReconciliationDrifts,
  computeStockValue,
  convertUnitQty,
  convertUnitQtyInverse,
  hasCategoryCycle,
  isLowStock,
  roundToUnitDecimals,
  shouldTriggerLowStockAlert,
  sortBatchesFefo,
  validateBatchExpiry,
  validateUnitDecimals,
  weightedAverageCost,
} from './inventory.logic';

describe('inventory.logic', () => {
  describe('weightedAverageCost', () => {
    it('sets avgCost to incoming unitCost when previous quantity is zero', () => {
      expect(weightedAverageCost('0', '0', '10', '25.5000').toFixed(4)).toBe('25.5000');
    });

    it('computes exact weighted average cost across receipts', () => {
      // 10 @ 100 + 20 @ 130 = 3600 / 30 = 120
      expect(weightedAverageCost('10', '100', '20', '130').toFixed(4)).toBe('120.0000');
      // 3 @ 10.00 + 2 @ 12.50 = 55 / 5 = 11.00
      expect(weightedAverageCost('3', '10', '2', '12.5').toFixed(4)).toBe('11.0000');
      // Repeating decimal: 1 @ 10 + 2 @ 11 = 32 / 3 = 10.666666... -> 10.6667
      expect(weightedAverageCost('1', '10', '2', '11').toFixed(4)).toBe('10.6667');
    });

    it('resets avgCost to incoming unitCost when recovering from negative stock', () => {
      expect(weightedAverageCost('-5', '50', '10', '80').toFixed(4)).toBe('80.0000');
      expect(weightedAverageCost('-10', '50', '4', '75.25').toFixed(4)).toBe('75.2500');
    });

    it('rejects non-positive incoming qty or negative cost', () => {
      expect(() => weightedAverageCost('10', '10', '0', '10')).toThrow();
      expect(() => weightedAverageCost('10', '10', '-2', '10')).toThrow();
      expect(() => weightedAverageCost('10', '10', '5', '-1')).toThrow();
    });
  });

  describe('unit decimals validation & rounding', () => {
    it('accepts quantities within unit decimal precision and rejects excess precision', () => {
      expect(validateUnitDecimals('5', 0)).toBe(true);
      expect(validateUnitDecimals('5.0000', 0)).toBe(true);
      expect(validateUnitDecimals('5.5', 0)).toBe(false);
      expect(validateUnitDecimals('1.25', 2)).toBe(true);
      expect(validateUnitDecimals('1.255', 2)).toBe(false);
      expect(validateUnitDecimals('0.125', 3)).toBe(true);
      expect(validateUnitDecimals('-3.1234', 4)).toBe(true);
      expect(validateUnitDecimals('1', 5)).toBe(false);
    });

    it('rounds quantities half-up to unit decimals', () => {
      expect(roundToUnitDecimals('2.5', 0).toFixed(0)).toBe('3');
      expect(roundToUnitDecimals('1.235', 2).toFixed(2)).toBe('1.24');
      expect(roundToUnitDecimals('0.12345', 4).toFixed(4)).toBe('0.1235');
      expect(() => roundToUnitDecimals('1', -1)).toThrow();
    });
  });

  describe('unit conversions', () => {
    it('converts forward, inverse, and composed factors', () => {
      // 1 box = 12 each -> 3 boxes = 36 each
      expect(convertUnitQty('3', '12', 0).toFixed(0)).toBe('36');
      // 36 each -> 3 boxes
      expect(convertUnitQtyInverse('36', '12', 2).toFixed(2)).toBe('3.00');
      // 1 pallet = 20 boxes, 1 box = 12 each -> 1 pallet = 240 each
      expect(composeConversionFactor('20', '12').toFixed(6)).toBe('240.000000');
      expect(() => convertUnitQty('1', '0')).toThrow();
      expect(() => convertUnitQtyInverse('1', '-2')).toThrow();
      expect(() => composeConversionFactor('2', '0')).toThrow();
    });
  });

  describe('FEFO & batch expiry', () => {
    it('classifies expiry dates relative to asOf date', () => {
      expect(validateBatchExpiry(null, '2026-06-01')).toBe('no_expiry');
      expect(validateBatchExpiry('2026-05-31', '2026-06-01')).toBe('expired');
      expect(validateBatchExpiry('2026-06-01', '2026-06-01')).toBe('valid');
      expect(validateBatchExpiry('2026-12-31', '2026-06-01')).toBe('valid');
    });

    it('filters expired/empty lots and sorts earliest expiry first, non-expiring last', () => {
      const sorted = sortBatchesFefo(
        [
          { batchCode: 'B-NONE', qtyAvailable: '10', expiryDate: null },
          { batchCode: 'B-LATE', qtyAvailable: '5', expiryDate: '2026-10-01' },
          { batchCode: 'B-EXP', qtyAvailable: '20', expiryDate: '2026-05-01' },
          { batchCode: 'B-EMPTY', qtyAvailable: '0', expiryDate: '2026-06-05' },
          { batchCode: 'B-SOON-2', qtyAvailable: '8', expiryDate: '2026-07-01' },
          { batchCode: 'B-SOON-1', qtyAvailable: '3', expiryDate: '2026-07-01' },
        ],
        '2026-06-01',
      );
      expect(sorted.map((b) => b.batchCode)).toEqual(['B-SOON-1', 'B-SOON-2', 'B-LATE', 'B-NONE']);
    });
  });

  describe('reorder threshold checks', () => {
    it('detects low stock at or below threshold', () => {
      expect(isLowStock('5', '5')).toBe(true);
      expect(isLowStock('4.9999', '5')).toBe(true);
      expect(isLowStock('5.0001', '5')).toBe(false);
    });

    it('triggers low-stock alert only on downward movements reaching or staying at/below threshold', () => {
      expect(shouldTriggerLowStockAlert('10', '5', '5')).toBe(true);
      expect(shouldTriggerLowStockAlert('5', '3', '5')).toBe(true);
      expect(shouldTriggerLowStockAlert('10', '6', '5')).toBe(false);
      // Receipt increasing from 2 to 4 does not trigger alert
      expect(shouldTriggerLowStockAlert('2', '4', '5')).toBe(false);
    });
  });

  describe('category cycle detection', () => {
    it('detects self-parenting and deep ancestor cycles while allowing valid reparenting', () => {
      const map = new Map<string, string | null>([
        ['root', null],
        ['child', 'root'],
        ['grandchild', 'child'],
        ['other', null],
      ]);
      expect(hasCategoryCycle('root', 'root', map)).toBe(true);
      expect(hasCategoryCycle('root', 'child', map)).toBe(true);
      expect(hasCategoryCycle('root', 'grandchild', map)).toBe(true);
      expect(hasCategoryCycle('child', 'other', map)).toBe(false);
      expect(hasCategoryCycle('grandchild', null, map)).toBe(false);
    });
  });

  describe('valuation and reconciliation drift', () => {
    it('computes exact line valuation', () => {
      expect(computeStockValue('15.5000', '12.3456').toFixed(4)).toBe('191.3568');
    });

    it('reports zero drift when balances match ledger and active reservations', () => {
      const res = computeReconciliationDrifts(
        [{ variantId: 'v1', warehouseId: 'w1', sumQtyChange: '12.5000' }],
        [{ variantId: 'v1', warehouseId: 'w1', sumQtyOpen: '3.0000' }],
        [{ variantId: 'v1', warehouseId: 'w1', qtyOnHand: '12.5000', qtyReserved: '3.0000' }],
      );
      expect(res).toEqual({ ok: true, checked: 1, drifts: [] });
    });

    it('detects on-hand and reserved drifts including missing balance rows', () => {
      const res = computeReconciliationDrifts(
        [
          { variantId: 'v1', warehouseId: 'w1', sumQtyChange: '10.0000' },
          { variantId: 'v2', warehouseId: 'w1', sumQtyChange: '4.0000' },
        ],
        [{ variantId: 'v1', warehouseId: 'w1', sumQtyOpen: '2.0000' }],
        [{ variantId: 'v1', warehouseId: 'w1', qtyOnHand: '9.0000', qtyReserved: '3.0000' }],
      );
      expect(res.ok).toBe(false);
      expect(res.checked).toBe(2);
      expect(res.drifts).toEqual([
        {
          variantId: 'v1',
          warehouseId: 'w1',
          expectedQtyOnHand: '10.0000',
          actualQtyOnHand: '9.0000',
          qtyDrift: '-1.0000',
          expectedQtyReserved: '2.0000',
          actualQtyReserved: '3.0000',
          reservedDrift: '1.0000',
        },
        {
          variantId: 'v2',
          warehouseId: 'w1',
          expectedQtyOnHand: '4.0000',
          actualQtyOnHand: '0.0000',
          qtyDrift: '-4.0000',
          expectedQtyReserved: '0.0000',
          actualQtyReserved: '0.0000',
          reservedDrift: '0.0000',
        },
      ]);
    });
  });
});
