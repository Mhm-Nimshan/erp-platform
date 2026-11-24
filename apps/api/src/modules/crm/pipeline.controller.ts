import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { ActivitiesService } from './activities.service';
import { CompleteActivityDto, CreateActivityDto, ListActivitiesDto, MyTasksDto, TimelineDto, UpdateActivityDto } from './dto/activity.dto';
import {
  CreateOpportunityDto, ForecastDto, ListOpportunitiesDto, LoseOpportunityDto, MoveStageDto, PipelineReportDto, UpdateOpportunityDto, WinOpportunityDto,
} from './dto/opportunity.dto';
import { OpportunitiesService } from './opportunities.service';

@ApiTags('crm-opportunities')
@Controller('crm/opportunities')
export class OpportunitiesController {
  constructor(private readonly opportunities: OpportunitiesService) {}

  @Get() @RequirePermissions('crm.opportunities.view')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListOpportunitiesDto) { return this.opportunities.list(ctx, q); }

  // fixed paths before ':id'
  @Get('report') @RequirePermissions('crm.opportunities.view')
  report(@CurrentContext() ctx: RequestContext, @Query() q: PipelineReportDto) { return this.opportunities.pipelineReport(ctx, q); }

  @Get('forecast') @RequirePermissions('crm.opportunities.view')
  forecast(@CurrentContext() ctx: RequestContext, @Query() q: ForecastDto) { return this.opportunities.forecast(ctx, q); }

  @Get(':id') @RequirePermissions('crm.opportunities.view')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.opportunities.get(ctx, id); }

  @Get(':id/history') @RequirePermissions('crm.opportunities.view')
  history(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.opportunities.stageHistory(ctx, id); }

  @Post() @RequirePermissions('crm.opportunities.manage')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateOpportunityDto) {
    return new Result(await this.opportunities.create(ctx, m, dto), 'Opportunity created');
  }

  @Patch(':id') @RequirePermissions('crm.opportunities.manage')
  async update(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateOpportunityDto) {
    return new Result(await this.opportunities.update(ctx, m, id, dto), 'Opportunity updated');
  }

  @Post(':id/move-stage') @HttpCode(200) @RequirePermissions('crm.opportunities.manage')
  async move(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MoveStageDto) {
    return new Result(await this.opportunities.moveStage(ctx, m, id, dto), 'Stage changed');
  }

  @Post(':id/win') @HttpCode(200) @RequirePermissions('crm.opportunities.manage')
  async win(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: WinOpportunityDto) {
    return new Result(await this.opportunities.win(ctx, m, id, dto), 'Opportunity won');
  }

  @Post(':id/lose') @HttpCode(200) @RequirePermissions('crm.opportunities.manage')
  async lose(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LoseOpportunityDto) {
    return new Result(await this.opportunities.lose(ctx, m, id, dto), 'Opportunity lost');
  }
}

@ApiTags('crm-activities')
@Controller('crm/activities')
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Get() @RequirePermissions('crm.activities.manage')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListActivitiesDto) { return this.activities.list(ctx, q); }

  @Get('my-tasks') @RequirePermissions('crm.activities.manage')
  myTasks(@CurrentContext() ctx: RequestContext, @Query() q: MyTasksDto) { return this.activities.myTasks(ctx, q); }

  @Get(':id') @RequirePermissions('crm.activities.manage')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.activities.get(ctx, id); }

  @Post() @RequirePermissions('crm.activities.manage')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateActivityDto) {
    return new Result(await this.activities.create(ctx, m, dto), 'Activity logged');
  }

  @Patch(':id') @RequirePermissions('crm.activities.manage')
  async update(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateActivityDto) {
    return new Result(await this.activities.update(ctx, m, id, dto), 'Activity updated');
  }

  @Post(':id/complete') @HttpCode(200) @RequirePermissions('crm.activities.manage')
  async complete(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CompleteActivityDto) {
    return new Result(await this.activities.complete(ctx, m, id, dto), 'Task completed');
  }

  @Delete(':id') @HttpCode(200) @RequirePermissions('crm.activities.manage')
  async remove(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.activities.remove(ctx, m, id), 'Activity deleted');
  }
}

/**
 * Unified timeline. The permission depends on the entity type (leads.view for a lead, support.view for a ticket ...),
 * so the service checks it; the route only requires a session.
 */
@ApiTags('crm-timeline')
@Controller('crm/timeline')
export class CrmTimelineController {
  constructor(private readonly activities: ActivitiesService) {}

  @Get() @Authenticated()
  timeline(@CurrentContext() ctx: RequestContext, @Query() q: TimelineDto) { return this.activities.timeline(ctx, q); }
}
