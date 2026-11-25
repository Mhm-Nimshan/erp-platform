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
import { CURRENCY_RE, DATE_RE, DECIMAL_4, DECIMAL_6, PO_STATUSES, PoStatus } from '../procurement.shared';

export class PurchaseOrderLineDto {
  @IsUUID()
  variantId!: string;

  @IsOptional() @IsString() @MaxLength(300)
  description?: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qtyOrdered must be a positive decimal (up to 4 decimals)' })
  qtyOrdered!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'unitCost must be a non-negative decimal (up to 4 decimals)' })
  unitCost!: string;

  @IsOptional() @IsString() @Matches(DECIMAL_6, { message: 'taxRate must be a valid percentage (up to 6 decimals)' })
  taxRate?: string;
}

export class CreatePurchaseOrderDto {
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsUUID()
  supplierId?: string;

  @IsUUID()
  warehouseId!: string;

  @IsOptional() @IsUUID()
  requisitionId?: string;

  @IsOptional() @IsUUID()
  rfqId?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'orderDate must be YYYY-MM-DD' })
  orderDate?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'expectedDate must be YYYY-MM-DD' })
  expectedDate?: string;

  @IsOptional() @IsString() @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter uppercase ISO code' })
  currency?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  lines?: PurchaseOrderLineDto[];
}

export class UpdatePurchaseOrderDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'orderDate must be YYYY-MM-DD' })
  orderDate?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'expectedDate must be YYYY-MM-DD' })
  expectedDate?: string | null;

  @IsOptional() @IsString() @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter uppercase ISO code' })
  currency?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  lines?: PurchaseOrderLineDto[];
}

export class RevisePurchaseOrderDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'expectedDate must be YYYY-MM-DD' })
  expectedDate?: string | null;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  lines!: PurchaseOrderLineDto[];
}

export class PurchaseOrderActionDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

export class ListPurchaseOrdersDto extends PageQueryDto {
  @IsOptional() @IsIn(PO_STATUSES)
  status?: PoStatus;

  @IsOptional() @IsUUID()
  supplierId?: string;

  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsUUID()
  requisitionId?: string;
}
