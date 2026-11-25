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
import { DECIMAL_4, TRANSFER_STATUSES } from '../inventory.shared';

export class TransferLineDto {
  @IsUUID()
  variantId!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;
}

export class CreateTransferDto {
  @IsUUID()
  fromWarehouseId!: string;

  @IsUUID()
  toWarehouseId!: string;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => TransferLineDto)
  lines!: TransferLineDto[];
}

export class UpdateTransferDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string | null;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => TransferLineDto)
  lines?: TransferLineDto[];
}

export class TransferActionDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;
}

export class ListTransfersDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  fromWarehouseId?: string;

  @IsOptional() @IsUUID()
  toWarehouseId?: string;

  @IsOptional() @IsIn(TRANSFER_STATUSES)
  status?: (typeof TRANSFER_STATUSES)[number];
}
