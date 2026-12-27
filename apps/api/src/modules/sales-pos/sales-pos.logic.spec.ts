import {
  buildCustomerStatement,
  calculateCommission,
  calculateDocumentTotals,
  calculateLine,
  calculateLoyaltyPoints,
  calculatePaymentSummary,
  calculateShiftCash,
  checkCashierDiscountCap,
  computeCustomerBalances,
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

  describe('computeCustomerBalances', () => {
    it('deducts total paid from total invoiced including cross-invoice overpayments', () => {
      const res = computeCustomerBalances(
        [
          { id: 'c1', customerCode: 'CUST-001', name: 'Alpha', phone: null, status: 'active', currency: 'LKR', creditLimit: '50000' },
          { id: 'c2', customerCode: 'CUST-002', name: 'Beta', phone: null, status: 'active', currency: 'LKR', creditLimit: '0' },
        ],
        [
          // Alpha: overpaid inv-1 by 5000, owes 10000 on inv-2 -> net receivable 5000 (not 10000)
          { id: 'inv-1', customerId: 'c1', currency: 'LKR', totalAmount: '10000.0000', paidAmount: '15000.0000', status: 'paid' },
          { id: 'inv-2', customerId: 'c1', currency: 'LKR', totalAmount: '10000.0000', paidAmount: '0.0000', status: 'issued' },
          // Beta: overpaid overall by 2000 -> receivable 0, overpaid 2000
          { id: 'inv-3', customerId: 'c2', currency: 'LKR', totalAmount: '10000.0000', paidAmount: '12000.0000', status: 'paid' },
        ],
        [
          { customerId: 'c1', salesInvoiceId: 'inv-1', amount: '15000.0000', currency: 'LKR' },
          { customerId: 'c2', salesInvoiceId: 'inv-3', amount: '12000.0000', currency: 'LKR' },
        ],
        'LKR',
      );

      expect(res.customers).toHaveLength(2);
      const alpha = res.customers.find((r) => r.customerId === 'c1')!;
      expect(alpha.totalInvoiced).toBe('20000.0000');
      expect(alpha.totalPaid).toBe('15000.0000');
      expect(alpha.openInvoicesBalance).toBe('5000.0000');
      expect(alpha.overpaidAmount).toBe('0.0000');
      expect(alpha.netBalance).toBe('5000.0000');

      const beta = res.customers.find((r) => r.customerId === 'c2')!;
      expect(beta.totalInvoiced).toBe('10000.0000');
      expect(beta.totalPaid).toBe('12000.0000');
      expect(beta.openInvoicesBalance).toBe('0.0000');
      expect(beta.overpaidAmount).toBe('2000.0000');
      expect(beta.netBalance).toBe('-2000.0000');

      expect(res.totalsByCurrency).toEqual([
        {
          currency: 'LKR',
          customerCount: 2,
          customersWithBalance: 2,
          invoiceCount: 3,
          openInvoiceCount: 1,
          totalInvoiced: '30000.0000',
          creditNoteCount: 0,
          totalCreditNotes: '0.0000',
          totalPaid: '27000.0000',
          returnedChequeCount: 0,
          returnedChequeAmount: '0.0000',
          openInvoicesBalance: '5000.0000',
          overpaidAmount: '2000.0000',
          netBalance: '3000.0000',
        },
      ]);
    });

    it('reconciles posted sales_payments when invoice paidAmount is stale or zero without double counting', () => {
      const res = computeCustomerBalances(
        [{ id: 'c1', customerCode: 'CUST-001', name: 'Gamma', phone: null, status: 'active', currency: 'LKR', creditLimit: '0' }],
        [
          // inv-1 has stale paidAmount 0, but 4000 posted in sales_payments
          { id: 'inv-1', customerId: 'c1', currency: 'LKR', totalAmount: '10000.0000', paidAmount: '0.0000', status: 'issued' },
          // inv-2 already has paidAmount 3000 matching sales_payments -> must NOT double-count
          { id: 'inv-2', customerId: 'c1', currency: 'LKR', totalAmount: '5000.0000', paidAmount: '3000.0000', status: 'partially_paid' },
        ],
        [
          { customerId: 'c1', salesInvoiceId: 'inv-1', amount: '2500.0000', currency: 'LKR' },
          { customerId: 'c1', salesInvoiceId: 'inv-1', amount: '1500.0000', currency: 'LKR' },
          { customerId: 'c1', salesInvoiceId: 'inv-2', amount: '3000.0000', currency: 'LKR' },
        ],
        'LKR',
      );

      const gamma = res.customers[0]!;
      expect(gamma.totalInvoiced).toBe('15000.0000');
      expect(gamma.totalPaid).toBe('7000.0000');
      expect(gamma.openInvoicesBalance).toBe('8000.0000');
      expect(gamma.netBalance).toBe('8000.0000');
    });

    it('adds returned (bounced) cheques back to receivable balance', () => {
      const res = computeCustomerBalances(
        [
          {
            id: 'c-chq',
            customerCode: 'CUST-0009',
            name: 'Delta Distributors',
            phone: null,
            status: 'active',
            currency: 'LKR',
            creditLimit: '0',
          },
        ],
        [
          {
            id: 'inv-chq',
            customerId: 'c-chq',
            currency: 'LKR',
            totalAmount: '100000',
            paidAmount: '60000',
            status: 'partially_paid',
          },
        ],
        [
          { customerId: 'c-chq', salesInvoiceId: 'inv-chq', amount: '40000', currency: 'LKR', method: 'cash', chequeStatus: null },
          { customerId: 'c-chq', salesInvoiceId: 'inv-chq', amount: '20000', currency: 'LKR', method: 'cheque', chequeStatus: 'bounced' },
        ],
        'LKR',
      );

      const delta = res.customers[0]!;
      expect(delta.totalInvoiced).toBe('100000.0000');
      expect(delta.totalPaid).toBe('60000.0000');
      expect(delta.returnedChequeCount).toBe(1);
      expect(delta.returnedChequeAmount).toBe('20000.0000');
      // 100,000 - 60,000 + 20,000 (bounced cheque) = 60,000 receivable balance
      expect(delta.openInvoicesBalance).toBe('60000.0000');
      expect(delta.netBalance).toBe('60000.0000');
      expect(delta.openInvoiceCount).toBe(1);

      expect(res.totalsByCurrency[0]?.returnedChequeAmount).toBe('20000.0000');
      expect(res.totalsByCurrency[0]?.openInvoicesBalance).toBe('60000.0000');
    });

    it('deducts sales credit notes (returns) and matches buildCustomerStatement closingBalance', () => {
      const cust = {
        id: 'c-align',
        customerCode: 'CUST-0010',
        name: 'Echo Retail',
        phone: null,
        email: null,
        status: 'active',
        currency: 'LKR',
        creditLimit: '0',
      };
      const invs = [
        {
          id: 'i1',
          customerId: 'c-align',
          invoiceNo: 'INV-100',
          orderNo: null,
          invoiceDate: '2026-03-01',
          currency: 'LKR',
          totalAmount: '100000',
          paidAmount: '50000', // includes 10k direct/legacy paidAmount + 40k posted payments (of which 15k bounced)
          status: 'partially_paid',
          salesRepName: null,
          totalQty: '10',
          createdAt: '2026-03-01T08:00:00.000Z',
        },
      ];
      const cns = [
        {
          id: 'cn1',
          customerId: 'c-align',
          creditNo: 'CN-100',
          invoiceId: 'i1',
          invoiceNo: 'INV-100',
          creditDate: '2026-03-05',
          reason: 'Returned goods',
          totalAmount: '12000',
          totalQty: '2',
          createdAt: '2026-03-05T08:00:00.000Z',
        },
      ];
      const pays = [
        {
          id: 'p1',
          customerId: 'c-align',
          paymentNo: 'RCP-100',
          salesInvoiceId: 'i1',
          invoiceNo: 'INV-100',
          paymentDate: '2026-03-06',
          amount: '25000',
          currency: 'LKR',
          method: 'cash',
          reference: null,
          bankName: null,
          bankBranch: null,
          chequeNo: null,
          chequeDate: null,
          chequeStatus: null,
          notes: null,
          status: 'posted',
          createdAt: '2026-03-06T08:00:00.000Z',
        },
        {
          id: 'p2',
          customerId: 'c-align',
          paymentNo: 'RCP-101',
          salesInvoiceId: 'i1',
          invoiceNo: 'INV-100',
          paymentDate: '2026-03-07',
          amount: '15000',
          currency: 'LKR',
          method: 'cheque',
          reference: null,
          bankName: 'BOC',
          bankBranch: 'Main',
          chequeNo: '111222',
          chequeDate: '2026-03-10',
          chequeStatus: 'bounced',
          notes: null,
          status: 'posted',
          createdAt: '2026-03-07T08:00:00.000Z',
        },
      ];

      const bal = computeCustomerBalances([cust], invs, pays, 'LKR', cns);
      const stmt = buildCustomerStatement(cust, invs, cns, pays);

      const row = bal.customers[0]!;
      // 100,000 invoiced - 12,000 returns - 50,000 paid + 15,000 bounced cheque = 53,000
      expect(row.totalCreditNotes).toBe('12000.0000');
      expect(row.returnedChequeAmount).toBe('15000.0000');
      expect(row.openInvoicesBalance).toBe('53000.0000');
      expect(row.netBalance).toBe('53000.0000');
      expect(stmt.closingBalance).toBe(row.netBalance);
    });
  });

  describe('buildCustomerStatement', () => {
    const customer = {
      id: 'c1',
      customerCode: 'CUST-0001',
      name: 'Acme Traders',
      phone: '0771234567',
      email: 'acme@example.com',
      status: 'active',
      currency: 'LKR',
      creditLimit: '500000',
    };

    const invoices = [
      {
        id: 'inv1',
        invoiceNo: 'INV-001',
        orderNo: 'SO-001',
        invoiceDate: '2026-01-10',
        currency: 'LKR',
        totalAmount: '100000',
        paidAmount: '40000',
        status: 'partially_paid',
        salesRepName: 'Kasun Perera',
        totalQty: '10',
        createdAt: '2026-01-10T09:00:00.000Z',
      },
      {
        id: 'inv2',
        invoiceNo: 'INV-002',
        orderNo: 'SO-002',
        invoiceDate: '2026-02-05',
        currency: 'LKR',
        totalAmount: '50000',
        paidAmount: '20000',
        status: 'partially_paid',
        salesRepName: 'Nimal Silva',
        totalQty: '5',
        createdAt: '2026-02-05T10:00:00.000Z',
      },
    ];

    const creditNotes = [
      {
        id: 'cn1',
        creditNo: 'CN-001',
        invoiceId: 'inv2',
        invoiceNo: 'INV-002',
        creditDate: '2026-02-08',
        reason: 'Damaged items returned',
        totalAmount: '5000',
        totalQty: '1',
        createdAt: '2026-02-08T11:00:00.000Z',
      },
    ];

    const payments = [
      {
        id: 'p1',
        paymentNo: 'RCP-001',
        salesInvoiceId: 'inv1',
        invoiceNo: 'INV-001',
        paymentDate: '2026-01-15',
        amount: '40000',
        currency: 'LKR',
        method: 'cash',
        reference: 'CASH-1',
        bankName: null,
        bankBranch: null,
        chequeNo: null,
        chequeDate: null,
        chequeStatus: null,
        notes: 'Part payment',
        status: 'posted',
        createdAt: '2026-01-15T10:00:00.000Z',
      },
      {
        id: 'p2',
        paymentNo: 'RCP-002',
        salesInvoiceId: 'inv2',
        invoiceNo: 'INV-002',
        paymentDate: '2026-02-10',
        amount: '20000',
        currency: 'LKR',
        method: 'cheque',
        reference: null,
        bankName: 'Commercial Bank',
        bankBranch: 'Colombo',
        chequeNo: '456789',
        chequeDate: '2026-02-20',
        chequeStatus: 'bounced',
        notes: 'Insufficient funds',
        status: 'posted',
        createdAt: '2026-02-10T10:00:00.000Z',
      },
      {
        id: 'p3',
        paymentNo: 'RCP-003',
        salesInvoiceId: 'inv2',
        invoiceNo: 'INV-002',
        paymentDate: '2026-02-22',
        amount: '15000',
        currency: 'LKR',
        method: 'cheque',
        reference: null,
        bankName: 'Sampath Bank',
        bankBranch: 'Kandy',
        chequeNo: '987654',
        chequeDate: '2026-02-25',
        chequeStatus: 'cleared',
        notes: null,
        status: 'posted',
        createdAt: '2026-02-22T10:00:00.000Z',
      },
    ];

    it('builds full chronological ledger with invoices, returns, payments, and bounced cheques', () => {
      const stmt = buildCustomerStatement(customer, invoices, creditNotes, payments);

      expect(stmt.openingBalance).toBe('0.0000');
      // Debit: 100,000 + 50,000 + 20,000 (bounced cheque) = 170,000
      expect(stmt.totalDebit).toBe('170000.0000');
      // Credit: 40,000 + 5,000 (CN) + 20,000 (cheque) + 15,000 (cheque) = 80,000
      expect(stmt.totalCredit).toBe('80000.0000');
      // Closing balance: 170,000 - 80,000 = 90,000
      expect(stmt.closingBalance).toBe('90000.0000');
      expect(stmt.entries).toHaveLength(7);
      expect(stmt.entries[0]?.type).toBe('invoice');
      expect(stmt.entries[0]?.balance).toBe('100000.0000');
      expect(stmt.entries[3]?.type).toBe('credit_note');
      expect(stmt.entries[3]?.qty).toBe('-1.0000');
      expect(stmt.entries[5]?.type).toBe('returned_cheque');
      expect(stmt.entries[6]?.balance).toBe('90000.0000');

      // Cheques & Return Cheques
      expect(stmt.cheques).toHaveLength(2);
      expect(stmt.chequesTotalAmount).toBe('35000.0000');
      expect(stmt.returnedCheques).toHaveLength(1);
      expect(stmt.returnedCheques[0]?.chequeNo).toBe('456789');
      expect(stmt.returnedChequesTotalAmount).toBe('20000.0000');

      // Order Details: inv1 (100k - 40k = 60k), inv2 (50k - 5k CN - 15k cleared = 30k; 20k bounced cheque excluded)
      expect(stmt.orders).toHaveLength(2);
      expect(stmt.orders[0]?.salesRepName).toBe('Kasun Perera');
      expect(stmt.orders[0]?.balance).toBe('60000.0000');
      expect(stmt.orders[1]?.paid).toBe('15000.0000');
      expect(stmt.orders[1]?.balance).toBe('30000.0000');
      expect(stmt.ordersTotalBalance).toBe('90000.0000');
    });

    it('computes B/F opening balance for events before `from` and filters period up to `to`', () => {
      const stmt = buildCustomerStatement(customer, invoices, creditNotes, payments, {
        from: '2026-02-01',
        to: '2026-02-15',
      });

      // Before Feb 1: inv1 (+100,000) and p1 (-40,000) => B/F = 60,000
      expect(stmt.openingBalance).toBe('60000.0000');
      // In [Feb 1, Feb 15]: inv2 (+50,000), cn1 (-5,000), p2 (-20,000)
      // (p2 bounce on Feb 20 and p3 on Feb 22 are after `to`)
      expect(stmt.entries).toHaveLength(3);
      expect(stmt.totalDebit).toBe('50000.0000');
      expect(stmt.totalCredit).toBe('25000.0000');
      expect(stmt.closingBalance).toBe('85000.0000');
      expect(stmt.orders).toHaveLength(1);
      expect(stmt.orders[0]?.invoiceNo).toBe('INV-002');
      expect(stmt.returnedCheques).toHaveLength(0);
    });
  });
});
