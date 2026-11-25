import { Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DATE_RE, DECIMAL_MONEY, PHONE_RE } from '../crm.shared';

export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'unqualified', 'converted'] as const;
const MONEY_MSG = 'must be a decimal string with at most 2 decimals, e.g. "1250.00"';
const PHONE_MSG = 'phone must be a valid phone number';
const COUNTRY = /^[A-Z]{2}$/;

export class CreateLeadDto {
  @IsString() @MinLength(1) @MaxLength(80) firstName!: string;
  @IsString() @MinLength(1) @MaxLength(80) lastName!: string;
  @IsOptional() @IsString() @MaxLength(150) companyName?: string;
  @IsOptional() @IsString() @MaxLength(100) jobTitle?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @Matches(PHONE_RE, { message: PHONE_MSG }) phone?: string;
  @IsOptional() @IsUUID() sourceId?: string;
  @IsOptional() @IsUUID() campaignId?: string;
  @IsOptional() @IsString() @MaxLength(100) industry?: string;
  @IsOptional() @IsString() @MaxLength(100) city?: string;
  @IsOptional() @Matches(COUNTRY, { message: 'country must be a 2-letter ISO code such as LK' }) country?: string;
  @IsOptional() @Matches(DECIMAL_MONEY, { message: `estimatedValue ${MONEY_MSG}` }) estimatedValue?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  /** Explicit override: create the lead although it looks like an existing lead or customer. */
  @IsOptional() @IsBoolean() allowDuplicate?: boolean;
}

export class UpdateLeadDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) lastName?: string;
  @IsOptional() @IsString() @MaxLength(150) companyName?: string | null;
  @IsOptional() @IsString() @MaxLength(100) jobTitle?: string | null;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string | null;
  @IsOptional() @Matches(PHONE_RE, { message: PHONE_MSG }) phone?: string | null;
  @IsOptional() @IsUUID() sourceId?: string | null;
  @IsOptional() @IsString() @MaxLength(100) industry?: string | null;
  @IsOptional() @IsString() @MaxLength(100) city?: string | null;
  @IsOptional() @Matches(COUNTRY, { message: 'country must be a 2-letter ISO code such as LK' }) country?: string | null;
  @IsOptional() @Matches(DECIMAL_MONEY, { message: `estimatedValue ${MONEY_MSG}` }) estimatedValue?: string | null;
  @IsOptional() @IsUUID() ownerId?: string | null;
  @IsOptional() @IsUUID() branchId?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;
  @IsOptional() @IsBoolean() allowDuplicate?: boolean;
}

export class LeadStatusDto {
  @IsInt() @Min(1) version!: number;
  @IsIn(['new', 'contacted', 'qualified', 'unqualified']) status!: 'new' | 'contacted' | 'qualified' | 'unqualified';
  /** Required when marking a lead unqualified. */
  @IsOptional() @IsString() @MinLength(2) @MaxLength(500) reason?: string;
}

export class DuplicateCheckDto {
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @Matches(PHONE_RE, { message: PHONE_MSG }) phone?: string;
  @IsOptional() @IsString() @MaxLength(80) firstName?: string;
  @IsOptional() @IsString() @MaxLength(80) lastName?: string;
  @IsOptional() @IsString() @MaxLength(150) companyName?: string;
  /** When editing an existing lead, exclude it from the candidates. */
  @IsOptional() @IsUUID() excludeLeadId?: string;
}

export class ConvertOpportunityDto {
  @IsString() @MinLength(1) @MaxLength(150) name!: string;
  @IsOptional() @IsUUID() pipelineId?: string;
  @IsOptional() @IsUUID() stageId?: string;
  @Matches(DECIMAL_MONEY, { message: `value ${MONEY_MSG}` }) value!: string;
  @IsOptional() @Matches(DATE_RE, { message: 'expectedCloseDate must be a date in YYYY-MM-DD format' }) expectedCloseDate?: string;
}

export class ConvertCustomerDto {
  /** Default: "business" when the lead has a company name, otherwise "individual". */
  @IsOptional() @IsIn(['individual', 'business']) type?: 'individual' | 'business';
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) name?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsString() @MaxLength(50) registrationNo?: string;
  @IsOptional() @IsString() @MaxLength(50) taxId?: string;
  @IsOptional() @Matches(DECIMAL_MONEY, { message: `creditLimit ${MONEY_MSG}` }) creditLimit?: string;
  @IsOptional() @IsInt() @Min(0) @Max(3650) paymentTermsDays?: number;
}

export class ConvertLeadDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @ValidateNested() @Type(() => ConvertCustomerDto) customer?: ConvertCustomerDto;
  @IsOptional() @ValidateNested() @Type(() => ConvertOpportunityDto) opportunity?: ConvertOpportunityDto;
  /** Override the duplicate check against existing customers. */
  @IsOptional() @IsBoolean() allowDuplicate?: boolean;
}

export class ListLeadsDto extends PageQueryDto {
  @IsOptional() @IsIn(LEAD_STATUSES) status?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsUUID() sourceId?: string;
  @IsOptional() @IsUUID() campaignId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000) minScore?: number;
}
