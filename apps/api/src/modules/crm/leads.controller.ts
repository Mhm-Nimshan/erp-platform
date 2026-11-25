import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { PageQueryDto } from '../../common/http/pagination';
import { Result } from '../../common/http/api-response';
import { CustomersService } from './customers.service';
import {
  ArchiveCustomerDto, CreateCustomerDto, CustomerAddressDto, CustomerContactDto, CustomerStatusDto, ListCustomersDto, UpdateContactDto, UpdateCustomerDto,
} from './dto/customer.dto';
import { ConvertLeadDto, CreateLeadDto, DuplicateCheckDto, LeadStatusDto, ListLeadsDto, UpdateLeadDto } from './dto/lead.dto';
import { LeadsService } from './leads.service';

@ApiTags('crm-leads')
@Controller('crm/leads')
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get() @RequirePermissions('crm.leads.view')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListLeadsDto) { return this.leads.list(ctx, q); }

  // fixed paths before ':id'
  @Get('duplicates') @RequirePermissions('crm.leads.view')
  duplicates(@CurrentContext() ctx: RequestContext, @Query() q: DuplicateCheckDto) { return this.leads.check(ctx, q); }

  @Post('rescore') @HttpCode(200) @RequirePermissions('crm.config.manage')
  async rescore(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata) {
    return new Result(await this.leads.rescoreAll(ctx, m), 'Lead scores recalculated');
  }

  @Get(':id') @RequirePermissions('crm.leads.view')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.leads.get(ctx, id); }

  @Get(':id/history') @RequirePermissions('crm.leads.view')
  history(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.leads.historyOf(ctx, id); }

  @Post() @RequirePermissions('crm.leads.create')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateLeadDto) {
    return new Result(await this.leads.create(ctx, m, dto), 'Lead created');
  }

  @Patch(':id') @RequirePermissions('crm.leads.update')
  async update(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLeadDto) {
    return new Result(await this.leads.update(ctx, m, id, dto), 'Lead updated');
  }

  @Post(':id/status') @HttpCode(200) @RequirePermissions('crm.leads.update')
  async status(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LeadStatusDto) {
    return new Result(await this.leads.setStatus(ctx, m, id, dto), 'Lead status changed');
  }

  @Post(':id/convert') @HttpCode(200) @RequirePermissions('crm.leads.convert')
  async convert(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ConvertLeadDto) {
    return new Result(await this.leads.convert(ctx, m, id, dto), 'Lead converted');
  }
}

@ApiTags('crm-customers')
@Controller('crm/customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get() @RequirePermissions('crm.customers.view')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListCustomersDto) { return this.customers.list(ctx, q); }

  @Get(':id') @RequirePermissions('crm.customers.view')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.customers.get(ctx, id); }

  @Get(':id/timeline') @RequirePermissions('crm.customers.view')
  timeline(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Query() q: PageQueryDto) { return this.customers.timeline(ctx, id, q); }

  @Post() @RequirePermissions('crm.customers.create')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCustomerDto) {
    return new Result(await this.customers.create(ctx, m, dto), 'Customer created');
  }

  @Patch(':id') @RequirePermissions('crm.customers.update')
  async update(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCustomerDto) {
    return new Result(await this.customers.update(ctx, m, id, dto), 'Customer updated');
  }

  @Post(':id/status') @HttpCode(200) @RequirePermissions('crm.customers.update')
  async status(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CustomerStatusDto) {
    return new Result(await this.customers.setStatus(ctx, m, id, dto), 'Customer status changed');
  }

  @Post(':id/archive') @HttpCode(200) @RequirePermissions('crm.customers.archive')
  async archive(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ArchiveCustomerDto) {
    return new Result(await this.customers.archive(ctx, m, id, dto), 'Customer archived');
  }

  @Post(':id/restore') @HttpCode(200) @RequirePermissions('crm.customers.archive')
  async restore(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ArchiveCustomerDto) {
    return new Result(await this.customers.restore(ctx, m, id, dto), 'Customer restored');
  }

  @Put(':id/addresses') @RequirePermissions('crm.customers.update')
  async setAddress(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CustomerAddressDto) {
    return new Result(await this.customers.setAddress(ctx, m, id, dto), 'Address saved');
  }

  @Delete(':id/addresses/:type') @HttpCode(200) @RequirePermissions('crm.customers.update')
  async removeAddress(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Param('type') type: string) {
    return new Result(await this.customers.removeAddress(ctx, m, id, type), 'Address removed');
  }

  @Post(':id/contacts') @RequirePermissions('crm.customers.update')
  async addContact(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CustomerContactDto) {
    return new Result(await this.customers.addContact(ctx, m, id, dto), 'Contact added');
  }

  @Patch(':id/contacts/:contactId') @RequirePermissions('crm.customers.update')
  async updateContact(
    @CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string, @Body() dto: UpdateContactDto,
  ) {
    return new Result(await this.customers.updateContact(ctx, m, id, contactId, dto), 'Contact updated');
  }

  @Post(':id/contacts/:contactId/primary') @HttpCode(200) @RequirePermissions('crm.customers.update')
  async primary(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Param('contactId', ParseUUIDPipe) contactId: string) {
    return new Result(await this.customers.setPrimaryContact(ctx, m, id, contactId), 'Primary contact changed');
  }

  @Delete(':id/contacts/:contactId') @HttpCode(200) @RequirePermissions('crm.customers.update')
  async removeContact(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Param('contactId', ParseUUIDPipe) contactId: string) {
    return new Result(await this.customers.removeContact(ctx, m, id, contactId), 'Contact removed');
  }
}
