import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  AwardRfqDto,
  CreateRequisitionDto,
  CreateRfqDto,
  ListRequisitionsDto,
  ListRfqsDto,
  RecordQuotationDto,
  RequisitionActionDto,
  RfqActionDto,
  UpdateRequisitionDto,
  UpdateRfqDto,
} from './dto/requisition.dto';
import { RequisitionsService } from './requisitions.service';

@ApiTags('procurement-requisitions')
@Controller('procurement')
export class RequisitionsController {
  constructor(private readonly requisitions: RequisitionsService) {}

  // ------------------------------------------------------------------ Purchase Requisitions

  @Get('requisitions') @RequirePermissions('procurement.view')
  listRequisitions(@CurrentContext() ctx: RequestContext, @Query() q: ListRequisitionsDto) {
    return this.requisitions.listRequisitions(ctx, q);
  }

  @Get('requisitions/:id') @RequirePermissions('procurement.view')
  getRequisition(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.requisitions.getRequisition(ctx, id);
  }

  @Post('requisitions') @RequirePermissions('procurement.requisitions.create')
  async createRequisition(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateRequisitionDto,
  ) {
    return new Result(await this.requisitions.createRequisition(ctx, m, dto), 'Purchase requisition created');
  }

  @Patch('requisitions/:id') @RequirePermissions('procurement.requisitions.create')
  async updateRequisition(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRequisitionDto,
  ) {
    return new Result(await this.requisitions.updateRequisition(ctx, m, id, dto), 'Purchase requisition updated');
  }

  @Post('requisitions/:id/submit') @HttpCode(200) @RequirePermissions('procurement.requisitions.create')
  async submitRequisition(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequisitionActionDto,
  ) {
    return new Result(await this.requisitions.submitRequisition(ctx, m, id, dto), 'Purchase requisition submitted');
  }

  @Post('requisitions/:id/approve') @HttpCode(200) @RequirePermissions('procurement.requisitions.approve')
  async approveRequisition(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequisitionActionDto,
  ) {
    return new Result(await this.requisitions.approveRequisition(ctx, m, id, dto), 'Purchase requisition approved');
  }

  @Post('requisitions/:id/reject') @HttpCode(200) @RequirePermissions('procurement.requisitions.approve')
  async rejectRequisition(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequisitionActionDto,
  ) {
    return new Result(await this.requisitions.rejectRequisition(ctx, m, id, dto), 'Purchase requisition rejected');
  }

  @Post('requisitions/:id/cancel') @HttpCode(200) @RequirePermissions('procurement.requisitions.create')
  async cancelRequisition(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequisitionActionDto,
  ) {
    return new Result(await this.requisitions.cancelRequisition(ctx, m, id, dto), 'Purchase requisition cancelled');
  }

  // ------------------------------------------------------------------ RFQs & Quotations

  @Get('rfqs') @RequirePermissions('procurement.view')
  listRfqs(@CurrentContext() ctx: RequestContext, @Query() q: ListRfqsDto) {
    return this.requisitions.listRfqs(ctx, q);
  }

  @Get('rfqs/:id') @RequirePermissions('procurement.view')
  getRfq(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.requisitions.getRfq(ctx, id);
  }

  @Post('rfqs') @RequirePermissions('procurement.po.manage')
  async createRfq(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateRfqDto,
  ) {
    return new Result(await this.requisitions.createRfq(ctx, m, dto), 'RFQ created');
  }

  @Patch('rfqs/:id') @RequirePermissions('procurement.po.manage')
  async updateRfq(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRfqDto,
  ) {
    return new Result(await this.requisitions.updateRfq(ctx, m, id, dto), 'RFQ updated');
  }

  @Post('rfqs/:id/close') @HttpCode(200) @RequirePermissions('procurement.po.manage')
  async closeRfq(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RfqActionDto,
  ) {
    return new Result(await this.requisitions.closeRfq(ctx, m, id, dto), 'RFQ closed');
  }

  @Post('rfqs/:id/cancel') @HttpCode(200) @RequirePermissions('procurement.po.manage')
  async cancelRfq(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RfqActionDto,
  ) {
    return new Result(await this.requisitions.cancelRfq(ctx, m, id, dto), 'RFQ cancelled');
  }

  @Post('rfqs/:id/quotations') @RequirePermissions('procurement.po.manage')
  async recordQuotation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordQuotationDto,
  ) {
    return new Result(await this.requisitions.recordQuotation(ctx, m, id, dto), 'Supplier quotation recorded');
  }

  @Get('rfqs/:id/compare') @RequirePermissions('procurement.view')
  compareQuotations(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.requisitions.compareQuotations(ctx, id);
  }

  @Post('rfqs/:id/award') @HttpCode(200) @RequirePermissions('procurement.po.manage')
  async awardRfq(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AwardRfqDto,
  ) {
    return new Result(await this.requisitions.awardRfq(ctx, m, id, dto), 'RFQ awarded');
  }
}
