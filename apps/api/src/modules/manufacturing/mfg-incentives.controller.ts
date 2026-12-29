import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { MfgIncentivesService } from './mfg-incentives.service';

@ApiTags('manufacturing-incentives')
@ApiBearerAuth()
@Controller('manufacturing')
export class MfgIncentivesController {
  constructor(private readonly service: MfgIncentivesService) {}

  @Get('targets')
  @RequirePermissions('manufacturing.view')
  listTargets(@CurrentContext() ctx: RequestContext, @Query('includeInactive') includeInactive?: string) {
    return this.service.listTargetRules(ctx, includeInactive === 'true');
  }

  @Post('targets')
  @RequirePermissions('manufacturing.targets.manage')
  createTarget(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body()
    body: {
      code: string;
      name: string;
      effectiveFrom: string;
      effectiveTo?: string;
      employeeId?: string;
      teamId?: string;
      departmentId?: string;
      productId?: string;
      variantId?: string;
      productConfiguration?: string;
      stageId?: string;
      ruleType?: 'progressive_slab' | 'piece_rate' | 'fixed_bonus';
      setEquivalentFactor?: string;
      partialCompletionRule?: 'pro_rata' | 'threshold_only' | 'none';
      partialThresholdPct?: string;
      teamSplitMethod?: 'equal' | 'by_weight' | 'leader_bonus';
      requireQcApproval?: boolean;
      complexityMultiplier?: string;
      currency?: string;
      slabs: Array<{ slabOrder: number; fromSet: string; toSet?: string | null; incentivePerSet: string }>;
    },
  ) {
    return this.service.createTargetRule(ctx, meta, body);
  }

  @Get('incentives')
  @RequirePermissions('manufacturing.view')
  listIncentives(
    @CurrentContext() ctx: RequestContext,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('employeeId') employeeId?: string,
    @Query('status') status?: string,
  ) {
    return this.service.listIncentives(ctx, { from, to, employeeId, status });
  }

  @Post('incentives/calculate')
  @RequirePermissions('manufacturing.assignments.manage')
  calculateIncentive(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() body: { assignmentId: string; targetRuleId: string; workDate?: string },
  ) {
    return this.service.calculateForAssignment(ctx, meta, body);
  }

  @Post('incentives/:id/decide')
  @RequirePermissions('manufacturing.incentives.approve')
  decideIncentive(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { action: 'approve' | 'reject'; adjustmentAmount?: string; adjustmentReason?: string },
  ) {
    return this.service.approveOrAdjustIncentive(ctx, meta, id, body);
  }

  @Get('incentives/daily-earnings')
  @RequirePermissions('manufacturing.view')
  getDailyEarnings(@CurrentContext() ctx: RequestContext, @Query('date') date?: string) {
    const targetDate = date || new Date().toISOString().slice(0, 10);
    return this.service.getDailyEarningsSheet(ctx, targetDate);
  }

  @Post('incentives/post-to-payroll')
  @RequirePermissions('manufacturing.incentives.approve')
  postToPayroll(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() body: { payrollRunId: string; from: string; to: string },
  ) {
    return this.service.postIncentivesToPayrollRun(ctx, meta, body);
  }
}
