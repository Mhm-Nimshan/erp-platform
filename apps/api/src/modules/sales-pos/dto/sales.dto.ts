import { Type } from 'class-transformer';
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
  CHEQUE_STATUSES,
  ChequeStatus,
  CURRENCY_RE,
  DATE_RE,
  DECIMAL_MONEY_RE,
  DECIMAL_QTY_RE,
  DECIMAL_RATE_RE,
  QUOTATION_STATUSES,
  SALES_INVOICE_STATUSES,
  SALES_ORDER_STATUSES,
  SALES_PAYMENT_METHODS,
  SALES_PAYMENT_STATUSES,
  SalesPaymentMethod,
  SalesPaymentStatus,
} from '../sales-pos.shared';

// ------------------------------------------------------------------ Shared line DTOs

export class SalesLineDto {
  @IsUUID()
  variantId!: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @Matches(DECIMAL_QTY_RE, { message: 'qty must be a positive decimal string with up to 4 decimal places' })
  qty!: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE, { message: 'unitPrice must be a non-negative decimal string with up to 4 decimal places' })
  unitPrice?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE, { message: 'discountPercent must be a non-negative decimal string with up to 6 decimal places' })
  discountPercent?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE, { message: 'taxRate must be a non-negative decimal string with up to 6 decimal places' })
  taxRate?: string;
}

export class SalesInvoiceLineDto {
  @IsOptional() @IsUUID()
  variantId?: string;

  @IsString() @MinLength(1) @MaxLength(500)
  description!: string;

  @Matches(DECIMAL_QTY_RE, { message: 'qty must be a positive decimal string with up to 4 decimal places' })
  qty!: string;

  @Matches(DECIMAL_MONEY_RE, { message: 'unitPrice must be a non-negative decimal string with up to 4 decimal places' })
  unitPrice!: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE, { message: 'discountPercent must be a non-negative decimal string with up to 6 decimal places' })
  discountPercent?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE, { message: 'taxRate must be a non-negative decimal string with up to 6 decimal places' })
  taxRate?: string;
}

export class VersionActionDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

// ------------------------------------------------------------------ Quotations

export class ListQuotationsDto extends PageQueryDto {
  @IsOptional() @IsIn(QUOTATION_STATUSES)
  status?: string;

  @IsOptional() @IsUUID()
  customerId?: string;

  @IsOptional() @IsUUID()
  branchId?: string;
}

export class CreateQuotationDto {
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsUUID()
  customerId!: string;

  @Matches(DATE_RE, { message: 'quoteDate must be YYYY-MM-DD' })
  quoteDate!: string;

  @Matches(DATE_RE, { message: 'validUntil must be YYYY-MM-DD' })
  validUntil!: string;

  @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter ISO code' })
  currency!: string;

  @IsOptional() @IsUUID()
  salesRepId?: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE, { message: 'cartDiscountAmount must be a non-negative decimal string' })
  cartDiscountAmount?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE, { message: 'cartDiscountPercent must be a non-negative decimal string' })
  cartDiscountPercent?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SalesLineDto)
  lines!: SalesLineDto[];
}

export class UpdateQuotationDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @Matches(DATE_RE, { message: 'validUntil must be YYYY-MM-DD' })
  validUntil?: string;

  @IsOptional() @IsUUID()
  salesRepId?: string | null;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  cartDiscountAmount?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  cartDiscountPercent?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SalesLineDto)
  lines?: SalesLineDto[];
}

export class ConvertQuotationDto {
  @IsUUID()
  warehouseId!: string;

  @IsOptional() @Matches(DATE_RE, { message: 'orderDate must be YYYY-MM-DD' })
  orderDate?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  commissionRate?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  version?: number;
}

// ------------------------------------------------------------------ Sales Orders

export class ListSalesOrdersDto extends PageQueryDto {
  @IsOptional() @IsIn(SALES_ORDER_STATUSES)
  status?: string;

  @IsOptional() @IsUUID()
  customerId?: string;

  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  branchId?: string;
}

export class CreateSalesOrderDto {
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsUUID()
  customerId!: string;

  @IsUUID()
  warehouseId!: string;

  @Matches(DATE_RE, { message: 'orderDate must be YYYY-MM-DD' })
  orderDate!: string;

  @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter ISO code' })
  currency!: string;

  @IsOptional() @IsUUID()
  salesRepId?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  commissionRate?: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  cartDiscountAmount?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  cartDiscountPercent?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SalesLineDto)
  lines!: SalesLineDto[];
}

export class UpdateSalesOrderDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsOptional() @IsUUID()
  salesRepId?: string | null;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  commissionRate?: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  cartDiscountAmount?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  cartDiscountPercent?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SalesLineDto)
  lines?: SalesLineDto[];
}

// ------------------------------------------------------------------ Deliveries

export class ListDeliveriesDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  salesOrderId?: string;

  @IsOptional() @IsUUID()
  warehouseId?: string;
}

export class DeliveryLineDto {
  @IsUUID()
  salesOrderLineId!: string;

  @Matches(DECIMAL_QTY_RE, { message: 'qtyDelivered must be a positive decimal string with up to 4 decimal places' })
  qtyDelivered!: string;
}

export class CreateDeliveryDto {
  @IsUUID()
  salesOrderId!: string;

  @Matches(DATE_RE, { message: 'deliveryDate must be YYYY-MM-DD' })
  deliveryDate!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => DeliveryLineDto)
  lines!: DeliveryLineDto[];
}

// ------------------------------------------------------------------ Invoices

export class ListInvoicesDto extends PageQueryDto {
  @IsOptional() @IsIn(SALES_INVOICE_STATUSES)
  status?: string;

