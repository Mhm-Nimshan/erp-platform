import { Type } from 'class-transformer';
import {
  ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DATE_RE, DECIMAL_MONEY_RE } from '../finance.shared';

export class SubledgerDocLineDto {
  @IsUUID()
  accountId!: string;

  @Matches(DECIMAL_MONEY_RE)
  amount!: string;

  @IsOptional() @IsString() @MaxLength(40)
  taxCode?: string;

  @IsOptional() @IsString() @MaxLength(300)
  memo?: string | null;

  @IsOptional() @IsUUID()
  branchId?: string | null;

  @IsOptional() @IsUUID()
  departmentId?: string | null;
}

export class CreateSubledgerDocDto {
  @IsIn(['ar', 'ap'])
  ledger!: 'ar' | 'ap';

  @IsIn(['invoice', 'credit_note', 'bill', 'debit_note'])
  kind!: 'invoice' | 'credit_note' | 'bill' | 'debit_note';

  /** Optional explicit doc number (e.g. supplier bill number); auto-allocated from sequence if omitted. */
  @IsOptional() @IsString() @MinLength(1) @MaxLength(60)
  docNo?: string;

  @IsUUID()
  partyId!: string;

  @IsString() @MinLength(1) @MaxLength(160)
  partyName!: string;

  @Matches(DATE_RE)
  docDate!: string;

  @Matches(DATE_RE)
  dueDate!: string;

  /** AR or AP control GL account (active, postable). */
  @IsUUID()
  controlAccountId!: string;

  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => SubledgerDocLineDto)
  lines!: SubledgerDocLineDto[];

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string | null;

  @IsOptional() @IsString() @MaxLength(400)
  description?: string | null;
}

export class ListSubledgerDocsDto extends PageQueryDto {
  @IsOptional() @IsIn(['ar', 'ap'])
  ledger?: 'ar' | 'ap';

  @IsOptional() @IsIn(['invoice', 'credit_note', 'bill', 'debit_note'])
  kind?: 'invoice' | 'credit_note' | 'bill' | 'debit_note';

  @IsOptional() @IsUUID()
  partyId?: string;

  @IsOptional() @IsIn(['open', 'partial', 'settled', 'void'])
  status?: 'open' | 'partial' | 'settled' | 'void';

  @IsOptional() @Matches(DATE_RE)
  from?: string;

  @IsOptional() @Matches(DATE_RE)
  to?: string;
}

export class VoidDocDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @Matches(DATE_RE)
  reversalDate?: string;

  @IsOptional() @IsString() @MaxLength(300)
  reason?: string;
}

export class InlineAllocationDto {
  @IsUUID()
  toDocId!: string;

  @Matches(DECIMAL_MONEY_RE)
  amount!: string;
}

export const CHEQUE_STATUSES = ['pending', 'deposited', 'cleared', 'bounced', 'cancelled', 'endorsed'] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

export class CreatePaymentDto {
  @IsIn(['receipt', 'payment'])
  direction!: 'receipt' | 'payment';

  @IsUUID()
  partyId!: string;

  @IsString() @MinLength(1) @MaxLength(160)
  partyName!: string;

  @Matches(DATE_RE)
  paymentDate!: string;

  @Matches(DECIMAL_MONEY_RE)
  amount!: string;

  @IsString() @MinLength(1) @MaxLength(40)
  method!: string;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string | null;

  @IsOptional() @IsUUID()
  bankAccountId?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  bankName?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  bankBranch?: string | null;

  @IsOptional() @IsString() @MaxLength(60)
  chequeNo?: string | null;

  @IsOptional() @Matches(DATE_RE)
  chequeDate?: string | null;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus | null;

  @IsUUID()
  cashAccountId!: string;

  /** AR or AP control GL account to offset the cash entry. */
  @IsUUID()
  controlAccountId!: string;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => InlineAllocationDto)
  allocations?: InlineAllocationDto[];
}

export class UpdatePaymentDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @Matches(DATE_RE)
  paymentDate?: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  amount?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(40)
  method?: string;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string | null;

  @IsOptional() @IsUUID()
  bankAccountId?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  bankName?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  bankBranch?: string | null;

  @IsOptional() @IsString() @MaxLength(60)
  chequeNo?: string | null;

  @IsOptional() @Matches(DATE_RE)
  chequeDate?: string | null;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus | null;
}

export class ListPaymentsDto extends PageQueryDto {
  @IsOptional() @IsIn(['receipt', 'payment'])
  direction?: 'receipt' | 'payment';

  @IsOptional() @IsUUID()
  partyId?: string;

  @IsOptional() @IsIn(['posted', 'void'])
  status?: 'posted' | 'void';

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus;

  @IsOptional() @Matches(DATE_RE)
  from?: string;

  @IsOptional() @Matches(DATE_RE)
  to?: string;
}

export class CreateAllocationDto {
  @IsOptional() @IsUUID()
  paymentId?: string;

  @IsOptional() @IsUUID()
  fromDocId?: string;

  @IsUUID()
  toDocId!: string;

  @Matches(DECIMAL_MONEY_RE)
  amount!: string;
}

export class ListAllocationsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  paymentId?: string;

  @IsOptional() @IsUUID()
  fromDocId?: string;

  @IsOptional() @IsUUID()
  toDocId?: string;
}
