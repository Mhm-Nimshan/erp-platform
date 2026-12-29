import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import {
  BranchSubmitOrderInput,
  MfgPlanningService,
  ScheduleOrderInput,
  SplitOrderInput,
  TransitionOrderInput,
  UpsertCapacityInput,
} from './mfg-planning.service';

@ApiTags('manufacturing-planning')
@ApiBearerAuth()
@Controller('manufacturing')
export class MfgPlanningController {
  constructor(private readonly service: MfgPlanningService) {}

  @Post('boms/:id/new-version')
  @RequirePermissions('manufacturing.bom.manage')
  createBomVersion(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    body: {
      configurationCode?: string;
      setEquivalent?: string;
      workflowTemplateId?: string;
      effectiveFrom?: string;
      notes?: string;
    },
  ) {
    return this.service.createBomVersion(ctx, meta, id, body);
  }

  @Post('boms/:id/approve')
  @RequirePermissions('manufacturing.bom.approve')
  approveBom(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.approveBom(ctx, meta, id);
  }

  @Post('orders/branch-submit')
  @RequirePermissions('manufacturing.orders.create')
  submitBranchOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() body: BranchSubmitOrderInput,
  ) {
    return this.service.submitBranchOrder(ctx, meta, body);
  }

  @Post('orders/:id/transition')
  @RequirePermissions('manufacturing.orders.manage')
  transitionOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: TransitionOrderInput,
  ) {
    return this.service.transitionStatus(ctx, meta, id, body);
  }

  @Post('orders/:id/schedule')
  @RequirePermissions('manufacturing.schedule.manage')
  scheduleOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ScheduleOrderInput,
  ) {
    return this.service.scheduleOrder(ctx, meta, id, body);
  }

  @Post('orders/:id/split')
  @RequirePermissions('manufacturing.schedule.manage')
  splitOrder(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SplitOrderInput,
  ) {
    return this.service.splitOrder(ctx, meta, id, body);
  }

  @Get('planning/board')
  @RequirePermissions('manufacturing.view')
  getPlanningBoard(
    @CurrentContext() ctx: RequestContext,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('branchId') branchId?: string,
    @Query('priority') priority?: string,
    @Query('status') status?: string,
  ) {
    return this.service.getPlanningBoard(ctx, { from, to, branchId, priority, status });
  }

  @Put('planning/capacity')
  @RequirePermissions('manufacturing.schedule.manage')
  upsertCapacity(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() body: UpsertCapacityInput,
  ) {
    return this.service.upsertCapacity(ctx, meta, body);
  }
}
