import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { CURRENCY_RE, DATE_RE, SIGNED_DECIMAL_4, SUPPLIER_STATUSES, SupplierStatus } from '../procurement.shared';

export class CreateSupplierContactDto {
  @IsString() @IsNotEmpty() @MaxLength(150)
  name!: string;

  @IsOptional() @IsString() @MaxLength(100)
  role?: string;

  @IsOptional() @IsEmail() @MaxLength(200)
  email?: string;

  @IsOptional() @IsString() @MaxLength(50)
  phone?: string;

  @IsOptional() @IsBoolean()
  isPrimary?: boolean;
}

export class UpdateSupplierContactDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(150)
  name?: string;

  @IsOptional() @IsString() @MaxLength(100)
  role?: string | null;

  @IsOptional() @IsEmail() @MaxLength(200)
  email?: string | null;

  @IsOptional() @IsString() @MaxLength(50)
  phone?: string | null;

  @IsOptional() @IsBoolean()
  isPrimary?: boolean;
}

export class CreateSupplierDto {
  @IsString() @IsNotEmpty() @MaxLength(200)
  name!: string;

  @IsOptional() @IsString() @MaxLength(100)
  category?: string;

  @IsOptional() @IsString() @MaxLength(100)
  registrationNo?: string;

  @IsOptional() @IsString() @MaxLength(100)
  taxId?: string;

  @IsOptional() @IsEmail() @MaxLength(200)
  email?: string;

  @IsOptional() @IsString() @MaxLength(50)
  phone?: string;

  @IsOptional() @IsString() @MaxLength(500)
  address?: string;

  @IsOptional() @IsInt() @Min(0) @Max(365)
  paymentTermDays?: number;

  @IsString() @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter uppercase ISO code' })
  currency!: string;

  @IsOptional() @Matches(SIGNED_DECIMAL_4, { message: 'openingBalance must be a valid decimal with up to 4 decimal places' })
  openingBalance?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'openingBalanceDate must be in YYYY-MM-DD format' })
  openingBalanceDate?: string | null;

  @IsOptional() @IsArray() @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CreateSupplierContactDto)
  contacts?: CreateSupplierContactDto[];
}

export class UpdateSupplierDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200)
  name?: string;

  @IsOptional() @IsString() @MaxLength(100)
  category?: string | null;

  @IsOptional() @IsString() @MaxLength(100)
  registrationNo?: string | null;

  @IsOptional() @IsString() @MaxLength(100)
  taxId?: string | null;

  @IsOptional() @IsEmail() @MaxLength(200)
  email?: string | null;

  @IsOptional() @IsString() @MaxLength(50)
  phone?: string | null;

  @IsOptional() @IsString() @MaxLength(500)
  address?: string | null;

  @IsOptional() @IsInt() @Min(0) @Max(365)
  paymentTermDays?: number;

  @IsOptional() @IsString() @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter uppercase ISO code' })
  currency?: string;

  @IsOptional() @Matches(SIGNED_DECIMAL_4, { message: 'openingBalance must be a valid decimal with up to 4 decimal places' })
  openingBalance?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'openingBalanceDate must be in YYYY-MM-DD format' })
  openingBalanceDate?: string | null;

  @IsOptional() @IsIn(SUPPLIER_STATUSES)
  status?: SupplierStatus;
}

export class ListSuppliersDto extends PageQueryDto {
  @IsOptional() @IsIn(SUPPLIER_STATUSES)
  status?: SupplierStatus;

  @IsOptional() @IsString() @MaxLength(100)
  category?: string;
}
