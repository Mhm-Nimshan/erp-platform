import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { BomService } from './bom.service';
import {
  AddWorkOrderCostDto,
  BomBreakdownDto,
  CompleteWorkOrderDto,
  CostingReportDto,
  CreateBomDto,
  CreateManufacturingTransferDto,
  CreateWorkOrderDto,
  ListBomsDto,
  ListManufacturingTransfersDto,
  ListWorkOrdersDto,
  UpdateBomDto,
  UpdateWorkOrderMarginDto,
  UpdateWorkOrderMaterialsDto,
  VersionActionDto,
} from './dto/manufacturing.dto';
import { ManufacturingTransfersService } from './manufacturing-transfers.service';
import { WorkOrdersService } from './work-orders.service';

@ApiTags('manufacturing')
@Controller('manufacturing')
export class ManufacturingController {
  constructor(
    private readonly boms: BomService,
    private readonly workOrders: WorkOrdersService,
    private readonly transfers: ManufacturingTransfersService,
  ) {}

  // ================================================================ Bills of Materials

  @Get('boms')
  @RequirePermissions('manufacturing.view')
  listBoms(@CurrentContext() ctx: RequestContext, @Query() q: ListBomsDto) {
    return this.boms.list(ctx, q);
  }

  @Get('boms/:id')
  @RequirePermissions('manufacturing.view')
  getBom(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.boms.get(ctx, id);
  }

  @Get('boms/:id/breakdown')
  @RequirePermissions('manufacturing.view')
  getBomBreakdown(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Query() q: BomBreakdownDto) {
    return this.boms.breakdown(ctx, id, q);
  }

  @Post('boms')
  @RequirePermissions('manufacturing.bom.manage')
  async createBom(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateBomDto) {
    return new Result(await this.boms.create(ctx, m, dto), 'Bill of materials created');
  }

  @Patch('boms/:id')
  @RequirePermissions('manufacturing.bom.manage')
  async updateBom(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBomDto,
  ) {
    return new Result(await this.boms.update(ctx, m, id, dto), 'Bill of materials updated');
  }

  // ================================================================ Work Orders

  @Get('work-orders')
  @RequirePermissions('manufacturing.view')
  listWorkOrders(@CurrentContext() ctx: RequestContext, @Query() q: ListWorkOrdersDto) {
    return this.workOrders.list(ctx, q);
  }

  @Get('work-orders/:id')
  @RequirePermissions('manufacturing.view')
  getWorkOrder(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.workOrders.get(ctx, id);
  }

  @Post('work-orders')
  @RequirePermissions('manufacturing.orders.manage')
  async createWorkOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateWorkOrderDto,
  ) {
    return new Result(await this.workOrders.create(ctx, m, dto), 'Work order created');
  }

  @Post('work-orders/:id/release')
  @HttpCode(200)
  @RequirePermissions('manufacturing.orders.manage')
  async releaseWorkOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.workOrders.release(ctx, m, id, dto), 'Work order released');
  }

  @Post('work-orders/:id/issue-materials')
  @HttpCode(200)
  @RequirePermissions('manufacturing.orders.manage')
  async issueWorkOrderMaterials(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.workOrders.issueMaterials(ctx, m, id, dto), 'Raw materials issued to work order');
  }

  @Post('work-orders/:id/costs')
  @RequirePermissions('manufacturing.orders.manage')
  async addWorkOrderCost(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddWorkOrderCostDto,
  ) {
    return new Result(await this.workOrders.addCost(ctx, m, id, dto), 'Manufacturing cost added');
  }

  @Delete('work-orders/:id/costs/:costId')
  @HttpCode(200)
  @RequirePermissions('manufacturing.orders.manage')
  async removeWorkOrderCost(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('costId', ParseUUIDPipe) costId: string,
  ) {
    return new Result(await this.workOrders.removeCost(ctx, m, id, costId), 'Manufacturing cost removed');
  }

  @Patch('work-orders/:id/margin')
  @RequirePermissions('manufacturing.orders.manage')
  async updateWorkOrderMargin(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWorkOrderMarginDto,
  ) {
    return new Result(await this.workOrders.updateMargin(ctx, m, id, dto), 'Work order profit margin updated');
  }

  @Patch('work-orders/:id/materials')
  @RequirePermissions('manufacturing.orders.manage')
  async updateWorkOrderMaterials(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWorkOrderMaterialsDto,
  ) {
    return new Result(await this.workOrders.updateMaterials(ctx, m, id, dto), 'Work order planned materials updated');
  }

  @Post('work-orders/:id/complete')
  @HttpCode(200)
  @RequirePermissions('manufacturing.orders.manage')
  async completeWorkOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteWorkOrderDto,
  ) {
    return new Result(await this.workOrders.complete(ctx, m, id, dto), 'Work order completed and finished goods received');
  }

  @Post('work-orders/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('manufacturing.orders.manage')
  async cancelWorkOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.workOrders.cancel(ctx, m, id, dto), 'Work order cancelled');
  }

  // ================================================================ Finished-Goods Transfers

  @Get('transfers')
  @RequirePermissions('manufacturing.view')
  listTransfers(@CurrentContext() ctx: RequestContext, @Query() q: ListManufacturingTransfersDto) {
    return this.transfers.list(ctx, q);
  }

  @Get('transfers/:id')
  @RequirePermissions('manufacturing.view')
  getTransfer(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.transfers.get(ctx, id);
  }

  @Post('work-orders/:id/transfers')
  @RequirePermissions('manufacturing.orders.manage')
  async createTransfer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateManufacturingTransferDto,
  ) {
    return new Result(await this.transfers.createFromWorkOrder(ctx, m, id, dto), 'Finished goods transfer created');
  }

  @Post('transfers/:id/dispatch')
  @HttpCode(200)
  @RequirePermissions('manufacturing.orders.manage')
  async dispatchTransfer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.transfers.dispatch(ctx, m, id, dto), 'Finished goods transfer dispatched');
  }

  @Post('transfers/:id/receive')
  @HttpCode(200)
  @RequirePermissions('manufacturing.orders.manage')
  async receiveTransfer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.transfers.receive(ctx, m, id, dto), 'Finished goods transfer received');
  }

  @Post('transfers/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('manufacturing.orders.manage')
  async cancelTransfer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionActionDto,
  ) {
    return new Result(await this.transfers.cancel(ctx, m, id, dto), 'Finished goods transfer cancelled');
  }

  // ================================================================ Reports

  @Get('reports/costing')
  @RequirePermissions('manufacturing.view')
  costingReport(@CurrentContext() ctx: RequestContext, @Query() q: CostingReportDto) {
    return this.workOrders.costingReport(ctx, q);
  }
}
