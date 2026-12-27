import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  ConvertQuotationDto,
  CreateCreditNoteDto,
  CreateDeliveryDto,
  CreateInvoiceDto,
  CreateQuotationDto,
  CreateSalesOrderDto,
  CreateSalesPaymentDto,
  CustomerStatementQueryDto,
  IssueInvoiceDto,
  ListCreditNotesDto,
  ListDeliveriesDto,
  ListInvoicesDto,
  ListQuotationsDto,
  ListSalesOrdersDto,
  ListSalesPaymentsDto,
  UpdateInvoiceDto,
  UpdateQuotationDto,
  UpdateSalesOrderDto,
  UpdateSalesPaymentDto,
  VersionActionDto,
  VoidSalesPaymentDto,
} from './dto/sales.dto';
import { SalesService } from './sales.service';

@ApiTags('sales')
@Controller('sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  // ---------------------------------------------------------------- Quotations

  @Get('quotations') @RequirePermissions('sales.view')
  listQuotations(@CurrentContext() ctx: RequestContext, @Query() q: ListQuotationsDto) {
    return this.sales.listQuotations(ctx, q);
  }

  @Get('quotations/:id') @RequirePermissions('sales.view')
  getQuotation(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.getQuotation(ctx, id);
  }

  @Post('quotations') @RequirePermissions('sales.quotes.manage')
  async createQuotation(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateQuotationDto) {
    return new Result(await this.sales.createQuotation(ctx, m, dto), 'Sales quotation created');
  }

  @Patch('quotations/:id') @RequirePermissions('sales.quotes.manage')
  async updateQuotation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateQuotationDto,
  ) {
    return new Result(await this.sales.updateQuotation(ctx, m, id, dto), 'Sales quotation updated');
  }

  @Post('quotations/:id/submit') @HttpCode(200) @RequirePermissions('sales.quotes.manage')
  async submitQuotation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.sales.submitQuotation(ctx, m, id, dto), 'Sales quotation submitted');
  }

  @Post('quotations/:id/approve') @HttpCode(200) @RequirePermissions('sales.quotes.approve')
  async approveQuotation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.sales.approveQuotation(ctx, m, id, dto), 'Sales quotation approved');
  }

  @Post('quotations/:id/reject') @HttpCode(200) @RequirePermissions('sales.quotes.approve')
  async rejectQuotation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.sales.rejectQuotation(ctx, m, id, dto), 'Sales quotation rejected');
  }

  @Post('quotations/:id/cancel') @HttpCode(200) @RequirePermissions('sales.quotes.manage')
  async cancelQuotation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.sales.cancelQuotation(ctx, m, id, dto), 'Sales quotation cancelled');
  }

  @Post('quotations/:id/convert') @RequirePermissions('sales.orders.manage')
  async convertQuotation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConvertQuotationDto,
  ) {
    return new Result(await this.sales.convertQuotationToOrder(ctx, m, id, dto), 'Quotation converted to sales order');
  }

  // ---------------------------------------------------------------- Sales Orders

  @Get('orders') @RequirePermissions('sales.view')
  listOrders(@CurrentContext() ctx: RequestContext, @Query() q: ListSalesOrdersDto) {
    return this.sales.listOrders(ctx, q);
  }

  @Get('orders/:id') @RequirePermissions('sales.view')
  getOrder(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.getOrder(ctx, id);
  }

  @Post('orders') @RequirePermissions('sales.orders.manage')
  async createOrder(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateSalesOrderDto) {
    return new Result(await this.sales.createOrder(ctx, m, dto), 'Sales order created');
  }

  @Patch('orders/:id') @RequirePermissions('sales.orders.manage')
  async updateOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSalesOrderDto,
  ) {
    return new Result(await this.sales.updateOrder(ctx, m, id, dto), 'Sales order updated');
  }

  @Post('orders/:id/confirm') @HttpCode(200) @RequirePermissions('sales.orders.manage')
  async confirmOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.sales.confirmOrder(ctx, m, id, dto), 'Sales order confirmed and stock reserved');
  }

  @Post('orders/:id/cancel') @HttpCode(200) @RequirePermissions('sales.orders.manage')
  async cancelOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.sales.cancelOrder(ctx, m, id, dto), 'Sales order cancelled');
  }

  // ---------------------------------------------------------------- Deliveries

  @Get('deliveries') @RequirePermissions('sales.view')
  listDeliveries(@CurrentContext() ctx: RequestContext, @Query() q: ListDeliveriesDto) {
    return this.sales.listDeliveries(ctx, q);
  }

  @Get('deliveries/:id') @RequirePermissions('sales.view')
  getDelivery(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.getDelivery(ctx, id);
  }

  @Post('deliveries') @RequirePermissions('sales.orders.manage')
  async createDelivery(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateDeliveryDto) {
    return new Result(await this.sales.createDelivery(ctx, m, dto), 'Sales delivery posted');
  }

  // ---------------------------------------------------------------- Invoices

  @Get('invoices') @RequirePermissions('sales.view')
  listInvoices(@CurrentContext() ctx: RequestContext, @Query() q: ListInvoicesDto) {
    return this.sales.listInvoices(ctx, q);
  }

  @Get('invoices/:id') @RequirePermissions('sales.view')
  getInvoice(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.getInvoice(ctx, id);
  }

  @Post('invoices') @RequirePermissions('sales.invoices.manage')
  async createInvoice(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateInvoiceDto) {
    return new Result(await this.sales.createInvoice(ctx, m, dto), 'Sales invoice created');
  }

  @Patch('invoices/:id') @RequirePermissions('sales.invoices.manage')
  async updateInvoice(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInvoiceDto,
  ) {
    return new Result(await this.sales.updateInvoice(ctx, m, id, dto), 'Sales invoice updated');
  }

  @Post('invoices/:id/issue') @HttpCode(200) @RequirePermissions('sales.invoices.manage')
  async issueInvoice(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: IssueInvoiceDto,
  ) {
    return new Result(await this.sales.issueInvoice(ctx, m, id, dto), 'Sales invoice issued');
  }

  @Post('invoices/:id/void') @HttpCode(200) @RequirePermissions('sales.invoices.manage')
  async voidInvoice(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.sales.voidInvoice(ctx, m, id, dto), 'Sales invoice voided');
  }

  // ---------------------------------------------------------------- Credit Notes

  @Get('credit-notes') @RequirePermissions('sales.view')
  listCreditNotes(@CurrentContext() ctx: RequestContext, @Query() q: ListCreditNotesDto) {
    return this.sales.listCreditNotes(ctx, q);
  }

  @Get('credit-notes/:id') @RequirePermissions('sales.view')
  getCreditNote(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.getCreditNote(ctx, id);
  }

  @Post('credit-notes') @RequirePermissions('sales.invoices.manage')
  async createCreditNote(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCreditNoteDto) {
    return new Result(await this.sales.createCreditNote(ctx, m, dto), 'Sales credit note issued');
  }

  // ---------------------------------------------------------------- Invoice Payments (Receivables)

  @Get('customers/balances') @RequirePermissions('sales.view')
  async customerBalances(@CurrentContext() ctx: RequestContext) {
    return new Result(await this.sales.customerBalances(ctx), 'Customer receivable balances');
  }

  @Get('customers/:customerId/statement') @RequirePermissions('sales.view')
  async customerStatement(
    @CurrentContext() ctx: RequestContext,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Query() q: CustomerStatementQueryDto,
  ) {
    return new Result(await this.sales.customerStatement(ctx, customerId, q), 'Customer statement');
  }

  @Get('payments') @RequirePermissions('sales.view')
  listPayments(@CurrentContext() ctx: RequestContext, @Query() q: ListSalesPaymentsDto) {
    return this.sales.listPayments(ctx, q);
  }

  @Get('payments/:id') @RequirePermissions('sales.view')
  getPayment(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.getPayment(ctx, id);
  }

  @Post('payments') @RequirePermissions('sales.invoices.manage')
  async createPayment(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateSalesPaymentDto) {
    return new Result(await this.sales.createPayment(ctx, m, dto), 'Customer payment receipt recorded');
  }

  @Patch('payments/:id') @RequirePermissions('sales.invoices.manage')
  async updatePayment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSalesPaymentDto,
  ) {
    return new Result(await this.sales.updatePayment(ctx, m, id, dto), 'Customer payment receipt updated');
  }

  @Post('payments/:id/void') @HttpCode(200) @RequirePermissions('sales.invoices.manage')
  async voidPayment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidSalesPaymentDto,
  ) {
    return new Result(await this.sales.voidPayment(ctx, m, id, dto), 'Customer payment receipt voided');
  }
}
