import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  CashMovementDto,
  CloseShiftDto,
  CompleteHeldSaleDto,
  CreatePosSaleDto,
  CreateReceiptTemplateDto,
  CreateRegisterDto,
  DecidePosRefundDto,
  ListPosRefundsDto,
  ListPosSalesDto,
  ListReceiptTemplatesDto,
  ListRegistersDto,
  ListShiftsDto,
  OfflineSyncBatchDto,
  OpenShiftDto,
  ReconcileShiftDto,
  ReprintReceiptDto,
  RequestPosRefundDto,
  UpdateReceiptTemplateDto,
  UpdateRegisterDto,
} from './dto/pos.dto';
import { PosService } from './pos.service';

@ApiTags('pos')
@Controller('pos')
export class PosController {
  constructor(private readonly pos: PosService) {}

  // ---------------------------------------------------------------- Registers

  @Get('registers') @RequirePermissions('pos.shifts.manage')
  listRegisters(@CurrentContext() ctx: RequestContext, @Query() q: ListRegistersDto) {
    return this.pos.listRegisters(ctx, q);
  }

  @Get('registers/:id') @RequirePermissions('pos.shifts.manage')
  getRegister(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pos.getRegister(ctx, id);
  }

  @Post('registers') @RequirePermissions('pos.config.manage')
  async createRegister(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateRegisterDto) {
    return new Result(await this.pos.createRegister(ctx, m, dto), 'POS register created');
  }

  @Patch('registers/:id') @RequirePermissions('pos.config.manage')
  async updateRegister(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRegisterDto,
  ) {
    return new Result(await this.pos.updateRegister(ctx, m, id, dto), 'POS register updated');
  }

  // ---------------------------------------------------------------- Receipt Templates

  @Get('receipt-templates') @RequirePermissions('pos.sales.create')
  listReceiptTemplates(@CurrentContext() ctx: RequestContext, @Query() q: ListReceiptTemplatesDto) {
    return this.pos.listReceiptTemplates(ctx, q);
  }

  @Get('receipt-templates/:id') @RequirePermissions('pos.sales.create')
  getReceiptTemplate(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pos.getReceiptTemplate(ctx, id);
  }

  @Post('receipt-templates') @RequirePermissions('pos.config.manage')
  async createReceiptTemplate(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateReceiptTemplateDto,
  ) {
    return new Result(await this.pos.createReceiptTemplate(ctx, m, dto), 'Receipt template created');
  }

  @Patch('receipt-templates/:id') @RequirePermissions('pos.config.manage')
  async updateReceiptTemplate(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReceiptTemplateDto,
  ) {
    return new Result(await this.pos.updateReceiptTemplate(ctx, m, id, dto), 'Receipt template updated');
  }

  // ---------------------------------------------------------------- Shifts & Cash Movements

  @Get('shifts') @RequirePermissions('pos.shifts.manage')
  listShifts(@CurrentContext() ctx: RequestContext, @Query() q: ListShiftsDto) {
    return this.pos.listShifts(ctx, q);
  }

  @Get('shifts/:id') @RequirePermissions('pos.shifts.manage')
  getShift(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pos.getShift(ctx, id);
  }

  @Post('shifts') @RequirePermissions('pos.shifts.manage')
  async openShift(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: OpenShiftDto) {
    return new Result(await this.pos.openShift(ctx, m, dto), 'POS shift opened');
  }

  @Post('shifts/:id/cash-movements') @RequirePermissions('pos.shifts.manage')
  async recordCashMovement(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CashMovementDto,
  ) {
    return new Result(await this.pos.recordCashMovement(ctx, m, id, dto), 'Cash movement recorded');
  }

  @Post('shifts/:id/close') @HttpCode(200) @RequirePermissions('pos.shifts.manage')
  async closeShift(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseShiftDto,
  ) {
    return new Result(await this.pos.closeShift(ctx, m, id, dto), 'POS shift closed');
  }

  @Post('shifts/:id/reconcile') @HttpCode(200) @RequirePermissions('pos.shifts.reconcile')
  async reconcileShift(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReconcileShiftDto,
  ) {
    return new Result(await this.pos.reconcileShift(ctx, m, id, dto), 'POS shift reconciled');
  }

  // ---------------------------------------------------------------- Sales, Hold/Resume, Reprint & Offline Sync

  @Get('sales') @RequirePermissions('pos.sales.create')
  listSales(@CurrentContext() ctx: RequestContext, @Query() q: ListPosSalesDto) {
    return this.pos.listSales(ctx, q);
  }

  @Get('sales/:id') @RequirePermissions('pos.sales.create')
  getSale(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pos.getSale(ctx, id);
  }

  @Post('sales') @RequirePermissions('pos.sales.create')
  async createSale(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreatePosSaleDto) {
    const sale = await this.pos.createSale(ctx, m, dto);
    return new Result(sale, dto.hold ? 'POS cart held' : 'POS sale completed');
  }

  @Post('sales/:id/complete') @HttpCode(200) @RequirePermissions('pos.sales.create')
  async completeHeldSale(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteHeldSaleDto,
  ) {
    return new Result(await this.pos.completeHeldSale(ctx, m, id, dto), 'Held POS sale completed');
  }

  @Post('sales/:id/void') @HttpCode(200) @RequirePermissions('pos.sales.create')
  async voidHeldSale(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.pos.voidHeldSale(ctx, m, id), 'Held POS sale voided');
  }

  @Post('sales/:id/reprint') @HttpCode(200) @RequirePermissions('pos.sales.create')
  async reprintReceipt(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReprintReceiptDto,
  ) {
    return new Result(await this.pos.reprintReceipt(ctx, m, id, dto), 'Receipt reprinted');
  }

  @Post('sync') @HttpCode(200) @RequirePermissions('pos.sales.create')
  async syncOfflineSales(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: OfflineSyncBatchDto,
  ) {
    return new Result(await this.pos.syncOfflineSales(ctx, m, dto), 'Offline POS sales synced');
  }

  // ---------------------------------------------------------------- Refunds

  @Get('refunds') @RequirePermissions('pos.refunds.request')
  listRefunds(@CurrentContext() ctx: RequestContext, @Query() q: ListPosRefundsDto) {
    return this.pos.listRefunds(ctx, q);
  }

  @Get('refunds/:id') @RequirePermissions('pos.refunds.request')
  getRefund(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pos.getRefund(ctx, id);
  }

  @Post('refunds') @RequirePermissions('pos.refunds.request')
  async requestRefund(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: RequestPosRefundDto) {
    return new Result(await this.pos.requestRefund(ctx, m, dto), 'POS refund requested');
  }

  @Post('refunds/:id/approve') @HttpCode(200) @RequirePermissions('pos.refunds.approve')
  async approveRefund(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecidePosRefundDto,
  ) {
    return new Result(await this.pos.approveRefund(ctx, m, id, dto), 'POS refund approved');
  }

  @Post('refunds/:id/reject') @HttpCode(200) @RequirePermissions('pos.refunds.approve')
  async rejectRefund(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecidePosRefundDto,
  ) {
    return new Result(await this.pos.rejectRefund(ctx, m, id, dto), 'POS refund rejected');
  }

  // ---------------------------------------------------------------- Customer Loyalty

  @Get('customers/:customerId/loyalty') @RequirePermissions('pos.sales.create')
  getCustomerLoyalty(@CurrentContext() ctx: RequestContext, @Param('customerId', ParseUUIDPipe) customerId: string) {
    return this.pos.getCustomerLoyalty(ctx, customerId);
  }
}
