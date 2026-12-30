import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { AssignRoleDto, CreateUserDto, ListUsersDto, SetUserPermissionsDto, UpdateUserDto } from './dto/user.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get() @RequirePermissions('users.view')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListUsersDto) {
    return this.users.list(ctx, q);
  }

  @Get(':id') @RequirePermissions('users.view')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(ctx, id);
  }

  @Post() @RequirePermissions('users.create')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Body() dto: CreateUserDto) {
    return new Result(await this.users.create(ctx, meta, dto), 'User created');
  }

  @Patch(':id') @RequirePermissions('users.update')
  async update(
    @CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto,
  ) {
    return new Result(await this.users.update(ctx, meta, id, dto), 'User updated');
  }

  /** Removes the user's access to the active company and ends their sessions there. */
  @Post(':id/remove-access') @HttpCode(200) @RequirePermissions('users.deactivate')
  async removeAccess(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    await this.users.removeAccess(ctx, meta, id);
    return new Result(null, 'Access removed');
  }

  @Get(':id/permissions') @RequirePermissions('platform.access.manage')
  permissions(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.getPermissions(ctx, id);
  }

  @Put(':id/permissions') @RequirePermissions('platform.access.manage')
  async setPermissions(
    @CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetUserPermissionsDto,
  ) {
    return new Result(await this.users.setPermissions(ctx, meta, id, dto), 'Permissions updated');
  }

  @Post(':id/assignments') @RequirePermissions('roles.manage')
  async assign(
    @CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string, @Body() dto: AssignRoleDto,
  ) {
    return new Result(await this.users.addAssignment(ctx, meta, id, dto), 'Role assigned');
  }

  @Delete(':id/assignments/:assignmentId') @HttpCode(200) @RequirePermissions('roles.manage')
  async unassign(
    @CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string, @Param('assignmentId', ParseUUIDPipe) assignmentId: string,
  ) {
    return new Result(await this.users.removeAssignment(ctx, meta, id, assignmentId), 'Role removed');
  }
}
