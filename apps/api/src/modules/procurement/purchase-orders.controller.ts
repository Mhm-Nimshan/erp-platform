import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  CreatePurchaseOrderDto,
  ListPurchaseOrdersDto,
  PurchaseOrderActionDto,
  RevisePurchaseOrderDto,
  UpdatePurchaseOrderDto,
} from './dto/purchase-order.dto';
import { PurchaseOrdersService } from './purchase-orders.service';

@ApiTags('procurement-orders')
@Controller('procurement')
export class PurchaseOrdersController {
  constructor(private readonly orders: PurchaseOrdersService) {}

  @Get('purchase-orders') @RequirePermissions('procurement.view')
  listPurchaseOrders(@CurrentContext() ctx: RequestContext, @Query() q: ListPurchaseOrdersDto) {
    return this.orders.list(ctx, q);
  }

  @Get('purchase-orders/:id') @RequirePermissions('procurement.view')
  getPurchaseOrder(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(ctx, id);
  }

  @Post('purchase-orders') @RequirePermissions('procurement.po.manage')
  async createPurchaseOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreatePurchaseOrderDto,
  ) {
    return new Result(await this.orders.create(ctx, m, dto), 'Purchase order created');
  }

  @Patch('purchase-orders/:id') @RequirePermissions('procurement.po.manage')
  async updatePurchaseOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseOrderDto,
  ) {
    return new Result(await this.orders.update(ctx, m, id, dto), 'Purchase order updated');
  }

  @Post('purchase-orders/:id/revise') @HttpCode(200) @RequirePermissions('procurement.po.manage')
  async revisePurchaseOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RevisePurchaseOrderDto,
  ) {
    return new Result(await this.orders.revise(ctx, m, id, dto), 'Purchase order revised');
  }

  @Post('purchase-orders/:id/submit') @HttpCode(200) @RequirePermissions('procurement.po.manage')
  async submitPurchaseOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseOrderActionDto,
  ) {
    return new Result(await this.orders.submit(ctx, m, id, dto), 'Purchase order submitted');
  }

  @Post('purchase-orders/:id/approve') @HttpCode(200) @RequirePermissions('procurement.po.approve')
  async approvePurchaseOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseOrderActionDto,
  ) {
    return new Result(await this.orders.approve(ctx, m, id, dto), 'Purchase order approved');
  }

  @Post('purchase-orders/:id/reject') @HttpCode(200) @RequirePermissions('procurement.po.approve')
  async rejectPurchaseOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseOrderActionDto,
  ) {
    return new Result(await this.orders.reject(ctx, m, id, dto), 'Purchase order rejected');
  }

  @Post('purchase-orders/:id/cancel') @HttpCode(200) @RequirePermissions('procurement.po.manage')
  async cancelPurchaseOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseOrderActionDto,
  ) {
    return new Result(await this.orders.cancel(ctx, m, id, dto), 'Purchase order cancelled');
  }

  @Post('purchase-orders/:id/close') @HttpCode(200) @RequirePermissions('procurement.po.manage')
  async closePurchaseOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseOrderActionDto,
  ) {
    return new Result(await this.orders.close(ctx, m, id, dto), 'Purchase order closed');
  }
}
