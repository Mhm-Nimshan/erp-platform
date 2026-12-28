export interface SriLankaBank {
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

export interface SriLankaBankDirectory {
  country: string;
  countryName: string;
  standard: string;
  banks: SriLankaBank[];
  chequeReturnReasons: string[];
}

export interface BankingSummary {
  asOf: string;
  baseCurrency: string;
  totalAccounts: number;
  activeAccounts: number;
  activeChequeBooks: number;
  totalBookBalance: string;
  totalOverdraftLimit: string;
  balancesByCurrency: Array<{ currency: string; balance: string }>;
  cheques: {
    incomingPendingCount: number;
    incomingPendingTotal: string;
    incomingDepositedCount: number;
    incomingDepositedTotal: string;
    outgoingPendingCount: number;
    outgoingPendingTotal: string;
    bouncedCount: number;
    dueToDepositCount: number;
  };
  thisMonth: {
    cashDeposits: string;
    chequeDeposits: string;
    cardReceipts: string;
    cardPayments: string;
    cardFees: string;
    transfersIn: string;
    transfersOut: string;
  };
}

export interface ChequeBook {
  id: string;
  bankAccountId: string;
  bankAccountName: string;
  bankName: string;
  accountNumberLast4: string;
  currency: string;
  bookNo: string;
  seriesPrefix: string | null;
  startNumber: number;
  endNumber: number;
  startFormatted: string;
  endFormatted: string;
  nextFormatted: string | null;
  leafCount: number;
  nextNumber: number;
  usedCount: number;
  remainingCount: number;
  numberPadding: number;
  issuedDate: string;
  status: 'active' | 'exhausted' | 'closed' | 'cancelled';
  notes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChequeRecord {
  id: string;
  chequeRef: string;
  direction: 'incoming' | 'outgoing';
  chequeNo: string;
  chequeDate: string;
  issueDate: string;
  amount: string;
  currency: string;
  payeeName: string;
  partyType: string | null;
  partyId: string | null;
  crossingType: 'account_payee' | 'not_negotiable' | 'general' | 'open';
  isPostDated: boolean;
  bankAccountId: string | null;
  bankAccountName: string | null;
  bankAccountBankName: string | null;
  bankAccountLast4: string | null;
  chequeBookId: string | null;
  chequeBookNo: string | null;
  drawerBankName: string | null;
  drawerBankCode: string | null;
  drawerBranchName: string | null;
  drawerBranchCode: string | null;
  drawerAccountNo: string | null;
  status: 'pending' | 'deposited' | 'cleared' | 'bounced' | 'cancelled' | 'stopped' | 'endorsed';
  depositDate: string | null;
  depositSlipNo: string | null;
  clearedDate: string | null;
  bouncedDate: string | null;
  bounceReason: string | null;
  returnCharges: string;
  cancelledDate: string | null;
  cancelReason: string | null;
  endorsedToSupplierId?: string | null;
  endorsedToName?: string | null;
  endorsedDate?: string | null;
  endorsedPaymentId?: string | null;
  counterAccountId: string | null;
  journalEntryId: string | null;
  reversalJournalId: string | null;
  sourceType: string | null;
  sourceId: string | null;
  memo: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type BankTxnType =
  | 'cash_deposit'
  | 'cheque_deposit'
  | 'card_receipt'
  | 'card_payment'
  | 'bank_transfer_in'
  | 'bank_transfer_out'
  | 'cash_withdrawal'
  | 'internal_transfer'
  | 'cheque_payment'
  | 'bank_charge'
  | 'interest_income';

export interface BankTransaction {
  id: string;
  txnNo: string;
  bankAccountId: string;
  bankAccountName: string;
  bankName: string;
  accountNumberLast4: string;
  txnType: BankTxnType;
  direction: 'inflow' | 'outflow';
  txnDate: string;
  valueDate: string | null;
  amount: string;
  feeAmount: string;
  netAmount: string;
  currency: string;
  reference: string | null;
  paymentChannel: string | null;
  cardBrand: string | null;
  cardType: string | null;
  cardLast4: string | null;
  approvalCode: string | null;
  terminalId: string | null;
  batchNo: string | null;
  cardHolderName: string | null;
  depositSlipNo: string | null;
  depositedBy: string | null;
  counterpartyName: string | null;
  counterpartyBank: string | null;
  counterpartyAccount: string | null;
  transferToBankAccountId: string | null;
  transferToBankAccountName: string | null;
  linkedTxnId: string | null;
  cashDenominations: Record<string, number> | null;
  status: 'pending' | 'cleared' | 'posted' | 'bounced' | 'voided';
  counterAccountId: string | null;
  feeAccountId: string | null;
  journalEntryId: string | null;
  reversalJournalId: string | null;
  branchId: string | null;
  chequeId: string | null;
  chequeNo: string | null;
  chequeRef: string | null;
  chequeStatus: string | null;
  notes: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  current: 'Current Account',
  savings: 'Savings Account',
  fixed_deposit: 'Fixed Deposit (FD)',
  call_deposit: 'Call Deposit',
  pfc: 'PFC (Personal Foreign Currency)',
  bfc: 'BFC (Business Foreign Currency)',
  money_market: 'Money Market',
  other: 'Other',
};

export const CROSSING_LABELS: Record<string, string> = {
  account_payee: 'A/C Payee Only',
  not_negotiable: 'Not Negotiable',
  general: 'General Crossing',
  open: 'Open (Bearer)',
};

export const TXN_TYPE_LABELS: Record<BankTxnType, string> = {
  cash_deposit: 'Cash Deposit',
  cheque_deposit: 'Cheque Deposit',
  card_receipt: 'Card Receipt / Settlement',
  card_payment: 'Card Payment',
  bank_transfer_in: 'Bank Transfer In',
  bank_transfer_out: 'Bank Transfer Out',
  cash_withdrawal: 'Cash Withdrawal',
  internal_transfer: 'Internal Transfer',
  cheque_payment: 'Cheque Payment',
  bank_charge: 'Bank Charge / Fee',
  interest_income: 'Interest Income',
};

export const LKR_DENOMINATIONS = [5000, 2000, 1000, 500, 100, 50, 20, 10, 5, 2, 1] as const;

export function chequeTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'cleared':
      return 'success';
    case 'deposited':
    case 'endorsed':
      return 'info';
    case 'pending':
      return 'warning';
    case 'bounced':
    case 'cancelled':
    case 'stopped':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function txnTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'cleared':
    case 'posted':
      return 'success';
    case 'pending':
      return 'warning';
    case 'bounced':
    case 'voided':
      return 'danger';
    default:
      return 'neutral';
  }
}
