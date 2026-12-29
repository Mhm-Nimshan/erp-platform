import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DECIMAL_4, DECIMAL_6, PRODUCT_TYPES, ProductType } from '../inventory.shared';

const toBool = ({ value }: { value: unknown }) => value === 'true' || value === true;

// ------------------------------------------------------------------ Categories

export class ListCategoriesDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  parentId?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  includeInactive?: boolean;
}

export class CreateCategoryDto {
  @IsString() @MinLength(1) @MaxLength(32)
  code!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsOptional() @IsUUID()
  parentId?: string;
}

export class UpdateCategoryDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(32)
  code?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  /** Pass null to move category to root level. */
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID()
  parentId?: string | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

// ------------------------------------------------------------------ Units & Conversions

export class ListUnitsDto extends PageQueryDto {
  @IsOptional() @Transform(toBool) @IsBoolean()
  includeInactive?: boolean;
}

export class CreateUnitDto {
  @IsString() @MinLength(1) @MaxLength(20)
  code!: string;

  @IsString() @MinLength(1) @MaxLength(80)
  name!: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(4)
  decimals?: number;
}

export class UpdateUnitDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(20)
  code?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  name?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(4)
  decimals?: number;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class CreateUnitConversionDto {
  @IsUUID()
  fromUnitId!: string;

  @IsUUID()
  toUnitId!: string;

  @IsString() @Matches(DECIMAL_6, { message: 'factor must be a positive decimal with up to 6 decimal places' })
  factor!: string;
}

// ------------------------------------------------------------------ Products

export class ListProductsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  categoryId?: string;

  @IsOptional() @IsIn(PRODUCT_TYPES)
  productType?: ProductType;

  @IsOptional() @Transform(toBool) @IsBoolean()
  includeInactive?: boolean;

  @IsOptional() @Transform(toBool) @IsBoolean()
  stockTrackedOnly?: boolean;
}

export class CreateProductDto {
  @IsString() @MinLength(1) @MaxLength(64)
  code!: string;

  @IsString() @MinLength(1) @MaxLength(200)
  name!: string;

  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;

  @IsOptional() @IsUUID()
  categoryId?: string;

  @IsUUID()
  unitId!: string;

  @IsOptional() @IsIn(PRODUCT_TYPES)
  productType?: ProductType;

  @IsOptional() @IsBoolean()
  isStockTracked?: boolean;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'costPrice must be a non-negative decimal (up to 4 decimals)' })
  costPrice?: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'sellingPrice must be a non-negative decimal (up to 4 decimals)' })
  sellingPrice?: string;

  /** Optional SKU override for the auto-created default variant (defaults to product code). */
  @IsOptional() @IsString() @MinLength(1) @MaxLength(64)
  defaultSku?: string;

  /** Optional primary barcode assigned to the default variant on creation. */
  @IsOptional() @IsString() @MinLength(1) @MaxLength(64)
  barcode?: string;
}

export class UpdateProductDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(64)
  code?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(200)
  name?: string;

  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(2000)
  description?: string | null;

  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID()
  categoryId?: string | null;

  @IsOptional() @IsUUID()
  unitId?: string;

  @IsOptional() @IsIn(PRODUCT_TYPES)
  productType?: ProductType;

  @IsOptional() @IsBoolean()
  isStockTracked?: boolean;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'costPrice must be a non-negative decimal (up to 4 decimals)' })
  costPrice?: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'sellingPrice must be a non-negative decimal (up to 4 decimals)' })
  sellingPrice?: string;

  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MinLength(1) @MaxLength(64)
  barcode?: string | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

// ------------------------------------------------------------------ Variants & Barcodes

export class CreateVariantDto {
  @IsString() @MinLength(1) @MaxLength(64)
  sku!: string;

  @IsString() @MinLength(1) @MaxLength(200)
  name!: string;

  @IsOptional() @IsObject()
  attributes?: Record<string, string | number | boolean>;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'costPrice must be a non-negative decimal (up to 4 decimals)' })
  costPrice?: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'sellingPrice must be a non-negative decimal (up to 4 decimals)' })
  sellingPrice?: string;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(64)
  barcode?: string;
}

export class UpdateVariantDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(200)
  name?: string;

  @IsOptional() @IsObject()
  attributes?: Record<string, string | number | boolean>;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'costPrice must be a non-negative decimal (up to 4 decimals)' })
  costPrice?: string | null;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'sellingPrice must be a non-negative decimal (up to 4 decimals)' })
  sellingPrice?: string | null;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

export class CreateBarcodeDto {
  @IsString() @MinLength(1) @MaxLength(64)
  code!: string;

  @IsOptional() @IsBoolean()
  isPrimary?: boolean;
}
