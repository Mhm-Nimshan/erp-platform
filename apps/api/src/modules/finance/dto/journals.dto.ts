import { Type } from 'class-transformer';
import {
  ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DATE_RE, DECIMAL_MONEY_RE } from '../finance.shared';

export class JournalLineDto {
  @IsUUID()
  accountId!: string;

  @Matches(DECIMAL_MONEY_RE)
  debit!: string;

  @Matches(DECIMAL_MONEY_RE)
  credit!: string;

  @IsOptional() @IsString() @MaxLength(300)
  memo?: string | null;

  @IsOptional() @IsUUID()
  branchId?: string | null;

  @IsOptional() @IsUUID()
  departmentId?: string | null;
}

export class CreateJournalDto {
  @Matches(DATE_RE)
  entryDate!: string;

  @IsString() @MinLength(1) @MaxLength(400)
  description!: string;

  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => JournalLineDto)
  lines!: JournalLineDto[];
}

export class UpdateJournalDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @Matches(DATE_RE)
  entryDate?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(400)
  description?: string;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => JournalLineDto)
  lines?: JournalLineDto[];
}

export class PostJournalDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;
}

export class ReverseJournalDto {
  @IsOptional() @Matches(DATE_RE)
  reversalDate?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(400)
  description?: string;
}

export class ListJournalsDto extends PageQueryDto {
  @IsOptional() @IsIn(['draft', 'posted', 'reversed'])
  status?: 'draft' | 'posted' | 'reversed';

  @IsOptional() @IsUUID()
  periodId?: string;

  @IsOptional() @IsUUID()
  accountId?: string;

  @IsOptional() @Matches(DATE_RE)
  from?: string;

  @IsOptional() @Matches(DATE_RE)
  to?: string;

  @IsOptional() @IsString() @MaxLength(80)
  sourceType?: string;
}
