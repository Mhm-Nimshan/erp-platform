import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  ApproveSupplierInvoiceDto,
  CreateGrnDto,
  CreatePurchaseReturnDto,
  CreateSupplierInvoiceDto,
  CreateSupplierPaymentDto,
  GrnActionDto,
  ListGrnsDto,
  ListPartyChequesDto,
  ListPurchaseReturnsDto,
  ListSupplierInvoicesDto,
  ListSupplierPaymentsDto,
  PurchaseReturnActionDto,
  SupplierInvoiceActionDto,
  UpdateGrnDto,
  UpdatePurchaseReturnDto,
  UpdateSupplierInvoiceDto,
  UpdateSupplierPaymentDto,
  VoidSupplierPaymentDto,
} from './dto/grn-invoice.dto';
import { GrnInvoicesService } from './grn-invoices.service';

@ApiTags('procurement-grn-invoices')
@Controller('procurement')
export class GrnInvoicesController {
  constructor(private readonly service: GrnInvoicesService) {}

  // ------------------------------------------------------------------ Goods Received Notes (GRN)

  @Get('grns') @RequirePermissions('procurement.view')
  listGrns(@CurrentContext() ctx: RequestContext, @Query() q: ListGrnsDto) {
    return this.service.listGrns(ctx, q);
  }

  @Get('grns/:id') @RequirePermissions('procurement.view')
  getGrn(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getGrn(ctx, id);
  }

  @Post('grns') @RequirePermissions('procurement.grn.manage')
  async createGrn(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateGrnDto,
  ) {
    return new Result(await this.service.createGrn(ctx, m, dto), 'Goods received note created');
  }

  @Patch('grns/:id') @RequirePermissions('procurement.grn.manage')
  async updateGrn(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGrnDto,
  ) {
    return new Result(await this.service.updateGrn(ctx, m, id, dto), 'Goods received note updated');
  }

  @Post('grns/:id/post') @HttpCode(200) @RequirePermissions('procurement.grn.manage')
  async postGrn(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GrnActionDto,
  ) {
    return new Result(await this.service.postGrn(ctx, m, id, dto), 'Goods received note posted');
  }

  @Post('grns/:id/cancel') @HttpCode(200) @RequirePermissions('procurement.grn.manage')
  async cancelGrn(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GrnActionDto,
  ) {
    return new Result(await this.service.cancelGrn(ctx, m, id, dto), 'Goods received note cancelled');
  }

  // ------------------------------------------------------------------ Supplier Invoices & 3-Way Match

  @Get('invoices') @RequirePermissions('procurement.view')
  listInvoices(@CurrentContext() ctx: RequestContext, @Query() q: ListSupplierInvoicesDto) {
    return this.service.listInvoices(ctx, q);
  }

  @Get('invoices/:id') @RequirePermissions('procurement.view')
  getInvoice(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getInvoice(ctx, id);
  }

  @Post('invoices') @RequirePermissions('procurement.invoices.manage')
  async createInvoice(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateSupplierInvoiceDto,
  ) {
    return new Result(await this.service.createInvoice(ctx, m, dto), 'Supplier invoice created');
  }

  @Patch('invoices/:id') @RequirePermissions('procurement.invoices.manage')
  async updateInvoice(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierInvoiceDto,
  ) {
    return new Result(await this.service.updateInvoice(ctx, m, id, dto), 'Supplier invoice updated');
  }

  @Post('invoices/:id/rematch') @HttpCode(200) @RequirePermissions('procurement.invoices.manage')
  async rematchInvoice(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.service.rematchInvoice(ctx, m, id), 'Supplier invoice re-matched');
  }

  @Post('invoices/:id/approve') @HttpCode(200) @RequirePermissions('procurement.invoices.manage')
  async approveInvoice(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveSupplierInvoiceDto,
  ) {
    return new Result(await this.service.approveInvoice(ctx, m, id, dto), 'Supplier invoice approved');
  }

  @Post('invoices/:id/void') @HttpCode(200) @RequirePermissions('procurement.invoices.manage')
  async voidInvoice(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SupplierInvoiceActionDto,
  ) {
    return new Result(await this.service.voidInvoice(ctx, m, id, dto), 'Supplier invoice voided');
  }

  // ------------------------------------------------------------------ Purchase Returns

  @Get('returns') @RequirePermissions('procurement.view')
  listReturns(@CurrentContext() ctx: RequestContext, @Query() q: ListPurchaseReturnsDto) {
    return this.service.listReturns(ctx, q);
  }

  @Get('returns/:id') @RequirePermissions('procurement.view')
  getReturn(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getReturn(ctx, id);
  }

  @Post('returns') @RequirePermissions('procurement.invoices.manage')
  async createReturn(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreatePurchaseReturnDto,
  ) {
    return new Result(await this.service.createReturn(ctx, m, dto), 'Purchase return created');
  }

  @Patch('returns/:id') @RequirePermissions('procurement.invoices.manage')
  async updateReturn(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseReturnDto,
  ) {
    return new Result(await this.service.updateReturn(ctx, m, id, dto), 'Purchase return updated');
  }

  @Post('returns/:id/post') @HttpCode(200) @RequirePermissions('procurement.invoices.manage')
  async postReturn(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseReturnActionDto,
  ) {
    return new Result(await this.service.postReturn(ctx, m, id, dto), 'Purchase return posted');
  }

  @Post('returns/:id/cancel') @HttpCode(200) @RequirePermissions('procurement.invoices.manage')
  async cancelReturn(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseReturnActionDto,
  ) {
    return new Result(await this.service.cancelReturn(ctx, m, id, dto), 'Purchase return cancelled');
  }

  // ------------------------------------------------------------------ Supplier Payments

  @Get('payments') @RequirePermissions('procurement.view')
  listPayments(@CurrentContext() ctx: RequestContext, @Query() q: ListSupplierPaymentsDto) {
    return this.service.listPayments(ctx, q);
  }

  @Get('payments/party-cheques') @RequirePermissions('procurement.view')
  listAvailablePartyCheques(@CurrentContext() ctx: RequestContext, @Query() q: ListPartyChequesDto) {
    return this.service.listAvailablePartyCheques(ctx, q);
  }

  @Get('payments/:id') @RequirePermissions('procurement.view')
  getPayment(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getPayment(ctx, id);
  }

  @Post('payments') @RequirePermissions('procurement.invoices.manage')
  async createPayment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateSupplierPaymentDto,
  ) {
    return new Result(await this.service.createPayment(ctx, m, dto), 'Supplier payment recorded');
  }

  @Patch('payments/:id') @RequirePermissions('procurement.invoices.manage')
  async updatePayment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierPaymentDto,
  ) {
    return new Result(await this.service.updatePayment(ctx, m, id, dto), 'Supplier payment updated');
  }

  @Post('payments/:id/void') @HttpCode(200) @RequirePermissions('procurement.invoices.manage')
  async voidPayment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidSupplierPaymentDto,
  ) {
    return new Result(await this.service.voidPayment(ctx, m, id, dto), 'Supplier payment voided');
  }
}
