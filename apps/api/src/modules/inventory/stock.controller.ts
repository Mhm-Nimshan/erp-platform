import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { AdjustmentsService } from './adjustments.service';
import {
  AdjustmentActionDto,
  CreateAdjustmentDto,
  ListAdjustmentsDto,
  UpdateAdjustmentDto,
} from './dto/adjustment.dto';
import {
  ConsumeReservationDto,
  CreateReorderLevelDto,
  IssueStockDto,
  ListBalancesDto,
  ListLedgerDto,
  ListReorderLevelsDto,
  ListReservationsDto,
  LowStockReportDto,
  ReceiveStockDto,
  ReleaseReservationDto,
  ReserveStockDto,
  UpdateReorderLevelDto,
  ValuationReportDto,
} from './dto/stock.dto';
import { CreateTransferDto, ListTransfersDto, TransferActionDto, UpdateTransferDto } from './dto/transfer.dto';
import { InventoryReportsService } from './inventory-reports.service';
import { StockLedgerService } from './stock-ledger.service';
import { TransfersService } from './transfers.service';

@ApiTags('inventory-stock')
@Controller('inventory')
export class StockController {
  constructor(
    private readonly stock: StockLedgerService,
    private readonly transfers: TransfersService,
    private readonly adjustments: AdjustmentsService,
    private readonly reports: InventoryReportsService,
  ) {}

  // ---------------------------------------------------------------- Stock Balances, Ledger & Reservations

  @Get('stock/balances') @RequirePermissions('inventory.view')
  listBalances(@CurrentContext() ctx: RequestContext, @Query() q: ListBalancesDto) {
    return this.stock.listBalances(ctx, q);
  }

  @Get('stock/ledger') @RequirePermissions('inventory.view')
  listLedger(@CurrentContext() ctx: RequestContext, @Query() q: ListLedgerDto) {
    return this.stock.listLedger(ctx, q);
  }

  @Get('stock/reservations') @RequirePermissions('inventory.view')
  listReservations(@CurrentContext() ctx: RequestContext, @Query() q: ListReservationsDto) {
    return this.stock.listReservations(ctx, q);
  }

  @Post('stock/receive') @RequirePermissions('inventory.adjust')
  async receiveStock(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: ReceiveStockDto) {
    return new Result(await this.stock.receiveHttp(ctx, m, dto), 'Stock received');
  }

  @Post('stock/issue') @RequirePermissions('inventory.adjust')
  async issueStock(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: IssueStockDto) {
    return new Result(await this.stock.issueHttp(ctx, m, dto), 'Stock issued');
  }

  @Post('stock/reservations') @RequirePermissions('inventory.adjust')
  async reserveStock(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: ReserveStockDto) {
    return new Result(await this.stock.reserveHttp(ctx, m, dto), 'Stock reserved');
  }

