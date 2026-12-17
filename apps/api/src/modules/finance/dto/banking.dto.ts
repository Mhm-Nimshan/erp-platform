import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { CURRENCY_RE, DATE_RE, DECIMAL_MONEY_RE } from '../finance.shared';
import {
  BANK_TXN_STATUSES,
  BANK_TXN_TYPES,
  BankTxnStatus,
  BankTxnType,
  CARD_BRANDS,
  CARD_TYPES,
  CardBrand,
  CardType,
  CHEQUE_BOOK_STATUSES,
  CHEQUE_CROSSING_TYPES,
  CHEQUE_DIRECTIONS,
  CHEQUE_STATUSES,
  ChequeBookStatus,
  ChequeCrossingType,
  ChequeDirection,
  ChequeStatus,
  PAYMENT_CHANNELS,
  PaymentChannel,
} from '../sri-lanka-banks';

const toBool = ({ value }: { value: unknown }) =>
  value === true || value === 'true' ? true : value === false || value === 'false' ? false : value;

// ---------------------------------------------------------------------------
// Bank Directory
// ---------------------------------------------------------------------------

export class ListSriLankaBanksDto {
  @IsOptional() @IsString() @MaxLength(100)
  q?: string;

  @IsOptional() @IsIn(['lcb', 'lsb', 'lfc'])
  category?: 'lcb' | 'lsb' | 'lfc';
}

// ---------------------------------------------------------------------------
// Cheque Books
// ---------------------------------------------------------------------------

export class ListChequeBooksDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  bankAccountId?: string;

  @IsOptional() @IsIn(CHEQUE_BOOK_STATUSES)
  status?: ChequeBookStatus;
}

export class CreateChequeBookDto {
  @IsUUID()
  bankAccountId!: string;

  @IsOptional() @IsString() @MaxLength(64)
  bookNo?: string | null;

  @IsOptional() @IsString() @MaxLength(16)
  seriesPrefix?: string | null;

  @IsInt() @Min(0)
  startNumber!: number;

  @IsInt() @Min(1)
  endNumber!: number;

  @IsOptional() @IsInt() @Min(1) @Max(12)
  numberPadding?: number;

  @Matches(DATE_RE)
  issuedDate!: string;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string | null;
}

export class UpdateChequeBookDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsIn(['active', 'closed', 'cancelled'])
  status?: 'active' | 'closed' | 'cancelled';

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string | null;
}

// ---------------------------------------------------------------------------
// Cheques (Incoming / Received & Outgoing / Issued)
// ---------------------------------------------------------------------------

export class ListChequesDto extends PageQueryDto {
  @IsOptional() @IsIn(CHEQUE_DIRECTIONS)
  direction?: ChequeDirection;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  status?: ChequeStatus;

  @IsOptional() @IsUUID()
  bankAccountId?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  isPostDated?: boolean;

  @IsOptional() @Matches(DATE_RE)
  from?: string;

  @IsOptional() @Matches(DATE_RE)
  to?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  dueOnly?: boolean;
}

export class CreateChequeDto {
  @IsIn(CHEQUE_DIRECTIONS)
  direction!: ChequeDirection;

  /** Required for incoming cheques, or for outgoing cheques when chequeBookId is not supplied. */
  @IsOptional() @IsString() @MinLength(1) @MaxLength(64)
  chequeNo?: string | null;

  @Matches(DATE_RE)
  chequeDate!: string;

  @IsOptional() @Matches(DATE_RE)
  issueDate?: string | null;

  @Matches(DECIMAL_MONEY_RE)
  amount!: string;

  @IsOptional() @Matches(CURRENCY_RE)
  currency?: string;

  @IsString() @MinLength(1) @MaxLength(255)
  payeeName!: string;

  @IsOptional() @IsIn(['customer', 'supplier', 'employee', 'other'])
  partyType?: 'customer' | 'supplier' | 'employee' | 'other' | null;

  @IsOptional() @IsUUID()
  partyId?: string | null;

  @IsOptional() @IsIn(CHEQUE_CROSSING_TYPES)
  crossingType?: ChequeCrossingType;

  /** Required for outgoing cheques; optional for incoming cheques (set on deposit). */
  @IsOptional() @IsUUID()
  bankAccountId?: string | null;

  /** Optional cheque book for outgoing cheques (auto-allocates next leaf if chequeNo is omitted). */
  @IsOptional() @IsUUID()
  chequeBookId?: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  drawerBankName?: string | null;

  @IsOptional() @IsString() @MaxLength(16)
  drawerBankCode?: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  drawerBranchName?: string | null;

  @IsOptional() @IsString() @MaxLength(16)
  drawerBranchCode?: string | null;

  @IsOptional() @IsString() @MaxLength(64)
  drawerAccountNo?: string | null;

  /** Initial status: pending (default) or deposited (for incoming immediately banked). */
  @IsOptional() @IsIn(['pending', 'deposited'])
  status?: 'pending' | 'deposited';

