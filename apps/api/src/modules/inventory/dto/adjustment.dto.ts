import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import { ADJUSTMENT_REASONS, ADJUSTMENT_STATUSES, AdjustmentReason, DECIMAL_4, SIGNED_DECIMAL_4 } from '../inventory.shared';

export class AdjustmentLineDto {
  @IsUUID()
  variantId!: string;

  @IsString() @Matches(SIGNED_DECIMAL_4, { message: 'qtyChange must be a non-zero signed decimal (up to 4 decimals)' })
  qtyChange!: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'unitCost must be a non-negative decimal (up to 4 decimals)' })
  unitCost?: string;
}

export class CreateAdjustmentDto {
  @IsUUID()
  warehouseId!: string;

  @IsIn(ADJUSTMENT_REASONS)
  reason!: AdjustmentReason;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AdjustmentLineDto)
  lines!: AdjustmentLineDto[];
}

export class UpdateAdjustmentDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsIn(ADJUSTMENT_REASONS)
  reason?: AdjustmentReason;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string | null;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AdjustmentLineDto)
  lines?: AdjustmentLineDto[];
}

export class AdjustmentActionDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

export class ListAdjustmentsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsIn(ADJUSTMENT_STATUSES)
  status?: (typeof ADJUSTMENT_STATUSES)[number];

  @IsOptional() @IsIn(ADJUSTMENT_REASONS)
  reason?: AdjustmentReason;
}