  @Post('stock/reservations/:id/release') @HttpCode(200) @RequirePermissions('inventory.adjust')
  async releaseReservation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReleaseReservationDto,
  ) {
    return new Result(await this.stock.releaseReservationHttp(ctx, m, id, dto), 'Reservation released');
  }

  @Post('stock/reservations/:id/consume') @HttpCode(200) @RequirePermissions('inventory.adjust')
  async consumeReservation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConsumeReservationDto,
  ) {
    return new Result(await this.stock.consumeReservationHttp(ctx, m, id, dto), 'Reservation consumed');
  }

  // ---------------------------------------------------------------- Two-Step Transfers

  @Get('transfers') @RequirePermissions('inventory.view')
  listTransfers(@CurrentContext() ctx: RequestContext, @Query() q: ListTransfersDto) {
    return this.transfers.list(ctx, q);
  }

  @Get('transfers/:id') @RequirePermissions('inventory.view')
  getTransfer(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.transfers.get(ctx, id);
  }

  @Post('transfers') @RequirePermissions('inventory.transfer')
  async createTransfer(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateTransferDto) {
    return new Result(await this.transfers.create(ctx, m, dto), 'Stock transfer created');
  }

  @Patch('transfers/:id') @RequirePermissions('inventory.transfer')
  async updateTransfer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTransferDto,
  ) {
    return new Result(await this.transfers.update(ctx, m, id, dto), 'Stock transfer updated');
  }

  @Post('transfers/:id/dispatch') @HttpCode(200) @RequirePermissions('inventory.transfer')
  async dispatchTransfer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransferActionDto,
  ) {
    return new Result(await this.transfers.dispatch(ctx, m, id, dto), 'Stock transfer dispatched');
  }

  @Post('transfers/:id/receive') @HttpCode(200) @RequirePermissions('inventory.transfer')
  async receiveTransfer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransferActionDto,
  ) {
    return new Result(await this.transfers.receive(ctx, m, id, dto), 'Stock transfer received');
  }

  @Post('transfers/:id/cancel') @HttpCode(200) @RequirePermissions('inventory.transfer')
  async cancelTransfer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransferActionDto,
  ) {
    return new Result(await this.transfers.cancel(ctx, m, id, dto), 'Stock transfer cancelled');
  }

  // ---------------------------------------------------------------- Adjustments

  @Get('adjustments') @RequirePermissions('inventory.view')
  listAdjustments(@CurrentContext() ctx: RequestContext, @Query() q: ListAdjustmentsDto) {
    return this.adjustments.list(ctx, q);
  }

  @Get('adjustments/:id') @RequirePermissions('inventory.view')
  getAdjustment(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.adjustments.get(ctx, id);
  }

  @Post('adjustments') @RequirePermissions('inventory.adjust')
  async createAdjustment(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateAdjustmentDto) {
    return new Result(await this.adjustments.create(ctx, m, dto), 'Stock adjustment created');
  }

  @Patch('adjustments/:id') @RequirePermissions('inventory.adjust')
  async updateAdjustment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAdjustmentDto,
  ) {
    return new Result(await this.adjustments.update(ctx, m, id, dto), 'Stock adjustment updated');
  }

  @Post('adjustments/:id/submit') @HttpCode(200) @RequirePermissions('inventory.adjust')
  async submitAdjustment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustmentActionDto,
  ) {
    return new Result(await this.adjustments.submit(ctx, m, id, dto), 'Stock adjustment submitted');
  }

  @Post('adjustments/:id/approve') @HttpCode(200) @RequirePermissions('inventory.adjust.approve')
  async approveAdjustment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustmentActionDto,
  ) {
    return new Result(await this.adjustments.approve(ctx, m, id, dto), 'Stock adjustment approved and posted');
  }

  @Post('adjustments/:id/reject') @HttpCode(200) @RequirePermissions('inventory.adjust.approve')
  async rejectAdjustment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustmentActionDto,
  ) {
    return new Result(await this.adjustments.reject(ctx, m, id, dto), 'Stock adjustment rejected');
  }

  @Post('adjustments/:id/cancel') @HttpCode(200) @RequirePermissions('inventory.adjust')
  async cancelAdjustment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustmentActionDto,
  ) {
    return new Result(await this.adjustments.cancel(ctx, m, id, dto), 'Stock adjustment cancelled');
  }

  // ---------------------------------------------------------------- Reorder Levels & Reports

  @Get('reorder-levels') @RequirePermissions('inventory.view')
  listReorderLevels(@CurrentContext() ctx: RequestContext, @Query() q: ListReorderLevelsDto) {
    return this.reports.listReorderLevels(ctx, q);
  }

  @Post('reorder-levels') @RequirePermissions('inventory.products.manage')
  async createReorderLevel(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateReorderLevelDto,
  ) {
    return new Result(await this.reports.createReorderLevel(ctx, m, dto), 'Reorder level created');
  }

  @Patch('reorder-levels/:id') @RequirePermissions('inventory.products.manage')
  async updateReorderLevel(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReorderLevelDto,
  ) {
    return new Result(await this.reports.updateReorderLevel(ctx, m, id, dto), 'Reorder level updated');
  }

  @Delete('reorder-levels/:id') @HttpCode(200) @RequirePermissions('inventory.products.manage')
  async deleteReorderLevel(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.reports.deleteReorderLevel(ctx, m, id), 'Reorder level deleted');
  }

  @Get('reports/valuation') @RequirePermissions('inventory.view')
  valuationReport(@CurrentContext() ctx: RequestContext, @Query() q: ValuationReportDto) {
    return this.reports.valuationReport(ctx, q);
  }

  @Get('reports/low-stock') @RequirePermissions('inventory.view')
  lowStockReport(@CurrentContext() ctx: RequestContext, @Query() q: LowStockReportDto) {
    return this.reports.lowStockReport(ctx, q);
  }

  @Get('reports/reconcile') @RequirePermissions('inventory.view')
  reconcile(@CurrentContext() ctx: RequestContext) {
    return this.stock.reconcile(ctx);
  }
}
