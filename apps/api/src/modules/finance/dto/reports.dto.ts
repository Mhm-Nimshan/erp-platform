import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsUUID, Matches } from 'class-validator';
import { DATE_RE } from '../finance.shared';

const toBool = ({ value }: { value: unknown }) => (value === true || value === 'true' ? true : value === false || value === 'false' ? false : value);

export class TrialBalanceQueryDto {
  @IsOptional() @Matches(DATE_RE)
  from?: string;

  @IsOptional() @Matches(DATE_RE)
  to?: string;

  @IsOptional() @Matches(DATE_RE)
  asOf?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  includeZero?: boolean;
}

export class GeneralLedgerQueryDto {
  @IsUUID()
  accountId!: string;

  @Matches(DATE_RE)
  from!: string;

  @Matches(DATE_RE)
  to!: string;
}

export class DateRangeReportQueryDto {
  @Matches(DATE_RE)
  from!: string;

  @Matches(DATE_RE)
  to!: string;
}

export class AsOfReportQueryDto {
  @IsOptional() @Matches(DATE_RE)
  asOf?: string;
}

export class AgeingQueryDto {
  @IsIn(['ar', 'ap'])
  ledger!: 'ar' | 'ap';

  @IsOptional() @Matches(DATE_RE)
  asOf?: string;

  @IsOptional() @IsUUID()
  partyId?: string;
}
