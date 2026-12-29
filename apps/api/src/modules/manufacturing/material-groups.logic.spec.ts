import { computeConsolidatedStock, computeConversionCosting, computeFifoConsumption } from './material-groups.logic';

describe('material-groups.logic', () => {
  describe('computeConsolidatedStock', () => {
    it('consolidates supplier-specific variants under a common group (Timber 2x2 example)', () => {
      const result = computeConsolidatedStock([
        { variantId: 'sup-a', conversionFactor: '1', qtyOnHand: '100', qtyReserved: '0', avgCost: '150' },
        { variantId: 'sup-b', conversionFactor: '1', qtyOnHand: '150', qtyReserved: '20', avgCost: '160' },
        { variantId: 'sup-c', conversionFactor: '1', qtyOnHand: '50', qtyReserved: '0', avgCost: '140' },
      ]);

      expect(result.consolidatedOnHand.toFixed(4)).toBe('300.0000');
      expect(result.consolidatedReserved.toFixed(4)).toBe('20.0000');
      expect(result.consolidatedAvailable.toFixed(4)).toBe('280.0000');
      // 100*150 + 150*160 + 50*140 = 15000 + 24000 + 7000 = 46000
      expect(result.totalValuation.toFixed(4)).toBe('46000.0000');
      expect(result.weightedUnitCost.toFixed(4)).toBe('153.3333');
    });

    it('applies member unit conversion factors accurately', () => {
      const result = computeConsolidatedStock([
        { variantId: 'bundle-12ft', conversionFactor: '12', qtyOnHand: '10', qtyReserved: '2', avgCost: '1800' },
        { variantId: 'single-ft', conversionFactor: '1', qtyOnHand: '30', qtyReserved: '0', avgCost: '150' },
      ]);

      expect(result.consolidatedOnHand.toFixed(4)).toBe('150.0000');
      expect(result.consolidatedReserved.toFixed(4)).toBe('24.0000');
      expect(result.consolidatedAvailable.toFixed(4)).toBe('126.0000');
      expect(result.totalValuation.toFixed(4)).toBe('22500.0000');
      expect(result.weightedUnitCost.toFixed(4)).toBe('150.0000');
    });
  });

  describe('computeFifoConsumption', () => {
    it('consumes oldest layers first and calculates exact weighted FIFO unit cost', () => {
      const res = computeFifoConsumption(
        [
          { id: 'l2', lotNo: 'LOT-002', unitCost: '160', qtyRemaining: '100', receivedAt: new Date('2026-02-01T00:00:00Z') },
          { id: 'l1', lotNo: 'LOT-001', unitCost: '140', qtyRemaining: '60', receivedAt: new Date('2026-01-01T00:00:00Z') },
        ],
        '100',
      );

      expect(res.totalConsumedQty.toFixed(4)).toBe('100.0000');
      expect(res.shortfallQty.toFixed(4)).toBe('0.0000');
      expect(res.allocations).toHaveLength(2);
      expect(res.allocations[0]!.lotNo).toBe('LOT-001');
      expect(res.allocations[0]!.qtyConsumed.toFixed(4)).toBe('60.0000');
      expect(res.allocations[0]!.depleted).toBe(true);
      expect(res.allocations[1]!.lotNo).toBe('LOT-002');
      expect(res.allocations[1]!.qtyConsumed.toFixed(4)).toBe('40.0000');
      expect(res.allocations[1]!.qtyRemainingAfter.toFixed(4)).toBe('60.0000');
      // 60*140 + 40*160 = 8400 + 6400 = 14800 -> unit cost 148.0000
      expect(res.totalCost.toFixed(4)).toBe('14800.0000');
      expect(res.weightedUnitCost.toFixed(4)).toBe('148.0000');
    });

    it('reports shortfall when open layers do not cover requested qty', () => {
      const res = computeFifoConsumption(
        [{ id: 'l1', lotNo: 'LOT-001', unitCost: '100', qtyRemaining: '25', receivedAt: new Date('2026-01-01T00:00:00Z') }],
        '40',
      );

      expect(res.totalConsumedQty.toFixed(4)).toBe('25.0000');
      expect(res.shortfallQty.toFixed(4)).toBe('15.0000');
    });
  });

  describe('computeConversionCosting', () => {
    it('allocates input cost proportionally between output and wastage', () => {
      const res = computeConversionCosting('10000', '90', '10');
      expect(res.actualWastagePct.toFixed(4)).toBe('10.0000');
      expect(res.totalWastageCost.toFixed(4)).toBe('1000.0000');
      expect(res.totalOutputCost.toFixed(4)).toBe('9000.0000');
      expect(res.outputUnitCost.toFixed(4)).toBe('100.0000');
    });
  });
});
