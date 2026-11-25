import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

const toBool = ({ value }: { value: unknown }) => (value === true || value === 'true' ? true : value === false || value === 'false' ? false : value);

export class PostingRuleLineDto {
  @IsIn(['debit', 'credit'])
  side!: 'debit' | 'credit';

  @IsOptional() @IsUUID()
  accountId?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(40)
  accountCode?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  accountField?: string;

  @IsString() @MinLength(1) @MaxLength(80)
  amountField!: string;

  @IsOptional() @IsString() @MaxLength(200)
  memo?: string;

  @IsOptional() @IsBoolean()
  optional?: boolean;

  @IsOptional() @IsString() @MaxLength(80)
  branchField?: string;

  @IsOptional() @IsString() @MaxLength(80)
  departmentField?: string;
}

export class PostingRuleMappingDto {
  @IsOptional() @IsString() @MaxLength(80)
  dateField?: string;

  @IsOptional() @IsString() @MaxLength(80)
  sourceIdField?: string;

  @IsOptional() @IsString() @MaxLength(300)
  description?: string;

  @IsArray() @ArrayMinSize(2) @ValidateNested({ each: true }) @Type(() => PostingRuleLineDto)
  lines!: PostingRuleLineDto[];
}

export class CreatePostingRuleDto {
  @IsString() @MinLength(1) @MaxLength(100)
  eventType!: string;

  @IsString() @MinLength(1) @MaxLength(160)
  name!: string;

  @ValidateNested() @Type(() => PostingRuleMappingDto)
  mapping!: PostingRuleMappingDto;

  @IsOptional() @IsBoolean()
  activate?: boolean;
}

export class ListPostingRulesDto extends PageQueryDto {
  @IsOptional() @IsString() @MaxLength(100)
  eventType?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  activeOnly?: boolean;
}

export class ListPostingFailuresDto extends PageQueryDto {
  @IsOptional() @IsIn(['open', 'resolved'])
  status?: 'open' | 'resolved';

  @IsOptional() @IsString() @MaxLength(100)
  eventType?: string;
}
