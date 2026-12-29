import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import {
  CreateMfgDepartmentDto,
  CreateMfgStageDto,
  CreateMfgWorkflowTemplateDto,
  CustomFieldEntity,
  UpdateMfgDepartmentDto,
  UpdateMfgStageDto,
  UpdateMfgWorkflowTemplateDto,
  UpsertMfgCustomFieldDto,
  UpsertMfgStatusConfigDto,
} from './dto/mfg-config.dto';
import { MfgConfigService } from './mfg-config.service';

@ApiTags('manufacturing-config')
@ApiBearerAuth()
@Controller('manufacturing/config')
export class MfgConfigController {
  constructor(private readonly service: MfgConfigService) {}

  @Post('seed-defaults')
  @RequirePermissions('manufacturing.settings.manage')
  seedDefaults(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata) {
    return this.service.seedFurnitureDefaults(ctx, meta);
  }

  // ---- Departments ----

  @Get('departments')
  @RequirePermissions('manufacturing.view')
  listDepartments(@CurrentContext() ctx: RequestContext, @Query('includeInactive') includeInactive?: string) {
    return this.service.listDepartments(ctx, includeInactive === 'true');
  }

  @Post('departments')
  @RequirePermissions('manufacturing.settings.manage')
  createDepartment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: CreateMfgDepartmentDto,
  ) {
    return this.service.createDepartment(ctx, meta, dto);
  }

  @Patch('departments/:id')
  @RequirePermissions('manufacturing.settings.manage')
  updateDepartment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMfgDepartmentDto,
  ) {
    return this.service.updateDepartment(ctx, meta, id, dto);
  }

  // ---- Stages ----

  @Get('stages')
  @RequirePermissions('manufacturing.view')
  listStages(
    @CurrentContext() ctx: RequestContext,
    @Query('departmentId') departmentId?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.service.listStages(ctx, departmentId, includeInactive === 'true');
  }

  @Post('stages')
  @RequirePermissions('manufacturing.settings.manage')
  createStage(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: CreateMfgStageDto,
  ) {
    return this.service.createStage(ctx, meta, dto);
  }

  @Patch('stages/:id')
  @RequirePermissions('manufacturing.settings.manage')
  updateStage(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMfgStageDto,
  ) {
    return this.service.updateStage(ctx, meta, id, dto);
  }

  // ---- Workflow Templates ----

  @Get('workflow-templates')
  @RequirePermissions('manufacturing.view')
  listWorkflowTemplates(@CurrentContext() ctx: RequestContext, @Query('includeInactive') includeInactive?: string) {
    return this.service.listWorkflowTemplates(ctx, includeInactive === 'true');
  }

  @Post('workflow-templates')
  @RequirePermissions('manufacturing.settings.manage')
  createWorkflowTemplate(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: CreateMfgWorkflowTemplateDto,
  ) {
    return this.service.createWorkflowTemplate(ctx, meta, dto);
  }

  @Patch('workflow-templates/:id')
  @RequirePermissions('manufacturing.settings.manage')
  updateWorkflowTemplate(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMfgWorkflowTemplateDto,
  ) {
    return this.service.updateWorkflowTemplate(ctx, meta, id, dto);
  }

  // ---- Status Configs ----

  @Get('statuses')
  @RequirePermissions('manufacturing.view')
  listStatuses(@CurrentContext() ctx: RequestContext) {
    return this.service.listStatusConfigs(ctx);
  }

  @Put('statuses')
  @RequirePermissions('manufacturing.settings.manage')
  upsertStatus(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: UpsertMfgStatusConfigDto,
  ) {
    return this.service.upsertStatusConfig(ctx, meta, dto);
  }

  // ---- Custom Fields ----

  @Get('custom-fields')
  @RequirePermissions('manufacturing.view')
  listCustomFields(@CurrentContext() ctx: RequestContext, @Query('entityType') entityType?: CustomFieldEntity) {
    return this.service.listCustomFields(ctx, entityType);
  }

  @Put('custom-fields')
  @RequirePermissions('manufacturing.settings.manage')
  upsertCustomField(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: UpsertMfgCustomFieldDto,
  ) {
    return this.service.upsertCustomField(ctx, meta, dto);
  }
}
