import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { CreateRoleDto, ListRolesDto, UpdateRoleDto } from './dto/role.dto';
import { RolesService } from './roles.service';

@ApiTags('roles')
@Controller()
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('permissions') @RequirePermissions('roles.view')
  permissions() {
    return this.roles.listPermissions();
  }

  @Get('roles') @RequirePermissions('roles.view')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListRolesDto) {
    return this.roles.list(ctx, q);
  }

  @Get('roles/:id') @RequirePermissions('roles.view')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.roles.get(ctx, id);
  }

  @Post('roles') @RequirePermissions('roles.manage')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Body() dto: CreateRoleDto) {
    return new Result(await this.roles.create(ctx, meta, dto), 'Role created');
  }

  @Patch('roles/:id') @RequirePermissions('roles.manage')
  async update(
    @CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoleDto,
  ) {
    return new Result(await this.roles.update(ctx, meta, id, dto), 'Role updated');
  }

  @Post('roles/:id/reset') @HttpCode(200) @RequirePermissions('platform.access.manage')
  async reset(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.roles.reset(ctx, meta, id), 'Role reset to its default permissions');
  }

  @Delete('roles/:id') @HttpCode(200) @RequirePermissions('roles.manage')
  async remove(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    await this.roles.remove(ctx, meta, id);
    return new Result(null, 'Role deleted');
  }
}
