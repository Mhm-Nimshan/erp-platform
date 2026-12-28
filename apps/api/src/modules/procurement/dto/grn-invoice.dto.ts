import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../../common/http/pagination';
import {
  CHEQUE_SOURCES,
  CHEQUE_STATUSES,
  ChequeSource,
  ChequeStatus,
  CURRENCY_RE,
  DATE_RE,
  DECIMAL_4,
  DECIMAL_6,
  GRN_STATUSES,
  GrnStatus,
  INVOICE_STATUSES,
  InvoiceStatus,
  MATCH_STATUSES,
  MatchStatus,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PaymentMethod,
  PaymentStatus,
  RETURN_STATUSES,
  ReturnStatus,
} from '../procurement.shared';

// ------------------------------------------------------------------ Goods Received Notes

export class GrnLineDto {
  @IsUUID()
  purchaseOrderLineId!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qtyReceived must be a positive decimal (up to 4 decimals)' })
  qtyReceived!: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'unitCost must be a non-negative decimal (up to 4 decimals)' })
  unitCost?: string;

  @IsOptional() @IsString() @MaxLength(100)
  batchNo?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'expiryDate must be YYYY-MM-DD' })
  expiryDate?: string;
}

export class CreateGrnDto {
  @IsUUID()
  purchaseOrderId!: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'receivedDate must be YYYY-MM-DD' })
  receivedDate?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GrnLineDto)
  lines!: GrnLineDto[];
}

export class UpdateGrnDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'receivedDate must be YYYY-MM-DD' })
  receivedDate?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GrnLineDto)
  lines?: GrnLineDto[];
}

export class GrnActionDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

export class ListGrnsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  purchaseOrderId?: string;

  @IsOptional() @IsUUID()
  supplierId?: string;

  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsIn(GRN_STATUSES)
  status?: GrnStatus;
}

// ------------------------------------------------------------------ Supplier Invoices

export class SupplierInvoiceLineDto {
  @IsOptional() @IsUUID()
  purchaseOrderLineId?: string;

  @IsOptional() @IsUUID()
  variantId?: string;

  @IsString() @IsNotEmpty() @MaxLength(300)
  description!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'unitCost must be a non-negative decimal (up to 4 decimals)' })
  unitCost!: string;

  @IsOptional() @IsString() @Matches(DECIMAL_6, { message: 'taxRate must be a valid percentage (up to 6 decimals)' })
  taxRate?: string;
}

export class CreateSupplierInvoiceDto {
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsUUID()
  supplierId!: string;

  @IsString() @IsNotEmpty() @MaxLength(100)
  supplierRef!: string;

  @IsOptional() @IsUUID()
  purchaseOrderId?: string;

  @IsOptional() @IsUUID()
  grnId?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'invoiceDate must be YYYY-MM-DD' })
  invoiceDate?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string;

  @IsOptional() @IsString() @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter uppercase ISO code' })
  currency?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SupplierInvoiceLineDto)
  lines!: SupplierInvoiceLineDto[];
}

export class UpdateSupplierInvoiceDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100)
  supplierRef?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'invoiceDate must be YYYY-MM-DD' })
  invoiceDate?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate?: string;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SupplierInvoiceLineDto)
  lines?: SupplierInvoiceLineDto[];
}

export class ApproveSupplierInvoiceDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsBoolean()
  overrideMismatch?: boolean;

  @IsOptional() @IsString() @MaxLength(500)
  overrideReason?: string;
}

export class SupplierInvoiceActionDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

export class ListSupplierInvoicesDto extends PageQueryDto {
  @IsOptional() @IsIn(INVOICE_STATUSES)
  status?: InvoiceStatus;

  @IsOptional() @IsIn(MATCH_STATUSES)
  matchStatus?: MatchStatus;

  @IsOptional() @IsUUID()
  supplierId?: string;

  @IsOptional() @IsUUID()
  purchaseOrderId?: string;

  @IsOptional() @IsUUID()
  grnId?: string;
}

// ------------------------------------------------------------------ Purchase Returns

export class PurchaseReturnLineDto {
  @IsUUID()
  variantId!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'qty must be a positive decimal (up to 4 decimals)' })
  qty!: string;

  @IsString() @Matches(DECIMAL_4, { message: 'unitCost must be a non-negative decimal (up to 4 decimals)' })
  unitCost!: string;
}

export class CreatePurchaseReturnDto {
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsUUID()
  supplierId!: string;

