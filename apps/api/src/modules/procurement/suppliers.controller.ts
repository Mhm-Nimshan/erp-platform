import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  CreateSupplierContactDto,
  CreateSupplierDto,
  ListSuppliersDto,
  UpdateSupplierContactDto,
  UpdateSupplierDto,
} from './dto/supplier.dto';
import { SuppliersService } from './suppliers.service';

@ApiTags('procurement-suppliers')
@Controller('procurement')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get('suppliers') @RequirePermissions('procurement.view')
  listSuppliers(@CurrentContext() ctx: RequestContext, @Query() q: ListSuppliersDto) {
    return this.suppliers.list(ctx, q);
  }

  @Get('suppliers/balances') @RequirePermissions('procurement.view')
  async supplierBalances(@CurrentContext() ctx: RequestContext) {
    return new Result(await this.suppliers.balances(ctx), 'Supplier balances');
  }

  @Get('suppliers/:id') @RequirePermissions('procurement.view')
  getSupplier(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.get(ctx, id);
  }

  @Post('suppliers') @RequirePermissions('procurement.suppliers.manage')
  async createSupplier(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateSupplierDto,
  ) {
    return new Result(await this.suppliers.create(ctx, m, dto), 'Supplier created');
  }

  @Patch('suppliers/:id') @RequirePermissions('procurement.suppliers.manage')
  async updateSupplier(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
  ) {
    return new Result(await this.suppliers.update(ctx, m, id, dto), 'Supplier updated');
  }

  @Delete('suppliers/:id') @HttpCode(200) @RequirePermissions('procurement.suppliers.manage')
  async deleteSupplier(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.suppliers.softDelete(ctx, m, id), 'Supplier deleted');
  }

  // ------------------------------------------------------------------ Contacts

  @Post('suppliers/:id/contacts') @RequirePermissions('procurement.suppliers.manage')
  async addContact(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSupplierContactDto,
  ) {
    return new Result(await this.suppliers.addContact(ctx, m, id, dto), 'Supplier contact added');
  }

  @Patch('suppliers/:id/contacts/:contactId') @RequirePermissions('procurement.suppliers.manage')
  async updateContact(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body() dto: UpdateSupplierContactDto,
  ) {
    return new Result(await this.suppliers.updateContact(ctx, m, id, contactId, dto), 'Supplier contact updated');
  }

  @Delete('suppliers/:id/contacts/:contactId') @HttpCode(200) @RequirePermissions('procurement.suppliers.manage')
  async deleteContact(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
  ) {
    return new Result(await this.suppliers.deleteContact(ctx, m, id, contactId), 'Supplier contact deleted');
  }
}
