/**
 * Verified Sri Lanka CBSL / LankaPay (SLIPS & CEFTS) bank directory.
 * Bank codes are the 4-digit SLIPS/CBSL routing codes; branch codes are 3 digits (entered per account).
 */
export interface SriLankaBankEntry {
  bankCode: string;
  name: string;
  shortName: string;
  swiftCode: string;
  category: 'lcb' | 'lsb' | 'lfc';
  categoryLabel: string;
  supportsSlips: boolean;
  supportsCefts: boolean;
  supportsCheques: boolean;
}

export const SRI_LANKA_BANKS: readonly SriLankaBankEntry[] = [
  // Licensed Commercial Banks (LCB)
  { bankCode: '7010', name: 'Bank of Ceylon', shortName: 'BOC', swiftCode: 'BCEYLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7056', name: 'Commercial Bank of Ceylon PLC', shortName: 'Commercial Bank', swiftCode: 'CCEYLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7083', name: 'Hatton National Bank PLC', shortName: 'HNB', swiftCode: 'HBLILKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7135', name: "People's Bank", shortName: "People's Bank", swiftCode: 'PSBKLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7278', name: 'Sampath Bank PLC', shortName: 'Sampath Bank', swiftCode: 'BSAMLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7287', name: 'Seylan Bank PLC', shortName: 'Seylan Bank', swiftCode: 'SEYBLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7214', name: 'National Development Bank PLC', shortName: 'NDB Bank', swiftCode: 'NDBSLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7162', name: 'Nations Trust Bank PLC', shortName: 'NTB', swiftCode: 'NTBCLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7454', name: 'DFCC Bank PLC', shortName: 'DFCC Bank', swiftCode: 'DFCCLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7311', name: 'Pan Asia Banking Corporation PLC', shortName: 'Pan Asia Bank', swiftCode: 'PABSLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7302', name: 'Union Bank of Colombo PLC', shortName: 'Union Bank', swiftCode: 'UBCLLKLC', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7463', name: 'Amana Bank PLC', shortName: 'Amana Bank', swiftCode: 'AMNALKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7481', name: 'Cargills Bank PLC', shortName: 'Cargills Bank', swiftCode: 'CGRBLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7038', name: 'Standard Chartered Bank', shortName: 'Standard Chartered', swiftCode: 'SCBLLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7092', name: 'HSBC Sri Lanka', shortName: 'HSBC', swiftCode: 'HSBCLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7047', name: 'Citibank N.A.', shortName: 'Citibank', swiftCode: 'CITILKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7205', name: 'Deutsche Bank AG', shortName: 'Deutsche Bank', swiftCode: 'DEUTLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: false, supportsCheques: true },
  { bankCode: '7074', name: 'Habib Bank Limited', shortName: 'HBL', swiftCode: 'HABBLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7269', name: 'MCB Bank Limited', shortName: 'MCB Bank', swiftCode: 'MUCBLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7108', name: 'Indian Bank', shortName: 'Indian Bank', swiftCode: 'IDIBLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7117', name: 'Indian Overseas Bank', shortName: 'IOB', swiftCode: 'IOBALKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7144', name: 'State Bank of India', shortName: 'SBI', swiftCode: 'SBINLKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },
  { bankCode: '7296', name: 'Public Bank Berhad', shortName: 'Public Bank', swiftCode: 'PBBELKLX', category: 'lcb', categoryLabel: 'Licensed Commercial Bank', supportsSlips: true, supportsCefts: true, supportsCheques: true },

  // Licensed Specialised Banks (LSB)
  { bankCode: '7719', name: 'National Savings Bank', shortName: 'NSB', swiftCode: 'NSBALKLX', category: 'lsb', categoryLabel: 'Licensed Specialised Bank', supportsSlips: true, supportsCefts: true, supportsCheques: false },
  { bankCode: '7755', name: 'Regional Development Bank', shortName: 'RDB', swiftCode: 'RDBSLKLX', category: 'lsb', categoryLabel: 'Licensed Specialised Bank', supportsSlips: true, supportsCefts: true, supportsCheques: false },
  { bankCode: '7728', name: 'SANASA Development Bank PLC', shortName: 'SDB bank', swiftCode: 'SDBKLKLX', category: 'lsb', categoryLabel: 'Licensed Specialised Bank', supportsSlips: true, supportsCefts: true, supportsCheques: false },
  { bankCode: '7737', name: 'HDFC Bank of Sri Lanka', shortName: 'HDFC Bank', swiftCode: 'HDFCLKLX', category: 'lsb', categoryLabel: 'Licensed Specialised Bank', supportsSlips: true, supportsCefts: true, supportsCheques: false },

  // Licensed Finance Companies (major LankaPay participants)
  { bankCode: '7746', name: 'Citizens Development Business Finance PLC', shortName: 'CDB', swiftCode: '', category: 'lfc', categoryLabel: 'Licensed Finance Company', supportsSlips: true, supportsCefts: true, supportsCheques: false },
  { bankCode: '7782', name: 'Senkadagala Finance PLC', shortName: 'Senkadagala Finance', swiftCode: '', category: 'lfc', categoryLabel: 'Licensed Finance Company', supportsSlips: true, supportsCefts: true, supportsCheques: false },
];

export const BANK_ACCOUNT_TYPES = [
  'current',
  'savings',
  'fixed_deposit',
  'call_deposit',
  'pfc',
  'bfc',
  'money_market',
  'other',
] as const;
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

export const CHEQUE_DIRECTIONS = ['incoming', 'outgoing'] as const;
export type ChequeDirection = (typeof CHEQUE_DIRECTIONS)[number];

export const CHEQUE_STATUSES = ['pending', 'deposited', 'cleared', 'bounced', 'cancelled', 'stopped', 'endorsed'] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

export const CHEQUE_CROSSING_TYPES = ['account_payee', 'not_negotiable', 'general', 'open'] as const;
export type ChequeCrossingType = (typeof CHEQUE_CROSSING_TYPES)[number];

export const CHEQUE_BOOK_STATUSES = ['active', 'exhausted', 'closed', 'cancelled'] as const;
export type ChequeBookStatus = (typeof CHEQUE_BOOK_STATUSES)[number];

export const CHEQUE_RETURN_REASONS = [
  'Refer to drawer (insufficient funds)',
  'Refer to drawer (please represent)',
  'Effects not cleared',
  'Payment stopped by drawer',
  'Drawer signature differs',
  'Drawer signature incomplete / required',
  'Post-dated cheque',
  'Stale / out-of-date cheque',
  'Words and figures differ',
  'Alteration requires drawer full signature',
  'Account closed / dormant',
  'Payee endorsement irregular / required',
  'Crossing irregularity',
  'Other',
] as const;

export const BANK_TXN_TYPES = [
  'cash_deposit',
  'cheque_deposit',
  'card_receipt',
  'card_payment',
  'bank_transfer_in',
  'bank_transfer_out',
  'cash_withdrawal',
  'internal_transfer',
  'cheque_payment',
  'bank_charge',
  'interest_income',
] as const;
export type BankTxnType = (typeof BANK_TXN_TYPES)[number];

export const BANK_TXN_STATUSES = ['pending', 'cleared', 'posted', 'bounced', 'voided'] as const;
export type BankTxnStatus = (typeof BANK_TXN_STATUSES)[number];

export const PAYMENT_CHANNELS = [
  'cash',
  'cheque',
  'slips',
  'cefts',
  'rtgs',
  'swift',
  'card_pos',
  'card_online',
  'atm',
  'cdm',
  'other',
] as const;
export type PaymentChannel = (typeof PAYMENT_CHANNELS)[number];

export const CARD_BRANDS = ['visa', 'mastercard', 'amex', 'lankapay_jcb', 'unionpay', 'other'] as const;
export type CardBrand = (typeof CARD_BRANDS)[number];

export const CARD_TYPES = ['debit', 'credit'] as const;
export type CardType = (typeof CARD_TYPES)[number];

export const INFLOW_TXN_TYPES: ReadonlySet<BankTxnType> = new Set([
  'cash_deposit',
  'cheque_deposit',
  'card_receipt',
  'bank_transfer_in',
  'interest_income',
]);

export function directionForTxnType(txnType: BankTxnType): 'inflow' | 'outflow' {
  return INFLOW_TXN_TYPES.has(txnType) ? 'inflow' : 'outflow';
}

/** Valid status transitions for cheques, enforcing Sri Lankan clearing workflows. */
export function canTransitionCheque(
  direction: ChequeDirection,
  from: ChequeStatus,
  to: ChequeStatus,
): boolean {
  if (from === to) return false;
  if (direction === 'incoming') {
    const map: Record<ChequeStatus, ChequeStatus[]> = {
      pending: ['deposited', 'cleared', 'cancelled'],
      deposited: ['cleared', 'bounced', 'cancelled'],
      bounced: ['deposited', 'cancelled'], // re-presentation is common in SL banking
      cleared: ['bounced'], // late return
      endorsed: ['cleared', 'bounced'], // endorsed to vendor; can clear or bounce
      cancelled: [],
      stopped: [],
    };
    return map[from].includes(to);
  }
  // outgoing
  const map: Record<ChequeStatus, ChequeStatus[]> = {
    pending: ['cleared', 'bounced', 'stopped', 'cancelled'],
    deposited: ['cleared', 'bounced', 'stopped'],
    bounced: ['cleared', 'cancelled'],
    cleared: ['bounced'],
    endorsed: ['cleared', 'bounced', 'cancelled'],
    stopped: ['cancelled'],
    cancelled: [],
  };
  return map[from].includes(to);
}

export function formatChequeNumber(prefix: string | null | undefined, num: number, padding = 6): string {
  const padded = String(num).padStart(Math.max(1, padding), '0');
  return prefix ? `${prefix}${padded}` : padded;
}