  @IsUUID()
  warehouseId!: string;

  @IsOptional() @IsUUID()
  grnId?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'returnDate must be YYYY-MM-DD' })
  returnDate?: string;

  @IsString() @IsNotEmpty() @MaxLength(500)
  reason!: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseReturnLineDto)
  lines!: PurchaseReturnLineDto[];
}

export class UpdatePurchaseReturnDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'returnDate must be YYYY-MM-DD' })
  returnDate?: string;

  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(500)
  reason?: string;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseReturnLineDto)
  lines?: PurchaseReturnLineDto[];
}

export class PurchaseReturnActionDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  comment?: string;
}

export class ListPurchaseReturnsDto extends PageQueryDto {
  @IsOptional() @IsIn(RETURN_STATUSES)
  status?: ReturnStatus;

  @IsOptional() @IsUUID()
  supplierId?: string;

  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  grnId?: string;
}

// ------------------------------------------------------------------ Supplier Payments

export class SupplierPaymentChequeItemDto {
  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'amount must be a positive decimal (up to 4 decimals)' })
  amount?: string;

  @IsOptional() @IsIn(CHEQUE_SOURCES)
  chequeSource?: ChequeSource;

  @IsOptional() @IsUUID()
  partyChequeSalesPaymentId?: string;

  @IsOptional() @IsUUID()
  partyChequeId?: string;

  @IsOptional() @IsString() @MaxLength(60)
  chequeNo?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'chequeDate must be YYYY-MM-DD' })
  chequeDate?: string;

  @IsOptional() @IsUUID()
  bankAccountId?: string;

  @IsOptional() @IsString() @MaxLength(120)
  bankName?: string;

  @IsOptional() @IsString() @MaxLength(120)
  bankBranch?: string;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;
}

export class CreateSupplierPaymentDto {
  @IsUUID()
  supplierInvoiceId!: string;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'amount must be a positive decimal (up to 4 decimals)' })
  amount?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'paymentDate must be YYYY-MM-DD' })
  paymentDate?: string;

  @IsIn(PAYMENT_METHODS)
  method!: PaymentMethod;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string;

  @IsOptional() @IsUUID()
  bankAccountId?: string;

  @IsOptional() @IsString() @MaxLength(120)
  bankName?: string;

  @IsOptional() @IsString() @MaxLength(120)
  bankBranch?: string;

  @IsOptional() @IsIn(CHEQUE_SOURCES)
  chequeSource?: ChequeSource;

  @IsOptional() @IsUUID()
  partyChequeSalesPaymentId?: string;

  @IsOptional() @IsUUID()
  partyChequeId?: string;

  @IsOptional() @IsString() @MaxLength(60)
  chequeNo?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'chequeDate must be YYYY-MM-DD' })
  chequeDate?: string;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => SupplierPaymentChequeItemDto)
  cheques?: SupplierPaymentChequeItemDto[];

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;
}

export class UpdateSupplierPaymentDto {
  @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsString() @Matches(DECIMAL_4, { message: 'amount must be a positive decimal (up to 4 decimals)' })
  amount?: string;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'paymentDate must be YYYY-MM-DD' })
  paymentDate?: string;

  @IsOptional() @IsIn(PAYMENT_METHODS)
  method?: PaymentMethod;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string | null;

  @IsOptional() @IsUUID()
  bankAccountId?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  bankName?: string | null;

  @IsOptional() @IsString() @MaxLength(120)
  bankBranch?: string | null;

  @IsOptional() @IsString() @MaxLength(60)
  chequeNo?: string | null;

  @IsOptional() @IsString() @Matches(DATE_RE, { message: 'chequeDate must be YYYY-MM-DD' })
  chequeDate?: string | null;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus | null;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;
}

export class VoidSupplierPaymentDto {
  @IsOptional() @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

export class ListSupplierPaymentsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  supplierId?: string;

  @IsOptional() @IsUUID()
  supplierInvoiceId?: string;

  @IsOptional() @IsIn(PAYMENT_METHODS)
  method?: PaymentMethod;

  @IsOptional() @IsIn(PAYMENT_STATUSES)
  status?: PaymentStatus;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus;

  @IsOptional() @IsIn(CHEQUE_SOURCES)
  chequeSource?: ChequeSource;
}

export class ListPartyChequesDto {
  @IsOptional() @IsString() @MaxLength(120)
  q?: string;

  @IsOptional() @IsString() @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter ISO code' })
  currency?: string;
}
