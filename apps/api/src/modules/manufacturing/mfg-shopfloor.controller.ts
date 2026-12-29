import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { MfgShopfloorService } from './mfg-shopfloor.service';

@ApiTags('manufacturing-shopfloor')
@ApiBearerAuth()
@Controller('manufacturing')
export class MfgShopfloorController {
  constructor(private readonly service: MfgShopfloorService) {}

  @Get('teams')
  @RequirePermissions('manufacturing.view')
  listTeams(@CurrentContext() ctx: RequestContext, @Query('departmentId') departmentId?: string) {
    return this.service.listTeams(ctx, departmentId);
  }

  @Post('teams')
  @RequirePermissions('manufacturing.assignments.manage')
  createTeam(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body()
    body: {
      departmentId: string;
      code: string;
      name: string;
      leaderEmployeeId?: string;
      members?: Array<{ employeeId: string; shareWeight?: string }>;
    },
  ) {
    return this.service.createTeam(ctx, meta, body);
  }

  @Get('assignments')
  @RequirePermissions('manufacturing.view')
  listAssignments(
    @CurrentContext() ctx: RequestContext,
    @Query('date') date?: string,
    @Query('workOrderId') workOrderId?: string,
    @Query('employeeId') employeeId?: string,
    @Query('departmentId') departmentId?: string,
  ) {
    return this.service.listAssignments(ctx, { date, workOrderId, employeeId, departmentId });
  }

  @Post('assignments')
  @RequirePermissions('manufacturing.assignments.manage')
  createAssignment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body()
    body: {
      workOrderId: string;
      workOrderStageId: string;
      assignedDate: string;
      employeeId?: string;
      teamId?: string;
      targetQty: string;
      setEquivalent?: string;
      notes?: string;
      allowOverload?: boolean;
    },
  ) {
    return this.service.createAssignment(ctx, meta, body);
  }

  @Get('shopfloor/queue')
  @RequirePermissions('manufacturing.view')
  getShopfloorQueue(
    @CurrentContext() ctx: RequestContext,
    @Query('departmentId') departmentId?: string,
    @Query('status') status?: string,
    @Query('qrCode') qrCode?: string,
  ) {
    return this.service.getShopfloorQueue(ctx, { departmentId, status, qrCode });
  }

  @Post('shopfloor/stages/:stageId/action')
  @RequirePermissions('manufacturing.shopfloor.execute')
  performStageAction(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('stageId', ParseUUIDPipe) stageId: string,
    @Body()
    body: {
      eventType:
        | 'start'
        | 'pause'
        | 'resume'
        | 'output'
        | 'material_request'
        | 'shortage'
        | 'wastage'
        | 'defect'
        | 'transfer_next';
      qty?: string;
      assignmentId?: string;
      notes?: string;
    },
  ) {
    return this.service.performStageAction(ctx, meta, stageId, body);
  }
}
