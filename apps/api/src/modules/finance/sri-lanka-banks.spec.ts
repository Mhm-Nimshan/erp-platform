import {
  canTransitionCheque,
  directionForTxnType,
  formatChequeNumber,
  SRI_LANKA_BANKS,
} from './sri-lanka-banks';

describe('sri-lanka-banks & banking helpers', () => {
  it('has unique 4-digit SLIPS bank codes for all entries', () => {
    const codes = new Set<string>();
    for (const b of SRI_LANKA_BANKS) {
      expect(b.bankCode).toMatch(/^\d{4}$/);
      expect(codes.has(b.bankCode)).toBe(false);
      codes.add(b.bankCode);
      if (b.swiftCode) {
        expect(b.swiftCode).toMatch(/^[A-Z]{4}LK[A-Z0-9]{2}([A-Z0-9]{3})?$/);
      }
    }
    expect(codes.has('7010')).toBe(true); // BOC
    expect(codes.has('7056')).toBe(true); // Commercial Bank
    expect(codes.has('7083')).toBe(true); // HNB
    expect(codes.has('7135')).toBe(true); // People's Bank
    expect(codes.has('7278')).toBe(true); // Sampath Bank
  });

  it('enforces valid incoming and outgoing cheque transitions', () => {
    expect(canTransitionCheque('incoming', 'pending', 'deposited')).toBe(true);
    expect(canTransitionCheque('incoming', 'deposited', 'cleared')).toBe(true);
    expect(canTransitionCheque('incoming', 'deposited', 'bounced')).toBe(true);
    expect(canTransitionCheque('incoming', 'bounced', 'deposited')).toBe(true); // re-present
    expect(canTransitionCheque('incoming', 'endorsed', 'cleared')).toBe(true);
    expect(canTransitionCheque('incoming', 'endorsed', 'bounced')).toBe(true);
    expect(canTransitionCheque('incoming', 'endorsed', 'deposited')).toBe(false);
    expect(canTransitionCheque('incoming', 'cancelled', 'deposited')).toBe(false);
    expect(canTransitionCheque('incoming', 'pending', 'stopped')).toBe(false);

    expect(canTransitionCheque('outgoing', 'pending', 'cleared')).toBe(true);
    expect(canTransitionCheque('outgoing', 'pending', 'stopped')).toBe(true);
    expect(canTransitionCheque('outgoing', 'stopped', 'cancelled')).toBe(true);
    expect(canTransitionCheque('outgoing', 'cancelled', 'cleared')).toBe(false);
  });

  it('maps transaction types to inflow/outflow', () => {
    expect(directionForTxnType('cash_deposit')).toBe('inflow');
    expect(directionForTxnType('cheque_deposit')).toBe('inflow');
    expect(directionForTxnType('card_receipt')).toBe('inflow');
    expect(directionForTxnType('bank_transfer_in')).toBe('inflow');
    expect(directionForTxnType('interest_income')).toBe('inflow');

    expect(directionForTxnType('card_payment')).toBe('outflow');
    expect(directionForTxnType('cheque_payment')).toBe('outflow');
    expect(directionForTxnType('cash_withdrawal')).toBe('outflow');
    expect(directionForTxnType('bank_transfer_out')).toBe('outflow');
    expect(directionForTxnType('bank_charge')).toBe('outflow');
  });

  it('formats cheque numbers with padding and optional prefix', () => {
    expect(formatChequeNumber(null, 45, 6)).toBe('000045');
    expect(formatChequeNumber('A', 12, 6)).toBe('A000012');
  });
});