  @IsOptional() @Matches(DATE_RE)
  depositDate?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  depositSlipNo?: string | null;

  /** Optional contra GL account (credited for incoming on clear, debited for outgoing on clear). */
  @IsOptional() @IsUUID()
  counterAccountId?: string | null;

  @IsOptional() @IsString() @MaxLength(1000)
  memo?: string | null;
}

export class DepositChequesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID('all', { each: true })
  chequeIds!: string[];

  @IsUUID()
  bankAccountId!: string;

  @Matches(DATE_RE)
  depositDate!: string;

  @IsOptional() @IsString() @MaxLength(120)
  depositSlipNo?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  depositedBy?: string | null;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string | null;
}

export class TransitionChequeDto {
  @IsInt() @Min(1)
  version!: number;

  @IsIn(['deposited', 'cleared', 'bounced', 'cancelled', 'stopped'])
  status!: 'deposited' | 'cleared' | 'bounced' | 'cancelled' | 'stopped';

  @IsOptional() @Matches(DATE_RE)
  actionDate?: string | null;

  @IsOptional() @IsUUID()
  bankAccountId?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  depositSlipNo?: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  reason?: string | null;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  returnCharges?: string | null;

  @IsOptional() @IsUUID()
  counterAccountId?: string | null;

  @IsOptional() @IsUUID()
  feeAccountId?: string | null;
}

// ---------------------------------------------------------------------------
// Bank Transactions (Cash Deposits, Card Payments/Receipts, Transfers, etc.)
// ---------------------------------------------------------------------------

export class ListBankTransactionsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  bankAccountId?: string;

  @IsOptional() @IsIn(BANK_TXN_TYPES)
  txnType?: BankTxnType;

  /** Comma-separated list of txnTypes (e.g. "card_receipt,card_payment"). */
  @IsOptional() @IsString() @MaxLength(200)
  txnTypes?: string;

  @IsOptional() @IsIn(['inflow', 'outflow'])
  direction?: 'inflow' | 'outflow';

  @IsOptional() @IsIn(BANK_TXN_STATUSES)
  status?: BankTxnStatus;

  @IsOptional() @Matches(DATE_RE)
  from?: string;

  @IsOptional() @Matches(DATE_RE)
  to?: string;
}

export class CreateBankTransactionDto {
  @IsUUID()
  bankAccountId!: string;

  @IsIn(BANK_TXN_TYPES)
  txnType!: BankTxnType;

  @Matches(DATE_RE)
  txnDate!: string;

  @IsOptional() @Matches(DATE_RE)
  valueDate?: string | null;

  @Matches(DECIMAL_MONEY_RE)
  amount!: string;

  /** Optional fee / MDR charge (e.g. card merchant fee or bank transfer fee). */
  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  feeAmount?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string | null;

  @IsOptional() @IsIn(PAYMENT_CHANNELS)
  paymentChannel?: PaymentChannel | null;

  @IsOptional() @IsIn(CARD_BRANDS)
  cardBrand?: CardBrand | null;

  @IsOptional() @IsIn(CARD_TYPES)
  cardType?: CardType | null;

  @IsOptional() @Matches(/^\d{4}$/)
  cardLast4?: string | null;

  @IsOptional() @IsString() @MaxLength(64)
  approvalCode?: string | null;

  @IsOptional() @IsString() @MaxLength(64)
  terminalId?: string | null;

  @IsOptional() @IsString() @MaxLength(64)
  batchNo?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  cardHolderName?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  depositSlipNo?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  depositedBy?: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  counterpartyName?: string | null;

  @IsOptional() @IsString() @MaxLength(255)
  counterpartyBank?: string | null;

  @IsOptional() @IsString() @MaxLength(64)
  counterpartyAccount?: string | null;

  /** Required when txnType is internal_transfer. */
  @IsOptional() @IsUUID()
  transferToBankAccountId?: string | null;

  /** Optional LKR cash denomination counts (e.g. { "5000": 4, "1000": 2 }). */
  @IsOptional() @IsObject()
  cashDenominations?: Record<string, number> | null;

  @IsOptional() @IsIn(['pending', 'posted', 'cleared'])
  status?: 'pending' | 'posted' | 'cleared';

  /** Optional contra GL account. If supplied, a balanced double-entry journal is automatically posted. */
  @IsOptional() @IsUUID()
  counterAccountId?: string | null;

  /** Optional fee expense GL account when feeAmount > 0 and posting to GL. */
  @IsOptional() @IsUUID()
  feeAccountId?: string | null;

  @IsOptional() @IsUUID()
  branchId?: string | null;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;

  /** Set to true to automatically post a GL journal (when counterAccountId is supplied, or for internal_transfer). */
  @IsOptional() @IsBoolean()
  postToGl?: boolean;
}

export class VoidBankTransactionDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MaxLength(255)
  reason?: string | null;
}

export class ClearBankTransactionDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @Matches(DATE_RE)
  valueDate?: string | null;
}
