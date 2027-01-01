import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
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
  COST_BASES,
  COST_TYPES,
  CostBasis,
  CostType,
  DATE_RE,
  DECIMAL_4,
  DECIMAL_6,
  MARGIN_TYPES,
  MarginType,
  TRANSFER_STATUSES,
  TransferStatus,
  WORK_ORDER_STATUSES,
  WorkOrderStatus,
} from '../manufacturing.shared';

const toOptionalBool = ({ value }: { value: unknown }) => {
  if (value === 'true' || value === true) return true;
  if (value === 'false' || value === false) return false;
  return value;
};

// ============================================================================
// Bills of Materials (BOM)
// ============================================================================

export class BomLineInputDto {
  @IsUUID()
  componentVariantId!: string;

  @IsString()
  @Matches(DECIMAL_4, { message: 'qtyRequired must be a non-negative decimal (up to 4 decimals)' })
  qtyRequired!: string;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_6, { message: 'scrapPercent must be a non-negative decimal (up to 6 decimals)' })
  scrapPercent?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class BomCostItemInputDto {
  @IsIn(COST_TYPES)
  costType!: CostType;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  description!: string;

  @IsString()
  @Matches(DECIMAL_4, { message: 'amount must be a non-negative decimal (up to 4 decimals)' })
  amount!: string;

  @IsOptional()
  @IsIn(COST_BASES)
  basis?: CostBasis;
}

export class BomBreakdownDto {
  /** Quantity of the BOM's output to plan for (default 1). */
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty?: string;
}

export class ListBomsDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID()
  finishedVariantId?: string;

  /** Production unit (manufacturing department). */
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @Transform(toOptionalBool)
  @IsBoolean()
  isActive?: boolean;
}

export class CreateBomDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  code?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsUUID()
  finishedVariantId!: string;

  /** Production unit that makes the output; required when the output is a semi-finished item. */
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4, { message: 'outputQty must be a positive decimal (up to 4 decimals)' })
  outputQty?: string;

  @IsOptional()
  @IsIn(MARGIN_TYPES)
  marginType?: MarginType;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4, { message: 'marginValue must be a non-negative decimal (up to 4 decimals)' })
  marginValue?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BomLineInputDto)
  lines!: BomLineInputDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => BomCostItemInputDto)
  costItems?: BomCostItemInputDto[];
}

export class UpdateBomDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  code?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsUUID()
  finishedVariantId?: string;

  /** null clears the production unit (not allowed for semi-finished items). */
  @IsOptional()
  @IsUUID()
  departmentId?: string | null;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4, { message: 'outputQty must be a positive decimal (up to 4 decimals)' })
  outputQty?: string;

  @IsOptional()
  @IsIn(MARGIN_TYPES)
  marginType?: MarginType;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4, { message: 'marginValue must be a non-negative decimal (up to 4 decimals)' })
  marginValue?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BomLineInputDto)
  lines?: BomLineInputDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => BomCostItemInputDto)
  costItems?: BomCostItemInputDto[];
}

// ============================================================================
// Work Orders
// ============================================================================

export class ListWorkOrdersDto extends PageQueryDto {
  @IsOptional()
  @IsIn(WORK_ORDER_STATUSES)
  status?: WorkOrderStatus;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsUUID()
  bomId?: string;

  /** Production unit (manufacturing department) of the work order's BOM. */
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class CreateWorkOrderDto {
  @IsUUID()
  bomId!: string;

  @IsUUID()
  sourceWarehouseId!: string;

  @IsUUID()
  destinationWarehouseId!: string;

  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  @IsString()
  @Matches(DECIMAL_4, { message: 'plannedQty must be a positive decimal (up to 4 decimals)' })
  plannedQty!: string;

  @IsOptional()
  @IsIn(MARGIN_TYPES)
  marginType?: MarginType;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4, { message: 'marginValue must be a non-negative decimal (up to 4 decimals)' })
  marginValue?: string;

