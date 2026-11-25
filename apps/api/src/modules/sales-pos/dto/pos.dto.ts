import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsInt,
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
import {
  CURRENCY_RE,
  DECIMAL_MONEY_RE,
  DECIMAL_QTY_RE,
  DECIMAL_RATE_RE,
  POS_CASH_MOVEMENT_KINDS,
  POS_PAYMENT_METHODS,
  POS_RECEIPT_FORMATS,
  POS_REFUND_STATUSES,
  POS_SALE_STATUSES,
  POS_SHIFT_STATUSES,
  POS_SYNC_STATUSES,
} from '../sales-pos.shared';

const toBool = ({ value }: { value: unknown }) => value === true || value === 'true';

// ------------------------------------------------------------------ Registers

export class ListRegistersDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @Transform(toBool) @IsBoolean()
  includeInactive?: boolean;
}

export class CreateRegisterDto {
  @IsUUID()
  branchId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsString() @MinLength(1) @MaxLength(40)
  code!: string;

  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;
}

export class UpdateRegisterDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}

// ------------------------------------------------------------------ Receipt Templates

export class ListReceiptTemplatesDto extends PageQueryDto {}

export class CreateReceiptTemplateDto {
  @IsString() @MinLength(1) @MaxLength(120)
  name!: string;

  @IsOptional() @IsIn(POS_RECEIPT_FORMATS)
  format?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  headerText?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  footerText?: string;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}

export class UpdateReceiptTemplateDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @MinLength(1) @MaxLength(120)
  name?: string;

  @IsOptional() @IsIn(POS_RECEIPT_FORMATS)
  format?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  headerText?: string | null;

  @IsOptional() @IsString() @MaxLength(2000)
  footerText?: string | null;

  @IsOptional() @IsBoolean()
  isDefault?: boolean;
}

// ------------------------------------------------------------------ Shifts & Cash Movements

export class ListShiftsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  registerId?: string;

  @IsOptional() @IsIn(POS_SHIFT_STATUSES)
  status?: string;

  @IsOptional() @IsUUID()
  cashierId?: string;
}

export class OpenShiftDto {
  @IsUUID()
  registerId!: string;

  @Matches(DECIMAL_MONEY_RE, { message: 'openingFloat must be a non-negative decimal string' })
  openingFloat!: string;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;
}

export class CashMovementDto {
  @IsIn(POS_CASH_MOVEMENT_KINDS)
  kind!: 'cash_in' | 'cash_out';

  @Matches(DECIMAL_MONEY_RE, { message: 'amount must be a positive decimal string' })
  amount!: string;

  @IsString() @MinLength(2) @MaxLength(500)
  reason!: string;
}

export class CloseShiftDto {
  @Matches(DECIMAL_MONEY_RE, { message: 'actualCash must be a non-negative decimal string' })
  actualCash!: string;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  version?: number;
}

export class ReconcileShiftDto {
  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  version?: number;
}

// ------------------------------------------------------------------ POS Sales & Payments

export class PosSaleLineDto {
  @IsUUID()
  variantId!: string;

  @Matches(DECIMAL_QTY_RE, { message: 'qty must be a positive decimal string' })
  qty!: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE, { message: 'unitPrice must be a non-negative decimal string' })
  unitPrice?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE, { message: 'discountPercent must be a non-negative decimal string' })
  discountPercent?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE, { message: 'taxRate must be a non-negative decimal string' })
  taxRate?: string;
}

export class PosPaymentDto {
  @IsIn(POS_PAYMENT_METHODS)
  method!: 'cash' | 'card' | 'bank_transfer' | 'digital';

  @Matches(DECIMAL_MONEY_RE, { message: 'amount must be a positive decimal string' })
  amount!: string;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string;
}

export class ListPosSalesDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  shiftId?: string;

  @IsOptional() @IsUUID()
  customerId?: string;

  @IsOptional() @IsIn(POS_SALE_STATUSES)
  status?: string;

  @IsOptional() @IsIn(POS_SYNC_STATUSES)
  syncStatus?: string;
}

export class CreatePosSaleDto {
  @IsUUID()
  shiftId!: string;

  @IsOptional() @IsUUID()
  customerId?: string;

  @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter ISO code' })
  currency!: string;

  @IsOptional() @IsString() @MaxLength(100)
  deviceId?: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  cartDiscountAmount?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  cartDiscountPercent?: string;

  /** When true, holds the cart without deducting stock or requiring payments yet. */
  @IsOptional() @IsBoolean()
  hold?: boolean;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PosSaleLineDto)
  lines!: PosSaleLineDto[];

  @IsOptional() @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PosPaymentDto)
  payments?: PosPaymentDto[];
}

export class CompleteHeldSaleDto {
  @IsOptional() @IsUUID()
  shiftId?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PosPaymentDto)
  payments!: PosPaymentDto[];
}

export class ReprintReceiptDto {
  @IsOptional() @IsUUID()
  templateId?: string;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

// ------------------------------------------------------------------ Offline Sync (POS-05)

export class OfflineSyncSaleItemDto {
  @IsUUID()
  id!: string;

  @IsUUID()
  shiftId!: string;

  @IsString() @MinLength(1) @MaxLength(100)
  deviceId!: string;

  @IsISO8601({ strict: true })
  soldAt!: string;

  @IsOptional() @IsUUID()
  customerId?: string;

  @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter ISO code' })
  currency!: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  cartDiscountAmount?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  cartDiscountPercent?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PosSaleLineDto)
  lines!: PosSaleLineDto[];

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PosPaymentDto)
  payments!: PosPaymentDto[];
}

export class OfflineSyncBatchDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => OfflineSyncSaleItemDto)
  sales!: OfflineSyncSaleItemDto[];
}

// ------------------------------------------------------------------ POS Refunds

export class ListPosRefundsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  saleId?: string;

  @IsOptional() @IsUUID()
  shiftId?: string;

  @IsOptional() @IsIn(POS_REFUND_STATUSES)
  status?: string;
}

export class PosRefundLineDto {
  @IsUUID()
  saleLineId!: string;

  @Matches(DECIMAL_QTY_RE, { message: 'qty must be a positive decimal string' })
  qty!: string;
}

export class RequestPosRefundDto {
  @IsUUID()
  saleId!: string;

  @IsUUID()
  shiftId!: string;

  @IsString() @MinLength(2) @MaxLength(500)
  reason!: string;

  @IsIn(POS_PAYMENT_METHODS)
  refundMethod!: 'cash' | 'card' | 'bank_transfer' | 'digital';

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PosRefundLineDto)
  lines!: PosRefundLineDto[];
}

export class DecidePosRefundDto {
  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}
