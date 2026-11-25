import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';

export const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'revenue', 'expense'] as const;
export const NORMAL_BALANCES = ['debit', 'credit'] as const;
export const CASH_FLOW_SECTIONS = ['operating', 'investing', 'financing'] as const;

const toBool = ({ value }: { value: unknown }) => (value === true || value === 'true' ? true : value === false || value === 'false' ? false : value);

export class ListCategoriesDto extends PageQueryDto {}

export class CreateAccountCategoryDto {
  @IsString() @MinLength(1) @MaxLength(40) @Matches(/^[A-Za-z0-9._-]+$/)
  code!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsOptional() @IsIn(CASH_FLOW_SECTIONS)
  cashFlowSection?: 'operating' | 'investing' | 'financing' | null;
}

export class UpdateAccountCategoryDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsIn(CASH_FLOW_SECTIONS)
  cashFlowSection?: 'operating' | 'investing' | 'financing' | null;
}

export class ListAccountsDto extends PageQueryDto {
  @IsOptional() @IsIn(ACCOUNT_TYPES)
  type?: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

  @IsOptional() @IsUUID()
  categoryId?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  isPostable?: boolean;

  @IsOptional() @Transform(toBool) @IsBoolean()
  isCash?: boolean;

  @IsOptional() @Transform(toBool) @IsBoolean()
  includeInactive?: boolean;
}

export class CreateGlAccountDto {
  @IsString() @MinLength(1) @MaxLength(40) @Matches(/^[A-Za-z0-9._-]+$/)
  code!: string;

  @IsString() @MinLength(1) @MaxLength(160)
  name!: string;

  @IsIn(ACCOUNT_TYPES)
  type!: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

  @IsOptional() @IsUUID()
  categoryId?: string | null;

  @IsOptional() @IsUUID()
  parentId?: string | null;

  @IsOptional() @IsBoolean()
  isPostable?: boolean;

  @IsOptional() @IsIn(NORMAL_BALANCES)
  normalBalance?: 'debit' | 'credit';

  @IsOptional() @IsBoolean()
  isCash?: boolean;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string | null;
}

export class UpdateGlAccountDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(160)
  name?: string;

  @IsOptional() @IsUUID()
  categoryId?: string | null;

  @IsOptional() @IsUUID()
  parentId?: string | null;

  @IsOptional() @IsBoolean()
  isPostable?: boolean;

  @IsOptional() @IsBoolean()
  isCash?: boolean;

  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string | null;
}
