import {
  computeDocumentTotals,
  computeLineAmounts,
  computeRemainingReceivable,
  computeRequisitionTotal,
  computeSupplierBalances,
  derivePoReceiveStatus,
  evaluateThreeWayMatch,
  fmtMoney,
  fmtQty,
  rankQuotations,
} from './procurement.logic';

describe('procurement.logic', () => {
  describe('computeLineAmounts & computeDocumentTotals', () => {
    it('computes exact decimal line subtotal, tax, and line total with half-up rounding', () => {
      const line = computeLineAmounts({ qty: '3.5', unitCost: '100.1250', taxRate: '18' });
      expect(fmtMoney(line.subtotal)).toBe('350.4375');
      // 350.4375 * 18 / 100 = 63.07875 -> half-up 63.0788
      expect(fmtMoney(line.taxAmount)).toBe('63.0788');
      expect(fmtMoney(line.lineTotal)).toBe('413.5163');
    });

    it('handles zero tax and zero unit cost', () => {
      const line = computeLineAmounts({ qty: '10', unitCost: '0' });
      expect(fmtMoney(line.subtotal)).toBe('0.0000');
      expect(fmtMoney(line.taxAmount)).toBe('0.0000');
      expect(fmtMoney(line.lineTotal)).toBe('0.0000');
    });

    it('rejects non-positive qty, negative cost, or out-of-range tax rate', () => {
      expect(() => computeLineAmounts({ qty: '0', unitCost: '10' })).toThrow();
      expect(() => computeLineAmounts({ qty: '-1', unitCost: '10' })).toThrow();
      expect(() => computeLineAmounts({ qty: '1', unitCost: '-5' })).toThrow();
      expect(() => computeLineAmounts({ qty: '1', unitCost: '10', taxRate: '101' })).toThrow();
    });

    it('aggregates multiple lines into document totals', () => {
      const totals = computeDocumentTotals([
        { qty: '10', unitCost: '50.00', taxRate: '10' },
        { qty: '4', unitCost: '25.50', taxRate: '15' },
      ]);
      // Line 1: sub 500, tax 50, total 550
      // Line 2: sub 102, tax 15.30, total 117.30
      expect(fmtMoney(totals.subtotal)).toBe('602.0000');
      expect(fmtMoney(totals.taxAmount)).toBe('65.3000');
      expect(fmtMoney(totals.totalAmount)).toBe('667.3000');
      expect(totals.lines).toHaveLength(2);
    });

    it('computes requisition estimated total', () => {
      const total = computeRequisitionTotal([
        { qty: '5', estimatedUnitCost: '120.25' },
        { qty: '2', estimatedUnitCost: '49.50' },
      ]);
      expect(fmtMoney(total)).toBe('700.2500');
    });
  });

  describe('rankQuotations', () => {
    it('handles empty list', () => {
      const res = rankQuotations([]);
      expect(res).toEqual({
        count: 0,
        lowestTotalQuotationId: null,
        fastestDeliveryQuotationId: null,
        ranked: [],
      });
    });

    it('ranks by lowest total amount first, breaking ties by shortest lead time', () => {
      const res = rankQuotations([
        { id: 'q3', supplierId: 's3', currency: 'USD', totalAmount: '1200.00', leadTimeDays: 3 },
        { id: 'q1', supplierId: 's1', currency: 'USD', totalAmount: '1000.00', leadTimeDays: 10 },
        { id: 'q2', supplierId: 's2', currency: 'USD', totalAmount: '1000.00', leadTimeDays: 5 },
        { id: 'q4', supplierId: 's4', currency: 'USD', totalAmount: '1000.00', leadTimeDays: null },
      ]);

      expect(res.count).toBe(4);
      expect(res.lowestTotalQuotationId).toBe('q2');
      expect(res.fastestDeliveryQuotationId).toBe('q3');
      expect(res.ranked.map((r) => r.id)).toEqual(['q2', 'q1', 'q4', 'q3']);
      expect(res.ranked[0]!.rank).toBe(1);
      expect(res.ranked[0]!.isLowestTotal).toBe(true);
      expect(res.ranked[0]!.varianceFromLowestAmount).toBe('0.0000');
      expect(res.ranked[3]!.varianceFromLowestAmount).toBe('200.0000');
      expect(res.ranked[3]!.varianceFromLowestPercent).toBe('20.00');
      expect(res.ranked[3]!.isFastestDelivery).toBe(true);
    });
  });

  describe('evaluateThreeWayMatch', () => {
    it('returns matched when invoice qty and unit cost exactly match PO and GRN', () => {
      const res = evaluateThreeWayMatch({
        tolerancePercent: 2,
        lines: [
          {
            purchaseOrderLineId: 'pol-1',
            variantId: 'var-1',
            description: 'Widget A',
            invoicedQty: '10',
            invoicedUnitCost: '100.0000',
            poOrderedQty: '10',
            poUnitCost: '100.0000',
            grnReceivedQty: '10',
          },
        ],
      });
      expect(res.status).toBe('matched');
      expect(res.details.summary).toEqual({ totalLines: 1, matchedLines: 1, warningLines: 0, mismatchLines: 0 });
      expect(res.details.lines[0]!.reasons).toEqual([]);
    });

    it('returns variance_warning when price or qty variance is within tolerance', () => {
      const res = evaluateThreeWayMatch({
        tolerancePercent: 2,
        lines: [
          {
            purchaseOrderLineId: 'pol-1',
            description: 'Widget A',
            invoicedQty: '100',
            invoicedUnitCost: '101.5000', // 1.5% above PO 100
            poOrderedQty: '100',
            poUnitCost: '100.0000',
            grnReceivedQty: '100',
          },
        ],
      });
      expect(res.status).toBe('variance_warning');
      expect(res.details.lines[0]!.priceVariancePercent).toBe('1.50');
      expect(res.details.lines[0]!.reasons).toEqual(['PRICE_VARIANCE_WARNING']);
    });

    it('returns mismatch when price variance exceeds tolerance', () => {
      const res = evaluateThreeWayMatch({
        tolerancePercent: 2,
        lines: [
          {
            purchaseOrderLineId: 'pol-1',
            description: 'Widget A',
            invoicedQty: '10',
            invoicedUnitCost: '110.0000', // 10% above PO 100
            poOrderedQty: '10',
            poUnitCost: '100.0000',
            grnReceivedQty: '10',
          },
        ],
      });
      expect(res.status).toBe('mismatch');
      expect(res.details.lines[0]!.reasons).toContain('PRICE_MISMATCH');
      expect(res.details.summary.mismatchLines).toBe(1);
    });

    it('returns mismatch when invoiced qty exceeds GRN received qty beyond tolerance or nothing was received', () => {
      const notRec = evaluateThreeWayMatch({
        tolerancePercent: 2,
        lines: [
          {
            purchaseOrderLineId: 'pol-1',
            description: 'Widget A',
            invoicedQty: '5',
            invoicedUnitCost: '100',
            poOrderedQty: '10',
            poUnitCost: '100',
            grnReceivedQty: '0',
          },
        ],
      });
      expect(notRec.status).toBe('mismatch');
      expect(notRec.details.lines[0]!.reasons).toContain('NOT_RECEIVED');

      const overQty = evaluateThreeWayMatch({
        tolerancePercent: 2,
        lines: [
          {
            purchaseOrderLineId: 'pol-1',
            description: 'Widget A',
            invoicedQty: '12',
            invoicedUnitCost: '100',
            poOrderedQty: '12',
            poUnitCost: '100',
            grnReceivedQty: '10',
          },
        ],
      });
      expect(overQty.status).toBe('mismatch');
      expect(overQty.details.lines[0]!.qtyVariancePercent).toBe('20.00');
      expect(overQty.details.lines[0]!.reasons).toContain('QTY_MISMATCH');
    });

    it('flags unmatched PO line as mismatch', () => {
      const res = evaluateThreeWayMatch({
        tolerancePercent: 2,
        lines: [
          {
            purchaseOrderLineId: null,
            description: 'Unplanned freight',
            invoicedQty: '1',
            invoicedUnitCost: '50',
            poOrderedQty: null,
            poUnitCost: null,
            grnReceivedQty: null,
          },
        ],
      });
      expect(res.status).toBe('mismatch');
      expect(res.details.lines[0]!.reasons).toEqual(['UNMATCHED_PO_LINE']);
    });

    it('flags cumulative over-invoicing against PO ordered quantity', () => {
      const res = evaluateThreeWayMatch({
        tolerancePercent: 2,
        lines: [
          {
            purchaseOrderLineId: 'pol-1',
            description: 'Widget A',
            invoicedQty: '6',
            invoicedUnitCost: '100',
            poOrderedQty: '10',
            poUnitCost: '100',
            grnReceivedQty: '6',
            previouslyInvoicedQty: '6', // 6 + 6 = 12 > 10 (20% over PO)
          },
        ],
      });
      expect(res.status).toBe('mismatch');
      expect(res.details.lines[0]!.reasons).toContain('OVER_PO_QTY_MISMATCH');
    });

    it('respects 0% tolerance (any non-zero variance is mismatch)', () => {
      const res = evaluateThreeWayMatch({
        tolerancePercent: 0,
        lines: [
          {
            purchaseOrderLineId: 'pol-1',
            description: 'Widget A',
            invoicedQty: '10',
            invoicedUnitCost: '100.01',
            poOrderedQty: '10',
            poUnitCost: '100.00',
            grnReceivedQty: '10',
          },
        ],
      });
      expect(res.status).toBe('mismatch');
    });
  });

  describe('derivePoReceiveStatus & computeRemainingReceivable', () => {
    it('derives approved when nothing is received', () => {
      expect(
        derivePoReceiveStatus([
          { qtyOrdered: '10', qtyReceived: '0' },
          { qtyOrdered: '5', qtyReceived: '0' },
        ]),
      ).toBe('approved');
    });

    it('derives partially_received when at least one line is partial or incomplete', () => {
      expect(
        derivePoReceiveStatus([
          { qtyOrdered: '10', qtyReceived: '4' },
          { qtyOrdered: '5', qtyReceived: '0' },
        ]),
      ).toBe('partially_received');

      expect(
        derivePoReceiveStatus([
          { qtyOrdered: '10', qtyReceived: '10' },
          { qtyOrdered: '5', qtyReceived: '0' },
        ]),
      ).toBe('partially_received');
    });

    it('derives received when every line is fully received', () => {
      expect(
        derivePoReceiveStatus([
          { qtyOrdered: '10', qtyReceived: '10' },
          { qtyOrdered: '5', qtyReceived: '5' },
        ]),
      ).toBe('received');
    });

    it('computes remaining receivable clamped at 0', () => {
      expect(fmtQty(computeRemainingReceivable('10', '3.25'))).toBe('6.7500');
      expect(fmtQty(computeRemainingReceivable('10', '10'))).toBe('0.0000');
      expect(fmtQty(computeRemainingReceivable('10', '12'))).toBe('0.0000');
    });
  });

  describe('computeSupplierBalances', () => {
    it('adds each vendor opening balance and open invoice balances and computes totals by currency', () => {
      const result = computeSupplierBalances(
        [
          {
            id: 'sup-1',
            supplierNo: 'SUP-001',
            name: 'Acme Supplies',
            currency: 'USD',
            status: 'active',
            openingBalance: '500.0000',
            openingBalanceDate: '2026-01-01',
          },
          {
            id: 'sup-2',
            supplierNo: 'SUP-002',
            name: 'Beta Logistics',
            currency: 'USD',
            status: 'active',
            openingBalance: '-150.2500',
            openingBalanceDate: '2026-01-01',
          },
          {
            id: 'sup-3',
            supplierNo: 'SUP-003',
            name: 'Ceylon Exports',
            currency: 'LKR',
            status: 'active',
            openingBalance: '10000.0000',
            openingBalanceDate: null,
          },
        ],
        [
          { supplierId: 'sup-1', currency: 'USD', totalAmount: '1200.0000', paidAmount: '200.0000' },
          { supplierId: 'sup-1', currency: 'USD', totalAmount: '300.5000', paidAmount: '0.0000' },
          { supplierId: 'sup-2', currency: 'USD', totalAmount: '400.0000', paidAmount: '100.0000' },
        ],
      );

      expect(result.suppliers).toEqual([
        {
          supplierId: 'sup-1',
          supplierNo: 'SUP-001',
          name: 'Acme Supplies',
          currency: 'USD',
          status: 'active',
          openingBalance: '500.0000',
          openingBalanceDate: '2026-01-01',
          openInvoiceCount: 2,
          openInvoicesBalance: '1300.5000',
          totalBalance: '1800.5000',
        },
        {
          supplierId: 'sup-2',
          supplierNo: 'SUP-002',
          name: 'Beta Logistics',
          currency: 'USD',
          status: 'active',
          openingBalance: '-150.2500',
          openingBalanceDate: '2026-01-01',
          openInvoiceCount: 1,
          openInvoicesBalance: '300.0000',
          totalBalance: '149.7500',
        },
        {
          supplierId: 'sup-3',
          supplierNo: 'SUP-003',
          name: 'Ceylon Exports',
          currency: 'LKR',
          status: 'active',
          openingBalance: '10000.0000',
          openingBalanceDate: null,
          openInvoiceCount: 0,
          openInvoicesBalance: '0.0000',
          totalBalance: '10000.0000',
        },
      ]);

      expect(result.totalsByCurrency).toEqual([
        {
          currency: 'LKR',
          supplierCount: 1,
          openInvoiceCount: 0,
          openingBalance: '10000.0000',
          openInvoicesBalance: '0.0000',
          totalBalance: '10000.0000',
        },
        {
          currency: 'USD',
          supplierCount: 2,
          openInvoiceCount: 3,
          openingBalance: '349.7500',
          openInvoicesBalance: '1600.5000',
          totalBalance: '1950.2500',
        },
      ]);
    });
  });
});
