import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { CrmConfigService } from './crm-config.service';
import { CrmDashboardService } from './crm-dashboard.service';
import {
  AddStageDto, CreateCodeNameDto, CreatePipelineDto, CreateScoringRuleDto, ListConfigDto, ReorderStagesDto, UpdateCodeNameDto, UpdatePipelineDto,
  UpdateScoringRuleDto, UpdateStageDto,
} from './dto/config.dto';

@ApiTags('crm-config')
@Controller('crm')
export class CrmConfigController {
  constructor(private readonly config: CrmConfigService) {}

  // ---- lead sources
  @Get('lead-sources') @RequirePermissions('crm.leads.view')
  sources(@CurrentContext() ctx: RequestContext, @Query() q: ListConfigDto) { return this.config.listSources(ctx, q); }

  @Post('lead-sources') @RequirePermissions('crm.config.manage')
  async createSource(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCodeNameDto) {
    return new Result(await this.config.createSource(ctx, m, dto), 'Lead source created');
  }

  @Patch('lead-sources/:id') @RequirePermissions('crm.config.manage')
  async updateSource(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCodeNameDto) {
    return new Result(await this.config.updateSource(ctx, m, id, dto), 'Lead source updated');
  }

  // ---- customer categories
  @Get('customer-categories') @RequirePermissions('crm.customers.view')
  categories(@CurrentContext() ctx: RequestContext, @Query() q: ListConfigDto) { return this.config.listCategories(ctx, q); }

  @Post('customer-categories') @RequirePermissions('crm.config.manage')
  async createCategory(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCodeNameDto) {
    return new Result(await this.config.createCategory(ctx, m, dto), 'Customer category created');
  }

  @Patch('customer-categories/:id') @RequirePermissions('crm.config.manage')
  async updateCategory(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCodeNameDto) {
    return new Result(await this.config.updateCategory(ctx, m, id, dto), 'Customer category updated');
  }

  // ---- scoring rules
  @Get('scoring-rules') @RequirePermissions('crm.leads.view')
  rules(@CurrentContext() ctx: RequestContext, @Query() q: ListConfigDto) { return this.config.listRules(ctx, q.includeInactive === true); }

  @Post('scoring-rules') @RequirePermissions('crm.config.manage')
  async createRule(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateScoringRuleDto) {
    return new Result(await this.config.createRule(ctx, m, dto), 'Scoring rule created');
  }

  @Patch('scoring-rules/:id') @RequirePermissions('crm.config.manage')
  async updateRule(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateScoringRuleDto) {
    return new Result(await this.config.updateRule(ctx, m, id, dto), 'Scoring rule updated');
  }

  // ---- pipelines
  @Get('pipelines') @RequirePermissions('crm.opportunities.view')
  pipelines(@CurrentContext() ctx: RequestContext, @Query() q: ListConfigDto) { return this.config.listPipelines(ctx, q.includeInactive === true); }

  @Get('pipelines/:id') @RequirePermissions('crm.opportunities.view')
  pipeline(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.config.getPipeline(ctx, id); }

  @Post('pipelines') @RequirePermissions('crm.config.manage')
  async createPipeline(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreatePipelineDto) {
    return new Result(await this.config.createPipeline(ctx, m, dto), 'Pipeline created');
  }

  @Patch('pipelines/:id') @RequirePermissions('crm.config.manage')
  async updatePipeline(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePipelineDto) {
    return new Result(await this.config.updatePipeline(ctx, m, id, dto), 'Pipeline updated');
  }

  @Post('pipelines/:id/stages') @RequirePermissions('crm.config.manage')
  async addStage(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AddStageDto) {
    return new Result(await this.config.addStage(ctx, m, id, dto), 'Stage added');
  }

  @Put('pipelines/:id/stages/order') @RequirePermissions('crm.config.manage')
  async reorder(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReorderStagesDto) {
    return new Result(await this.config.reorderStages(ctx, m, id, dto), 'Stages reordered');
  }

  @Patch('pipelines/:id/stages/:stageId') @RequirePermissions('crm.config.manage')
  async updateStage(
    @CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string,
    @Param('stageId', ParseUUIDPipe) stageId: string, @Body() dto: UpdateStageDto,
  ) {
    return new Result(await this.config.updateStage(ctx, m, id, stageId, dto), 'Stage updated');
  }
}

@ApiTags('crm-dashboard')
@Controller('crm/dashboard')
export class CrmDashboardController {
  constructor(private readonly dashboard: CrmDashboardService) {}

  @Get() @HttpCode(200) @RequirePermissions('crm.dashboard.view')
  summary(@CurrentContext() ctx: RequestContext) { return this.dashboard.summary(ctx); }
}
