import {
  computeAdditionalCostTotal,
  computeCostItemTotal,
  computeMargin,
  computeTransferValuation,
  scaleComponentQty,
  explodeBom,
  findComponentCycle,
  rollUpUnitCost,
  BomRecipe,
  D,
} from './manufacturing.logic';

describe('manufacturing.logic', () => {
  describe('scaleComponentQty', () => {
    it('scales component quantity proportionally with zero scrap', () => {
      // BOM produces 10 units using 2.5 kg flour; planned = 25 units => 6.25 kg
      expect(scaleComponentQty('2.5', '10', '25', '0').toFixed(4)).toBe('6.2500');
      // 1-to-1 batch
      expect(scaleComponentQty('4', '1', '15', '0').toFixed(4)).toBe('60.0000');
    });

    it('applies scrap percentage and rounds half-up to 4 decimal places', () => {
      // 2 units per output of 1, planned 10, 5% scrap => 20 * 1.05 = 21
      expect(scaleComponentQty('2', '1', '10', '5').toFixed(4)).toBe('21.0000');
      // Non-terminating division: 1 / 3 * 1 * 1.10 = 0.366666... => 0.3667
      expect(scaleComponentQty('1', '3', '1', '10').toFixed(4)).toBe('0.3667');
      // Fractional scrap percent: 100 * 1.025 = 102.5000
      expect(scaleComponentQty('10', '1', '10', '2.5').toFixed(4)).toBe('102.5000');
    });

    it('rejects non-positive quantities or out-of-range scrap percent', () => {
      expect(() => scaleComponentQty('0', '1', '10', '0')).toThrow();
      expect(() => scaleComponentQty('1', '0', '10', '0')).toThrow();
      expect(() => scaleComponentQty('1', '1', '-5', '0')).toThrow();
      expect(() => scaleComponentQty('1', '1', '10', '-1')).toThrow();
      expect(() => scaleComponentQty('1', '1', '10', '100')).toThrow();
    });
  });

  describe('computeAdditionalCostTotal & computeCostItemTotal', () => {
    it('computes BOM additional costs scaling per_batch by qty / outputQty', () => {
      // BOM outputQty = 10; plannedQty = 25 (2.5 batches)
      // per_unit: 3.50 * 25 = 87.50
      // per_batch: 40.00 * (25 / 10) = 100.00
      // total = 187.5000
      const total = computeAdditionalCostTotal(
        [
          { amount: '3.50', basis: 'per_unit' },
          { amount: '40.00', basis: 'per_batch' },
        ],
        '25',
        '10',
      );
      expect(total.toFixed(4)).toBe('187.5000');
    });

    it('computes WorkOrderCost totals treating per_batch as flat batch cost when outputQty omitted', () => {
      // producedQty = 20
      // labour per_unit: 5 * 20 = 100
      // machine setup per_batch: flat 150
      // packaging per_unit: 1.25 * 20 = 25
      // total = 275.0000
      const total = computeAdditionalCostTotal(
        [
          { amount: '5', basis: 'per_unit' },
          { amount: '150', basis: 'per_batch' },
          { amount: '1.25', basis: 'per_unit' },
        ],
        '20',
      );
      expect(total.toFixed(4)).toBe('275.0000');
      expect(computeCostItemTotal('150', 'per_batch', '20').toFixed(4)).toBe('150.0000');
    });

    it('handles empty list and zero amounts cleanly', () => {
      expect(computeAdditionalCostTotal([], '10').toFixed(4)).toBe('0.0000');
      expect(computeAdditionalCostTotal([{ amount: '0', basis: 'per_unit' }], '10').toFixed(4)).toBe('0.0000');
    });

    it('rejects negative amounts or invalid outputQty', () => {
      expect(() => computeCostItemTotal('-1', 'per_unit', '10')).toThrow();
      expect(() => computeCostItemTotal('10', 'per_unit', '-2')).toThrow();
      expect(() => computeCostItemTotal('10', 'per_batch', '10', '0')).toThrow();
    });
  });

  describe('computeMargin', () => {
    it('computes percentage markup margin, selling price, effective margin %, and markup %', () => {
      // unitCost = 100, percent = 25% -> margin = 25, selling = 125
      // effectiveMarginPercent = 25 / 125 * 100 = 20.0000%
      // markupPercent = 25 / 100 * 100 = 25.0000%
      const m = computeMargin('100', 'percent', '25');
      expect(m.unitMargin.toFixed(4)).toBe('25.0000');
      expect(m.unitSellingPrice.toFixed(4)).toBe('125.0000');
      expect(m.effectiveMarginPercent.toFixed(4)).toBe('20.0000');
      expect(m.markupPercent.toFixed(4)).toBe('25.0000');
    });

    it('computes fixed unit margin accurately', () => {
      // unitCost = 80, fixed = 20 -> selling = 100, effectiveMargin = 20%, markup = 25%
      const m = computeMargin('80', 'fixed', '20');
      expect(m.unitMargin.toFixed(4)).toBe('20.0000');
      expect(m.unitSellingPrice.toFixed(4)).toBe('100.0000');
      expect(m.effectiveMarginPercent.toFixed(4)).toBe('20.0000');
      expect(m.markupPercent.toFixed(4)).toBe('25.0000');
    });

    it('handles zero unit cost safely without division by zero', () => {
      const mPercent = computeMargin('0', 'percent', '20');
      expect(mPercent.unitMargin.toFixed(4)).toBe('0.0000');
      expect(mPercent.unitSellingPrice.toFixed(4)).toBe('0.0000');
      expect(mPercent.effectiveMarginPercent.toFixed(4)).toBe('0.0000');
      expect(mPercent.markupPercent.toFixed(4)).toBe('0.0000');

      const mFixed = computeMargin('0', 'fixed', '15');
      expect(mFixed.unitMargin.toFixed(4)).toBe('15.0000');
      expect(mFixed.unitSellingPrice.toFixed(4)).toBe('15.0000');
      expect(mFixed.effectiveMarginPercent.toFixed(4)).toBe('100.0000');
      expect(mFixed.markupPercent.toFixed(4)).toBe('0.0000');
    });

    it('rejects negative cost or margin value', () => {
      expect(() => computeMargin('-1', 'percent', '10')).toThrow();
      expect(() => computeMargin('10', 'fixed', '-5')).toThrow();
    });
  });

  describe('computeTransferValuation', () => {
    it('values transfer at manufacturing cost when includeMargin is false', () => {
      const v = computeTransferValuation('15', '42.5000', false, 'percent', '20');
      expect(v.unitMargin.toFixed(4)).toBe('0.0000');
      expect(v.unitTransferPrice.toFixed(4)).toBe('42.5000');
      expect(v.totalCost.toFixed(4)).toBe('637.5000');
      expect(v.totalMargin.toFixed(4)).toBe('0.0000');
      expect(v.totalTransferValue.toFixed(4)).toBe('637.5000');
    });

    it('applies percent margin on transfer when includeMargin is true', () => {
      // qty=10, unitCost=50, 20% margin -> unitMargin=10, transferPrice=60, totalCost=500, totalMargin=100, totalVal=600
      const v = computeTransferValuation('10', '50', true, 'percent', '20');
      expect(v.unitMargin.toFixed(4)).toBe('10.0000');
      expect(v.unitTransferPrice.toFixed(4)).toBe('60.0000');
      expect(v.totalCost.toFixed(4)).toBe('500.0000');
      expect(v.totalMargin.toFixed(4)).toBe('100.0000');
      expect(v.totalTransferValue.toFixed(4)).toBe('600.0000');
    });

    it('applies fixed margin on transfer when includeMargin is true', () => {
      // qty=8, unitCost=33.3333, fixed=6.6667 -> unitTransferPrice=40.0000
      const v = computeTransferValuation('8', '33.3333', true, 'fixed', '6.6667');
      expect(v.unitMargin.toFixed(4)).toBe('6.6667');
      expect(v.unitTransferPrice.toFixed(4)).toBe('40.0000');
      expect(v.totalCost.toFixed(4)).toBe('266.6664');
      expect(v.totalTransferValue.toFixed(4)).toBe('320.0000');
      expect(v.totalMargin.toFixed(4)).toBe('53.3336');
      expect(v.totalCost.plus(v.totalMargin).eq(v.totalTransferValue)).toBe(true);
    });

    it('rejects non-positive qty or negative cost', () => {
      expect(() => computeTransferValuation('0', '50', false)).toThrow();
      expect(() => computeTransferValuation('-1', '50', false)).toThrow();
      expect(() => computeTransferValuation('5', '-10', false)).toThrow();
    });
  });
});

