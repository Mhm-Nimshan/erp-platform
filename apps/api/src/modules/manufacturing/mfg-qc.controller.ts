import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { MfgQcService } from './mfg-qc.service';

@ApiTags('manufacturing-qc')
@ApiBearerAuth()
@Controller('manufacturing')
export class MfgQcController {
  constructor(private readonly service: MfgQcService) {}

  @Get('qc/checklists')
  @RequirePermissions('manufacturing.view')
  listChecklists(@CurrentContext() ctx: RequestContext) {
    return this.service.listChecklists(ctx);
  }

  @Post('qc/checklists')
  @RequirePermissions('manufacturing.settings.manage')
  createChecklist(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body()
    body: {
      code: string;
      name: string;
      productCategoryId?: string;
      stageId?: string;
      items: Array<{ criterion: string; isMandatory?: boolean; defectCategory?: string }>;
    },
  ) {
    return this.service.createChecklist(ctx, meta, body);
  }

  @Get('qc/inspections')
  @RequirePermissions('manufacturing.view')
  listInspections(@CurrentContext() ctx: RequestContext, @Query('workOrderId') workOrderId?: string) {
    return this.service.listInspections(ctx, workOrderId);
  }

  @Post('qc/inspections')
  @RequirePermissions('manufacturing.qc.inspect')
  recordInspection(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body()
    body: {
      workOrderId: string;
      workOrderStageId?: string;
      templateId?: string;
      inspectedQty: string;
      acceptedQty: string;
      rejectedQty: string;
      checklistResults?: Array<{ criterion: string; passed: boolean; note?: string }>;
      defectCategory?: string;
      defectNotes?: string;
      responsibleDepartmentId?: string;
      responsibleEmployeeId?: string;
    },
  ) {
    return this.service.recordInspection(ctx, meta, body);
  }

  @Get('rework')
  @RequirePermissions('manufacturing.view')
  listRework(@CurrentContext() ctx: RequestContext, @Query('status') status?: string) {
    return this.service.listReworkOrders(ctx, status);
  }

  @Post('rework/:id/complete')
  @RequirePermissions('manufacturing.rework.manage')
  completeRework(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { additionalMaterialCost?: string; additionalLaborCost?: string; notes?: string },
  ) {
    return this.service.completeRework(ctx, meta, id, body);
  }

  @Get('finished-goods')
  @RequirePermissions('manufacturing.view')
  listFinishedGoods(@CurrentContext() ctx: RequestContext, @Query('dispatchStatus') dispatchStatus?: string) {
    return this.service.listFinishedGoods(ctx, dispatchStatus);
  }

  @Post('finished-goods')
  @RequirePermissions('manufacturing.qc.inspect')
  createFinishedGoodsBatch(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body()
    body: {
      workOrderId: string;
      qcInspectionId?: string;
      serialOrBatchNo?: string;
      qty: string;
      deliveryType?: 'branch_transfer' | 'direct_customer';
      notes?: string;
    },
  ) {
    return this.service.createFinishedGoodsBatch(ctx, meta, body);
  }

  @Patch('finished-goods/:id/dispatch')
  @RequirePermissions('manufacturing.transfers.manage')
  updateDispatchStatus(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { dispatchStatus: 'in_stock' | 'reserved' | 'transferred' | 'dispatched' | 'delivered'; notes?: string },
  ) {
    return this.service.updateDispatchStatus(ctx, meta, id, body);
  }
}
