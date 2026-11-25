import { Type } from 'class-transformer';
import {
  ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DATE_RE } from '../finance.shared';

export class CustomPeriodInputDto {
  @IsInt() @Min(1)
  number!: number;

  @IsString() @MinLength(1) @MaxLength(80)
  name!: string;

  @Matches(DATE_RE)
  startDate!: string;

  @Matches(DATE_RE)
  endDate!: string;
}

export class CreateFiscalYearDto {
  @IsString() @MinLength(1) @MaxLength(80)
  name!: string;

  @Matches(DATE_RE)
  startDate!: string;

  @Matches(DATE_RE)
  endDate!: string;

  /** Optional explicit periods; when omitted, monthly periods covering [startDate, endDate] are generated. */
  @IsOptional() @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => CustomPeriodInputDto)
  periods?: CustomPeriodInputDto[];
}

export class ListFiscalYearsDto extends PageQueryDto {}

export class ListFiscalPeriodsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  fiscalYearId?: string;

  @IsOptional() @IsIn(['open', 'closed'])
  status?: 'open' | 'closed';
}

export class TransitionFiscalPeriodDto {
  @IsInt() @Min(1)
  version!: number;
}
