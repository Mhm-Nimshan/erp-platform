import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { DATE_RE, DECIMAL_4, DECIMAL_6 } from '../manufacturing.shared';

export const VALUATION_METHODS = ['fifo', 'weighted_avg'] as const;
export type ValuationMethod = (typeof VALUATION_METHODS)[number];

export const CONVERSION_STATUSES = ['draft', 'posted', 'cancelled'] as const;
export type ConversionStatus = (typeof CONVERSION_STATUSES)[number];

export const CONVERSION_LINE_DIRECTIONS = ['input', 'output', 'wastage'] as const;
export type ConversionLineDirection = (typeof CONVERSION_LINE_DIRECTIONS)[number];

export const DECIMAL_FACTOR = /^\d{1,12}(\.\d{1,6})?$/;

// ------------------------------------------------------------------ Material Groups

export class MaterialGroupMemberInputDto {
  @ApiProperty()
  @IsUUID()
  variantId!: string;

  @ApiPropertyOptional({ default: '1', description: '1 member variant unit = conversionFactor * group base unit' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_FACTOR, { message: 'conversionFactor must be a positive decimal (up to 6 decimal places)' })
  conversionFactor?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CreateMaterialGroupDto {
  @ApiProperty({ example: 'TIMBER-2X2' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  code!: string;

  @ApiProperty({ example: 'Timber 2 × 2' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional({ example: 'Hardwood Framing Timber' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  subcategoryName?: string;

  @ApiPropertyOptional({ example: { width: 2, height: 2, length: 12, unit: 'inch' } })
  @IsOptional()
  @IsObject()
  dimensionsJson?: Record<string, unknown>;

  @ApiProperty()
  @IsUUID()
  baseUnitId!: string;

  @ApiPropertyOptional({ enum: VALUATION_METHODS, default: 'fifo' })
  @IsOptional()
  @IsIn(VALUATION_METHODS)
  valuationMethod?: ValuationMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  mergeRuleJson?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiPropertyOptional({ type: [MaterialGroupMemberInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MaterialGroupMemberInputDto)
  members?: MaterialGroupMemberInputDto[];
}

export class UpdateMaterialGroupDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  subcategoryName?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  dimensionsJson?: Record<string, unknown> | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  baseUnitId?: string;

  @ApiPropertyOptional({ enum: VALUATION_METHODS })
  @IsOptional()
  @IsIn(VALUATION_METHODS)
  valuationMethod?: ValuationMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  mergeRuleJson?: Record<string, unknown> | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiProperty({ description: 'Optimistic concurrency version' })
  @IsInt()
  @Min(1)
  version!: number;
}

export class ListMaterialGroupsDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['true', 'false'])
  isActive?: 'true' | 'false';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

export class AddMaterialGroupMemberDto extends MaterialGroupMemberInputDto {}

export class UpdateMaterialGroupMemberDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_FACTOR, { message: 'conversionFactor must be a positive decimal (up to 6 decimal places)' })
  conversionFactor?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;
}

// ------------------------------------------------------------------ Conversion Rules

export class CreateConversionRuleDto {
  @ApiProperty({ example: 'CONV-T4X2-TO-2X2' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  code!: string;

  @ApiProperty({ example: 'Resaw Timber 4×2 into Timber 2×2' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  sourceGroupId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  sourceVariantId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  targetGroupId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  targetVariantId?: string;

  @ApiProperty({ example: '2.000000', description: 'Expected output units per 1 input unit' })
  @IsString()
  @Matches(DECIMAL_FACTOR, { message: 'yieldFactor must be a positive decimal (up to 6 decimal places)' })
  yieldFactor!: string;

  @ApiPropertyOptional({ example: '10', default: '10' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_6, { message: 'maxWastagePct must be a decimal percentage' })
  maxWastagePct?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class UpdateConversionRuleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_FACTOR)
  yieldFactor?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_6)
  maxWastagePct?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @ApiProperty()
  @IsInt()
  @Min(1)
  version!: number;
}

export class ListConversionRulesDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['true', 'false'])
  isActive?: 'true' | 'false';
}

// ------------------------------------------------------------------ Physical Material Conversions

export class MaterialConversionLineInputDto {
  @ApiProperty({ enum: CONVERSION_LINE_DIRECTIONS })
  @IsIn(CONVERSION_LINE_DIRECTIONS)
  direction!: ConversionLineDirection;

  @ApiProperty()
  @IsUUID()
  variantId!: string;

  @ApiProperty({ example: '10.0000' })
  @IsString()
  @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimal places)' })
  qty!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class CreateMaterialConversionDto {
  @ApiProperty()
  @IsUUID()
  warehouseId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ruleId?: string;

  @ApiPropertyOptional({ example: '2026-12-29' })
  @IsOptional()
  @IsString()
  @Matches(DATE_RE, { message: 'conversionDate must be YYYY-MM-DD' })
  conversionDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiProperty({ type: [MaterialConversionLineInputDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => MaterialConversionLineInputDto)
  lines!: MaterialConversionLineInputDto[];
}

export class ListMaterialConversionsDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ enum: CONVERSION_STATUSES })
  @IsOptional()
  @IsIn(CONVERSION_STATUSES)
  status?: ConversionStatus;
}

// ------------------------------------------------------------------ FIFO Layers

export class ListFifoLayersDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  variantId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['open', 'depleted', 'closed'])
  status?: 'open' | 'depleted' | 'closed';
}