  @IsOptional()
  @IsString()
  @Matches(DATE_RE, { message: 'plannedStartDate must be YYYY-MM-DD' })
  plannedStartDate?: string;

  @IsOptional()
  @IsString()
  @Matches(DATE_RE, { message: 'plannedEndDate must be YYYY-MM-DD' })
  plannedEndDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  batchNo?: string;

  @IsOptional()
  @IsString()
  @Matches(DATE_RE, { message: 'expiryDate must be YYYY-MM-DD' })
  expiryDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class VersionActionDto {
  @IsInt()
  @Min(1)
  version!: number;
}

export class AddWorkOrderCostDto {
  @IsIn(COST_TYPES)
  costType!: CostType;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  description!: string;

  @IsString()
  @Matches(DECIMAL_4, { message: 'amount must be a non-negative decimal (up to 4 decimals)' })
  amount!: string;

  @IsOptional()
  @IsIn(COST_BASES)
  basis?: CostBasis;
}

export class UpdateWorkOrderMarginDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsIn(MARGIN_TYPES)
  marginType!: MarginType;

  @IsString()
  @Matches(DECIMAL_4, { message: 'marginValue must be a non-negative decimal (up to 4 decimals)' })
  marginValue!: string;
}

export class WorkOrderMaterialInputDto {
  @IsUUID()
  componentVariantId!: string;

  @IsString()
  @Matches(DECIMAL_4, { message: 'plannedQty must be a positive decimal (up to 4 decimals)' })
  plannedQty!: string;
}

export class UpdateWorkOrderMaterialsDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => WorkOrderMaterialInputDto)
  materials!: WorkOrderMaterialInputDto[];
}

export class CompleteWorkOrderDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4, { message: 'producedQty must be a positive decimal (up to 4 decimals)' })
  producedQty?: string;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4, { message: 'scrapQty must be a non-negative decimal (up to 4 decimals)' })
  scrapQty?: string;

  @IsOptional()
  @IsBoolean()
  autoIssueMaterials?: boolean;

  @IsOptional()
  @IsBoolean()
  updateSellingPrice?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  batchNo?: string;

  @IsOptional()
  @IsString()
  @Matches(DATE_RE, { message: 'expiryDate must be YYYY-MM-DD' })
  expiryDate?: string;
}

// ============================================================================
// Finished-Goods Branch & Warehouse Transfers
// ============================================================================

export class ListManufacturingTransfersDto extends PageQueryDto {
  @IsOptional()
  @IsIn(TRANSFER_STATUSES)
  status?: TransferStatus;

  @IsOptional()
  @IsUUID()
  workOrderId?: string;

  @IsOptional()
  @IsUUID()
  fromWarehouseId?: string;

  @IsOptional()
  @IsUUID()
  toWarehouseId?: string;

  @IsOptional()
  @IsUUID()
  toBranchId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class CreateManufacturingTransferDto {
  @IsUUID()
  toWarehouseId!: string;

  @IsString()
  @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;

  @IsOptional()
  @IsBoolean()
  includeMargin?: boolean;

  @IsOptional()
  @IsIn(MARGIN_TYPES)
  marginType?: MarginType;

  @IsOptional()
  @IsString()
  @Matches(DECIMAL_4, { message: 'marginValue must be a non-negative decimal (up to 4 decimals)' })
  marginValue?: string;

  @IsOptional()
  @IsBoolean()
  autoDispatch?: boolean;

  @IsOptional()
  @IsBoolean()
  instantTransfer?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

// ============================================================================
// Costing & Margin Report
// ============================================================================

export class CostingReportDto {
  @IsOptional()
  @IsString()
  @Matches(DATE_RE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @IsString()
  @Matches(DATE_RE, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @IsOptional()
  @IsIn(WORK_ORDER_STATUSES)
  status?: WorkOrderStatus;
}
