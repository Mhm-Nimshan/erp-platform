import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { CreateAddressDto, CreateEmployeeDto, EmergencyContactDto, ListEmployeesDto, SelfUpdateDto, TerminateEmployeeDto, UpdateEmployeeDto } from './dto/employee.dto';
import { EmployeesService } from './employees.service';

@ApiTags('employees')
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get() @RequirePermissions('employees.view')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListEmployeesDto) { return this.employees.list(ctx, q); }

  // fixed paths before ':id'
  @Get('org-chart') @RequirePermissions('employees.view')
  orgChart(@CurrentContext() ctx: RequestContext) { return this.employees.orgChart(ctx); }

  @Get(':id') @RequirePermissions('employees.view')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.employees.get(ctx, id); }

  @Get(':id/history') @RequirePermissions('employees.view')
  history(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.employees.history(ctx, id); }

  @Post() @RequirePermissions('employees.create')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateEmployeeDto) {
    return new Result(await this.employees.create(ctx, m, dto), 'Employee created');
  }

  @Patch(':id') @RequirePermissions('employees.update')
  async update(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEmployeeDto) {
    return new Result(await this.employees.update(ctx, m, id, dto), 'Employee updated');
  }

  @Post(':id/terminate') @HttpCode(200) @RequirePermissions('employees.terminate')
  async terminate(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TerminateEmployeeDto) {
    return new Result(await this.employees.terminate(ctx, m, id, dto), dto.type === 'resigned' ? 'Resignation recorded' : 'Employee terminated');
  }

  @Put(':id/addresses') @RequirePermissions('employees.update')
  async setAddress(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateAddressDto) {
    return new Result(await this.employees.setAddress(ctx, m, id, dto), 'Address saved');
  }

  @Delete(':id/addresses/:type') @HttpCode(200) @RequirePermissions('employees.update')
  async removeAddress(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Param('type') type: string) {
    return new Result(await this.employees.removeAddress(ctx, m, id, type), 'Address removed');
  }

  @Post(':id/emergency-contacts') @RequirePermissions('employees.update')
  async addContact(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EmergencyContactDto) {
    return new Result(await this.employees.addContact(ctx, m, id, dto), 'Emergency contact added');
  }

  @Delete(':id/emergency-contacts/:contactId') @HttpCode(200) @RequirePermissions('employees.update')
  async removeContact(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Param('contactId', ParseUUIDPipe) contactId: string) {
    return new Result(await this.employees.removeContact(ctx, m, id, contactId), 'Emergency contact removed');
  }
}

/** Employee self-service: the caller's own record only (resolved from their login, never from a client-supplied id). */
@ApiTags('employee-self-service')
@Controller('me/employee')
export class MyEmployeeController {
  constructor(private readonly employees: EmployeesService) {}

  @Get() @RequirePermissions('ess.access')
  me(@CurrentContext() ctx: RequestContext) { return this.employees.me(ctx); }

  @Patch() @RequirePermissions('ess.access')
  async update(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: SelfUpdateDto) {
    return new Result(await this.employees.updateMe(ctx, m, dto), 'Profile updated');
  }

  @Put('addresses') @RequirePermissions('ess.access')
  async setAddress(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateAddressDto) {
    return new Result(await this.employees.setAddress(self(ctx), m, await this.employees.ownEmployeeId(ctx), dto), 'Address saved');
  }

  @Post('emergency-contacts') @RequirePermissions('ess.access')
  async addContact(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: EmergencyContactDto) {
    return new Result(await this.employees.addContact(self(ctx), m, await this.employees.ownEmployeeId(ctx), dto), 'Emergency contact added');
  }

  @Delete('emergency-contacts/:contactId') @HttpCode(200) @RequirePermissions('ess.access')
  async removeContact(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('contactId', ParseUUIDPipe) contactId: string) {
    return new Result(await this.employees.removeContact(self(ctx), m, await this.employees.ownEmployeeId(ctx), contactId), 'Emergency contact removed');
  }
}

/**
 * Self-service acts on the caller's own record, so branch restrictions and sensitive-data rights of their role are
 * irrelevant: scope to the whole company (it is their own row) and drop sensitive-data permission.
 */
const self = (ctx: RequestContext): RequestContext => ({ ...ctx, branchIds: null, permissions: new Set() });