describe('Multi-level BOMs', () => {
  const recipe = (
    outputVariantId: string,
    outputQty: string,
    lines: [string, string, string?][],
    labour = '0',
  ): [string, BomRecipe] => [
    outputVariantId,
    {
      outputVariantId,
      outputQty,
      lines: lines.map(([componentVariantId, qtyRequired, scrapPercent = '0']) => ({ componentVariantId, qtyRequired, scrapPercent })),
      costItems: [{ amount: labour, basis: 'per_unit' }],
    },
  ];
  // sofa = 1 frame + 2 cushions + 4 screws; frame = 10 timber (+10% scrap) + 20 screws; cushions come in batches of 4
  const recipes = new Map([
    recipe('frame', '1', [['timber', '10', '10'], ['screw', '20']], '5'),
    recipe('cushion', '4', [['foam', '8']], '1'),
    recipe('sofa', '1', [['frame', '1'], ['cushion', '2'], ['screw', '4']], '20'),
  ]);
  const base = new Map([['timber', D(2)], ['screw', D('0.5')], ['foam', D(3)]]);

  it('rolls unit items up into the final product cost', () => {
    expect(rollUpUnitCost('frame', recipes, base).toFixed(4)).toBe('37.0000'); // 11*2 + 20*0.5 + 5
    expect(rollUpUnitCost('cushion', recipes, base).toFixed(4)).toBe('7.0000'); // 8/4*3 + 1
    expect(rollUpUnitCost('sofa', recipes, base).toFixed(4)).toBe('73.0000'); // 37 + 14 + 2 + 20
  });

  it('explodes a quantity into items per unit and merged raw materials, in production order', () => {
    const r = explodeBom('sofa', '3', recipes, base);
    expect(r.items.map((i) => [i.variantId, i.qty.toString()])).toEqual([['frame', '3'], ['cushion', '6'], ['sofa', '3']]);
    expect(Object.fromEntries([...r.leaves].map(([k, v]) => [k, v.toString()]))).toEqual({ timber: '33', screw: '72', foam: '12' });
    expect(r.totalCost.toFixed(4)).toBe('219.0000'); // 3 * 73
  });

  it('merges an item used at several levels', () => {
    const nested = new Map([...recipes, recipe('set', '1', [['sofa', '1'], ['cushion', '3']])]);
    const r = explodeBom('set', '1', nested, base);
    expect(r.items.find((i) => i.variantId === 'cushion')!.qty.toString()).toBe('5');
    expect(r.items.at(-1)!.variantId).toBe('set');
  });

  it('finds circular recipes and does not loop on circular data', () => {
    expect(findComponentCycle('chair', ['frame', 'cushion'], recipes)).toBeNull();
    expect(findComponentCycle('frame', ['screw', 'sofa'], recipes)).toBe('sofa');
    const loop = new Map([recipe('a', '1', [['b', '1']]), recipe('b', '1', [['a', '1']])]);
    expect(rollUpUnitCost('a', loop, base).toFixed(4)).toBe('0.0000');
    expect(explodeBom('a', '1', loop, base).items).toHaveLength(2);
  });
});