  @IsOptional() @IsUUID()
  customerId?: string;

  @IsOptional() @IsUUID()
  salesOrderId?: string;
}

export class CreateInvoiceDto {
  @IsOptional() @IsUUID()
  branchId?: string;

  @IsOptional() @IsUUID()
  salesOrderId?: string;

  @IsOptional() @IsUUID()
  customerId?: string;

  @Matches(DATE_RE, { message: 'invoiceDate must be YYYY-MM-DD' })
  invoiceDate!: string;

  @Matches(DATE_RE, { message: 'dueDate must be YYYY-MM-DD' })
  dueDate!: string;

  @IsOptional() @Matches(CURRENCY_RE, { message: 'currency must be a 3-letter ISO code' })
  currency?: string;

  @IsOptional() @IsUUID()
  salesRepId?: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  cartDiscountAmount?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  cartDiscountPercent?: string;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SalesInvoiceLineDto)
  lines?: SalesInvoiceLineDto[];
}

export class UpdateInvoiceDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @Matches(DATE_RE)
  invoiceDate?: string;

  @IsOptional() @Matches(DATE_RE)
  dueDate?: string;

  @IsOptional() @IsUUID()
  salesRepId?: string | null;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  cartDiscountAmount?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  cartDiscountPercent?: string;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => SalesInvoiceLineDto)
  lines?: SalesInvoiceLineDto[];
}

export class IssueInvoiceDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  version?: number;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  commissionRate?: string;
}

// ------------------------------------------------------------------ Credit Notes

export class ListCreditNotesDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  invoiceId?: string;

  @IsOptional() @IsUUID()
  customerId?: string;
}

export class CreditNoteLineDto {
  @IsOptional() @IsUUID()
  variantId?: string;

  @IsString() @MinLength(1) @MaxLength(500)
  description!: string;

  @Matches(DECIMAL_QTY_RE)
  qty!: string;

  @Matches(DECIMAL_MONEY_RE)
  unitPrice!: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE)
  unitCost?: string;

  @IsOptional() @Matches(DECIMAL_RATE_RE)
  taxRate?: string;
}

export class CreateCreditNoteDto {
  @IsUUID()
  invoiceId!: string;

  @Matches(DATE_RE, { message: 'creditDate must be YYYY-MM-DD' })
  creditDate!: string;

  @IsString() @MinLength(2) @MaxLength(500)
  reason!: string;

  @IsOptional() @IsBoolean()
  restock?: boolean;

  @IsOptional() @IsUUID()
  warehouseId?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => CreditNoteLineDto)
  lines!: CreditNoteLineDto[];
}

// ------------------------------------------------------------------ Sales Invoice Payments (Receivables)

export class SalesPaymentChequeItemDto {
  @Matches(DECIMAL_MONEY_RE, { message: 'amount must be a positive decimal string with up to 4 decimal places' })
  amount!: string;

  @IsString() @MinLength(1) @MaxLength(60)
  chequeNo!: string;

  @IsOptional() @Matches(DATE_RE, { message: 'chequeDate must be YYYY-MM-DD' })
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

export class CreateSalesPaymentDto {
  @IsUUID()
  salesInvoiceId!: string;

  @IsOptional() @Matches(DECIMAL_MONEY_RE, { message: 'amount must be a positive decimal string with up to 4 decimal places' })
  amount?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'paymentDate must be YYYY-MM-DD' })
  paymentDate?: string;

  @IsIn(SALES_PAYMENT_METHODS)
  method!: SalesPaymentMethod;

  @IsOptional() @IsString() @MaxLength(120)
  reference?: string;

  @IsOptional() @IsUUID()
  bankAccountId?: string;

  @IsOptional() @IsString() @MaxLength(120)
  bankName?: string;

  @IsOptional() @IsString() @MaxLength(120)
  bankBranch?: string;

  @IsOptional() @IsString() @MaxLength(60)
  chequeNo?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'chequeDate must be YYYY-MM-DD' })
  chequeDate?: string;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => SalesPaymentChequeItemDto)
  cheques?: SalesPaymentChequeItemDto[];

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string;
}

export class UpdateSalesPaymentDto {
  @Type(() => Number) @IsInt() @Min(1)
  version!: number;

  @IsOptional() @Matches(DECIMAL_MONEY_RE, { message: 'amount must be a positive decimal string with up to 4 decimal places' })
  amount?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'paymentDate must be YYYY-MM-DD' })
  paymentDate?: string;

  @IsOptional() @IsIn(SALES_PAYMENT_METHODS)
  method?: SalesPaymentMethod;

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

  @IsOptional() @Matches(DATE_RE, { message: 'chequeDate must be YYYY-MM-DD' })
  chequeDate?: string | null;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus | null;

  @IsOptional() @IsString() @MaxLength(1000)
  notes?: string | null;
}

export class VoidSalesPaymentDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  version?: number;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

export class ListSalesPaymentsDto extends PageQueryDto {
  @IsOptional() @IsUUID()
  customerId?: string;

  @IsOptional() @IsUUID()
  salesInvoiceId?: string;

  @IsOptional() @IsIn(SALES_PAYMENT_METHODS)
  method?: SalesPaymentMethod;

  @IsOptional() @IsIn(SALES_PAYMENT_STATUSES)
  status?: SalesPaymentStatus;

  @IsOptional() @IsIn(CHEQUE_STATUSES)
  chequeStatus?: ChequeStatus;
}

export class CustomerStatementQueryDto {
  @IsOptional() @Matches(DATE_RE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @IsOptional() @Matches(DATE_RE, { message: 'to must be YYYY-MM-DD' })
  to?: string;
}
