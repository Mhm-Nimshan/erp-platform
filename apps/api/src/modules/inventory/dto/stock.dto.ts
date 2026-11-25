import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import {
  ALL_MOVEMENTS,
  DECIMAL_4,
  INBOUND_MOVEMENTS,
  InboundMovementType,
  MovementType,
  OUTBOUND_MOVEMENTS,
  OutboundMovementType,
  RESERVATION_STATUSES,
} from '../inventory.shared';

export class ReceiveStockDto {
  @IsUUID()
  variantId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsOptional() @IsUUID()
  locationId?: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'unitCost must be a non-negative decimal (up to 4 decimals)' })
  unitCost!: string;

  @IsOptional() @IsIn(INBOUND_MOVEMENTS)
  movementType?: InboundMovementType;

  @IsString() @MinLength(1) @MaxLength(64)
  refType!: string;

  @IsString() @MinLength(1) @MaxLength(100)
  refId!: string;

  @IsOptional() @IsString() @MaxLength(64)
  refNo?: string;

  @IsOptional() @IsString() @MaxLength(100)
  lineRef?: string;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

export class IssueStockDto {
  @IsUUID()
  variantId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsOptional() @IsUUID()
  locationId?: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;

  @IsOptional() @IsIn(OUTBOUND_MOVEMENTS)
  movementType?: OutboundMovementType;

  @IsString() @MinLength(1) @MaxLength(64)
  refType!: string;

  @IsString() @MinLength(1) @MaxLength(100)
  refId!: string;

  @IsOptional() @IsString() @MaxLength(64)
  refNo?: string;

  @IsOptional() @IsString() @MaxLength(100)
  lineRef?: string;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

export class ReserveStockDto {
  @IsUUID()
  variantId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;

  @IsString() @MinLength(1) @MaxLength(64)
  refType!: string;

  @IsString() @MinLength(1) @MaxLength(100)
  refId!: string;
}

export class ReleaseReservationDto {
  /** Optional partial release quantity; omit to release all remaining open quantity. */
  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty?: string;
}

export class ConsumeReservationDto {
  /** Optional partial consume quantity; omit to consume all remaining open quantity. */
  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty?: string;

  @IsOptional() @IsUUID()
  locationId?: string;

  @IsOptional() @IsString() @MaxLength(64)
  refNo?: string;

  @IsOptional() @IsString() @MaxLength(100)
  lineRef?: string;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}

export class ListBalancesDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  productId?: string;

  @IsOptional() @IsUUID()
  variantId?: string;
}

export class ListLedgerDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  variantId?: string;

  @IsOptional() @IsIn(ALL_MOVEMENTS)
  movementType?: MovementType;

  @IsOptional() @IsString() @MaxLength(64)
  refType?: string;

  @IsOptional() @IsString() @MaxLength(100)
  refId?: string;
}

export class ListReservationsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  variantId?: string;

  @IsOptional() @IsIn(RESERVATION_STATUSES)
  status?: (typeof RESERVATION_STATUSES)[number];
}

// ------------------------------------------------------------------ Reorder Levels & Reports

export class ListReorderLevelsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  variantId?: string;
}

export class CreateReorderLevelDto {
  @IsUUID()
  variantId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'reorderLevel must be a non-negative decimal (up to 4 decimals)' })
  reorderLevel!: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'reorderQty must be a non-negative decimal (up to 4 decimals)' })
  reorderQty?: string;
}

export class UpdateReorderLevelDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'reorderLevel must be a non-negative decimal (up to 4 decimals)' })
  reorderLevel?: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'reorderQty must be a non-negative decimal (up to 4 decimals)' })
  reorderQty?: string;
}

export class ValuationReportDto {
  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  categoryId?: string;
}

export class LowStockReportDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  warehouseId?: string;
}
