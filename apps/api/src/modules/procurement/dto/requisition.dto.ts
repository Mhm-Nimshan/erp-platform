import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import {
  CURRENCY_RE,
  DATE_RE,
  DECIMAL_4,
  REQUISITION_STATUSES,
  RequisitionStatus,
  RFQ_STATUSES,
  RfqStatus,
} from '../procurement.shared';

// ------------------------------------------------------------------ Purchase Requisitions

export class RequisitionLineDto {
  @IsUUID()
  variantId!: string;

  @IsOptional() @IsString() @MaxLength(300)
  description?: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'estimatedUnitCost must be a non-negative decimal (up to 4 decimals)' })
  estimatedUnitCost?: string;
}

export class CreateRequisitionDto {
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'neededBy must be YYYY-MM-DD' })
  neededBy?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  justification?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RequisitionLineDto)
  lines!: RequisitionLineDto[];
}

export class UpdateRequisitionDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'neededBy must be YYYY-MM-DD' })
  neededBy?: string | null;

  @IsOptional() @IsString() @MaxLength(1000)
  justification?: string | null;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RequisitionLineDto)
  lines?: RequisitionLineDto[];
}

export class RequisitionActionDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

export class ListRequisitionsDto extends PageQueryDto {
  @IsOptional() @IsIn(REQUISITION_STATUSES)
  status?: RequisitionStatus;

  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsUUID()
  requestedBy?: string;
}

// ------------------------------------------------------------------ RFQs & Supplier Quotations

export class RfqItemDto {
  @IsUUID()
  variantId!: string;

  @IsOptional() @IsString() @MaxLength(300)
  description?: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;
}

export class CreateRfqDto {
  @IsOptional() @IsUUID()
  requisitionId?: string;

  @IsString() @IsNotEmpty() @MaxLength(200)
  title!: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RfqItemDto)
  items?: RfqItemDto[];
}

export class UpdateRfqDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(200)
  title?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string | null;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RfqItemDto)
  items?: RfqItemDto[];
}

export class RfqActionDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

export class ListRfqsDto extends PageQueryDto {
  @IsOptional() @IsIn(RFQ_STATUSES)
  status?: RfqStatus;

  @IsOptional() @IsUUID()
  requisitionId?: string;
}

export class QuotationLineDto {
  @IsUUID()
  variantId!: string;

  @IsOptional() @IsString() @MaxLength(300)
  description?: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'unitCost must be a non-negative decimal (up to 4 decimals)' })
  unitCost!: string;
}

export class RecordQuotationDto {
  @IsUUID()
  supplierId!: string;

  @IsOptional() @IsString() @MaxLength(100)
  quoteRef?: string;

  @IsString() @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter uppercase ISO code' })
  currency!: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'totalAmount must be a non-negative decimal (up to 4 decimals)' })
  totalAmount?: string;

  @IsOptional() @IsInt() @Min(0) @Max(3650)
  leadTimeDays?: number;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'validUntil must be YYYY-MM-DD' })
  validUntil?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => QuotationLineDto)
  lines!: QuotationLineDto[];
}

export class AwardRfqDto {
  @IsUUID()
  quotationId!: string;

  @IsOptional() @IsInt() @Min(1)
  version?: number;
}
