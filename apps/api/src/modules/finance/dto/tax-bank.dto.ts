import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { BANK_ACCOUNT_TYPES, BankAccountType } from '../sri-lanka-banks';
import { CURRENCY_RE, DATE_RE, DECIMAL_MONEY_RE, DECIMAL_RATE_RE, SIGNED_MONEY_RE } from '../finance.shared';

const toBool = ({ value }: { value: unknown }) => (value === true || value === 'true' ? true : value === false || value === 'false' ? false : value);

// ---------------------------------------------------------------------------
// Tax Codes
// ---------------------------------------------------------------------------

export class ListTaxCodesDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(40)
  code?: string;

  @IsOptional() @Matches(DATE_RE)
  asOf?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  includeInactive?: boolean;
}

export class CreateTaxCodeDto {
  @IsString() @MinLength(1) @MaxLength(40) @Matches(/^[A-Za-z0-9._-]+$/)
  code!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  /** Percentage rate in [0, 100], up to 6 decimal places (NUMERIC(9,6)). */
  @Matches(DECIMAL_RATE_RE)
  rate!: string;

  @IsOptional() @IsBoolean()
  isInclusive?: boolean;

  @Matches(DATE_RE)
  effectiveFrom!: string;

  @IsOptional() @Matches(DATE_RE)
  effectiveTo?: string | null;

  @IsOptional() @IsUUID()
  inputAccountId?: string | null;

  @IsOptional() @IsUUID()
  outputAccountId?: string | null;
}

export class UpdateTaxCodeDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @Matches(DATE_RE)
  effectiveTo?: string | null;

  @IsOptional() @IsUUID()
  inputAccountId?: string | null;

  @IsOptional() @IsUUID()
  outputAccountId?: string | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class CalculateTaxDto {
  @IsString() @MinLength(1) @MaxLength(40)
  code!: string;

  @Matches(DECIMAL_MONEY_RE)
  amount!: string;

  @IsOptional() @Matches(DATE_RE)
  date?: string;

  @IsOptional() @IsBoolean()
  isInclusive?: boolean;
}

// ---------------------------------------------------------------------------
// Bank Accounts, Statements & Reconciliations
// ---------------------------------------------------------------------------

export class ListBankAccountsDto extends PageQueryDto {
  @IsOptional() @Transform(toBool) @IsBoolean()
  includeInactive?: boolean;
}

export class GetBankAccountQueryDto {
  @IsOptional() @Transform(toBool) @IsBoolean()
  reveal?: boolean;
}

export class CreateBankAccountDto {
  /** Existing postable cash GL account. Omit and set autoCreateGlAccount=true to create one automatically. */
  @IsOptional() @IsUUID()
  glAccountId?: string | null;

  @IsOptional() @IsBoolean()
  autoCreateGlAccount?: boolean;

  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  bankName!: string;

  /** 4-digit Sri Lanka LankaPay/SLIPS bank code (e.g. 7056). */
  @IsOptional() @IsString() @MaxLength(16)
  bankCode?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  branchName?: string | null;

  /** 3-digit Sri Lanka SLIPS branch code (e.g. 001). */
  @IsOptional() @IsString() @MaxLength(16)
  branchCode?: string | null;

  @IsOptional() @IsString() @MaxLength(16)
  swiftCode?: string | null;

  @IsOptional() @IsString() @MaxLength(200)
  accountHolderName?: string | null;

  @IsOptional() @IsIn(BANK_ACCOUNT_TYPES)
  accountType?: BankAccountType;

  @IsOptional() @IsString() @MaxLength(64)
  iban?: string | null;

  @IsString() @MinLength(4) @MaxLength(64)
  accountNumber!: string;

  @Matches(CURRENCY_RE)
  currency!: string;

  @IsOptional() @Matches(SIGNED_MONEY_RE)
  openingBalance?: string;

  @IsOptional() @Matches(DATE_RE)
  openingBalanceDate?: string | null;

  /** Optional equity/offset GL account to automatically post the opening balance journal entry. */
  @IsOptional() @IsUUID()
  openingOffsetAccountId?: string | null;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  overdraftLimit?: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;

  @IsOptional() @IsString() @MaxLength(500)
  address?: string | null;

  @IsOptional() @IsString() @MaxLength(64)
  contactPhone?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  contactEmail?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  relationshipManager?: string | null;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;
}

export class UpdateBankAccountDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  bankName?: string;

  @IsOptional() @IsString() @MaxLength(16)
  bankCode?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  branchName?: string | null;

  @IsOptional() @IsString() @MaxLength(16)
  branchCode?: string | null;

  @IsOptional() @IsString() @MaxLength(16)
  swiftCode?: string | null;

  @IsOptional() @IsString() @MaxLength(200)
  accountHolderName?: string | null;

  @IsOptional() @IsIn(BANK_ACCOUNT_TYPES)
  accountType?: BankAccountType;

  @IsOptional() @IsString() @MaxLength(64)
  iban?: string | null;

  @IsOptional() @Matches(SIGNED_MONEY_RE)
  openingBalance?: string;

  @IsOptional() @Matches(DATE_RE)
  openingBalanceDate?: string | null;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  overdraftLimit?: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;

  @IsOptional() @IsString() @MaxLength(500)
  address?: string | null;

  @IsOptional() @IsString() @MaxLength(64)
  contactPhone?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  contactEmail?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  relationshipManager?: string | null;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class StatementLineImportRowDto {
  @Matches(DATE_RE)
  lineDate!: string;

  @IsString() @MinLength(1) @MaxLength(300)
  description!: string;

  /** Signed amount: positive = money into the bank account (GL debit), negative = money out (GL credit). */
  @Matches(SIGNED_MONEY_RE)
  amount!: string;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string | null;

  /** Optional bank-assigned unique ID to disambiguate identical same-day transactions. */
  @IsOptional() @IsString() @MaxLength(120)
  externalId?: string;
}

export class ImportStatementLinesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => StatementLineImportRowDto)
  lines!: StatementLineImportRowDto[];
}

export class ListStatementLinesDto extends PageQueryDto {
  @IsOptional() @Transform(toBool) @IsBoolean()
  matched?: boolean;

  @IsOptional() @Matches(DATE_RE)
  from?: string;

  @IsOptional() @Matches(DATE_RE)
  to?: string;

  @IsOptional() @IsUUID()
  reconciliationId?: string;
}

export class MatchStatementLineDto {
  @IsUUID()
  journalLineId!: string;
}

export class CreateReconciliationDto {
  @Matches(DATE_RE)
  statementDate!: string;

  @Matches(SIGNED_MONEY_RE)
  statementBalance!: string;
}

export class ListReconciliationsDto extends PageQueryDto {
  @IsOptional() @IsIn(['draft', 'completed'])
  status?: 'draft' | 'completed';
}
