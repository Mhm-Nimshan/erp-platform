import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import {
  AddMaterialGroupMemberDto,
  CreateConversionRuleDto,
  CreateMaterialConversionDto,
  CreateMaterialGroupDto,
  ListConversionRulesDto,
  ListFifoLayersDto,
  ListMaterialConversionsDto,
  ListMaterialGroupsDto,
  UpdateConversionRuleDto,
  UpdateMaterialGroupDto,
  UpdateMaterialGroupMemberDto,
} from './dto/material-groups.dto';
import { MaterialGroupsService } from './material-groups.service';

@ApiTags('manufacturing-materials')
@ApiBearerAuth()
@Controller('manufacturing')
export class MaterialGroupsController {
  constructor(private readonly service: MaterialGroupsService) {}

  // ---- Material Groups & Consolidated Stock ----

  @Get('material-groups')
  @RequirePermissions('manufacturing.view')
  listGroups(@CurrentContext() ctx: RequestContext, @Query() q: ListMaterialGroupsDto) {
    return this.service.listGroups(ctx, q);
  }

  @Get('material-groups/:id')
  @RequirePermissions('manufacturing.view')
  getGroup(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('warehouseId') warehouseId?: string,
  ) {
    return this.service.getGroup(ctx, id, warehouseId);
  }

  @Post('material-groups')
  @RequirePermissions('manufacturing.materials.manage')
  createGroup(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Body() dto: CreateMaterialGroupDto) {
    return this.service.createGroup(ctx, meta, dto);
  }

  @Patch('material-groups/:id')
  @RequirePermissions('manufacturing.materials.manage')
  updateGroup(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMaterialGroupDto,
  ) {
    return this.service.updateGroup(ctx, meta, id, dto);
  }

  @Post('material-groups/:id/members')
  @RequirePermissions('manufacturing.materials.manage')
  addMember(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddMaterialGroupMemberDto,
  ) {
    return this.service.addMember(ctx, meta, id, dto);
  }

  @Patch('material-groups/:id/members/:memberId')
  @RequirePermissions('manufacturing.materials.manage')
  updateMember(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body() dto: UpdateMaterialGroupMemberDto,
  ) {
    return this.service.updateMember(ctx, meta, id, memberId, dto);
  }

  @Delete('material-groups/:id/members/:memberId')
  @RequirePermissions('manufacturing.materials.manage')
  removeMember(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.service.removeMember(ctx, meta, id, memberId);
  }

  // ---- Conversion Rules ----

  @Get('conversion-rules')
  @RequirePermissions('manufacturing.view')
  listConversionRules(@CurrentContext() ctx: RequestContext, @Query() q: ListConversionRulesDto) {
    return this.service.listConversionRules(ctx, q);
  }

  @Post('conversion-rules')
  @RequirePermissions('manufacturing.materials.manage')
  createConversionRule(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: CreateConversionRuleDto,
  ) {
    return this.service.createConversionRule(ctx, meta, dto);
  }

  @Patch('conversion-rules/:id')
  @RequirePermissions('manufacturing.materials.manage')
  updateConversionRule(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateConversionRuleDto,
  ) {
    return this.service.updateConversionRule(ctx, meta, id, dto);
  }

  // ---- Physical Material Conversions ----

  @Get('conversions')
  @RequirePermissions('manufacturing.view')
  listConversions(@CurrentContext() ctx: RequestContext, @Query() q: ListMaterialConversionsDto) {
    return this.service.listConversions(ctx, q);
  }

  @Post('conversions')
  @RequirePermissions('manufacturing.materials.manage')
  createConversion(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: CreateMaterialConversionDto,
  ) {
    return this.service.createConversion(ctx, meta, dto);
  }

  @Post('conversions/:id/post')
  @RequirePermissions('manufacturing.materials.manage')
  postConversion(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.postConversion(ctx, meta, id);
  }

  // ---- FIFO Cost Layers ----

  @Get('fifo-layers')
  @RequirePermissions('manufacturing.view')
  listFifoLayers(@CurrentContext() ctx: RequestContext, @Query() q: ListFifoLayersDto) {
    return this.service.listFifoLayers(ctx, q);
  }

  @Post('fifo-layers/sync-opening')
  @RequirePermissions('manufacturing.materials.manage')
  syncOpeningFifoLayers(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata) {
    return this.service.syncOpeningFifoLayers(ctx, meta);
  }
}
