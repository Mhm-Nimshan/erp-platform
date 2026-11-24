import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DECIMAL_MONEY, PHONE_RE } from '../crm.shared';

const bool = ({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value);

export const CUSTOMER_TYPES = ['individual', 'business'] as const;
export const CUSTOMER_STATUSES = ['active', 'inactive', 'blocked', 'archived'] as const;
const MONEY_MSG = 'must be a decimal string with at most 2 decimals, e.g. "250000.00"';

export class CustomerAddressDto {
  @IsIn(['billing', 'shipping']) type!: 'billing' | 'shipping';
  @IsString() @MinLength(1) @MaxLength(200) line1!: string;
  @IsOptional() @IsString() @MaxLength(200) line2?: string;
  @IsString() @MinLength(1) @MaxLength(100) city!: string;
  @IsOptional() @IsString() @MaxLength(100) district?: string;
  @IsOptional() @IsString() @MaxLength(20) postalCode?: string;
  @IsOptional() @Matches(/^[A-Z]{2}$/, { message: 'country must be a 2-letter ISO code such as LK' }) country?: string;
}

export class CustomerContactDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(100) jobTitle?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @Matches(PHONE_RE, { message: 'phone must be a valid phone number' }) phone?: string;
  /** Make this the primary contact (the previous primary is demoted). The first contact is always primary. */
  @IsOptional() @IsBoolean() isPrimary?: boolean;
}

export class UpdateContactDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(100) jobTitle?: string | null;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string | null;
  @IsOptional() @Matches(PHONE_RE, { message: 'phone must be a valid phone number' }) phone?: string | null;
}

export class CreateCustomerDto {
  @IsIn(CUSTOMER_TYPES) type!: (typeof CUSTOMER_TYPES)[number];
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
  @IsOptional() @IsString() @MaxLength(200) legalName?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @Matches(PHONE_RE, { message: 'phone must be a valid phone number' }) phone?: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  /** Business registration number: unique per company. */
  @IsOptional() @IsString() @MinLength(1) @MaxLength(50) registrationNo?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(50) taxId?: string;
  @IsOptional() @Matches(/^\d{1,15}(\.\d{1,2})?$/, { message: `creditLimit ${MONEY_MSG}` }) creditLimit?: string;
  @IsOptional() @IsInt() @Min(0) @Max(3650) paymentTermsDays?: number;
  @IsOptional() @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter ISO code such as LKR' }) currency?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(2) @ValidateNested({ each: true }) @Type(() => CustomerAddressDto) addresses?: CustomerAddressDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => CustomerContactDto) contacts?: CustomerContactDto[];
}

export class UpdateCustomerDto {
  @IsInt() @Min(1) version!: number;
  @IsOptional() @IsIn(CUSTOMER_TYPES) type?: (typeof CUSTOMER_TYPES)[number];
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) name?: string;
  @IsOptional() @IsString() @MaxLength(200) legalName?: string | null;
  @IsOptional() @IsUUID() categoryId?: string | null;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string | null;
  @IsOptional() @Matches(PHONE_RE, { message: 'phone must be a valid phone number' }) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(200) website?: string | null;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(50) registrationNo?: string | null;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(50) taxId?: string | null;
  @IsOptional() @Matches(DECIMAL_MONEY, { message: `creditLimit ${MONEY_MSG}` }) creditLimit?: string;
  @IsOptional() @IsInt() @Min(0) @Max(3650) paymentTermsDays?: number;
  @IsOptional() @Matches(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter ISO code such as LKR' }) currency?: string | null;
  @IsOptional() @IsUUID() ownerId?: string | null;
  @IsOptional() @IsUUID() branchId?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;
}

export class CustomerStatusDto {
  @IsInt() @Min(1) version!: number;
  @IsIn(['active', 'inactive', 'blocked']) status!: 'active' | 'inactive' | 'blocked';
}

export class ArchiveCustomerDto {
  @IsInt() @Min(1) version!: number;
}

export class ListCustomersDto extends PageQueryDto {
  @IsOptional() @IsIn(CUSTOMER_STATUSES) status?: string;
  @IsOptional() @IsIn(CUSTOMER_TYPES) type?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() ownerId?: string;
  @IsOptional() @IsUUID() branchId?: string;
  /** Archived customers are hidden unless asked for (status=archived or includeArchived=true). */
  @IsOptional() @Transform(bool) @IsBoolean() includeArchived?: boolean;
}
