import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  CreateLocationDto,
  CreateWarehouseDto,
  ListLocationsDto,
  ListWarehousesDto,
  UpdateLocationDto,
  UpdateWarehouseDto,
} from './dto/warehouse.dto';
import { WarehousesService } from './warehouses.service';

@ApiTags('inventory-warehouses')
@Controller('inventory/warehouses')
export class WarehousesController {
  constructor(private readonly warehouses: WarehousesService) {}

  @Get() @RequirePermissions('inventory.view')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListWarehousesDto) {
    return this.warehouses.list(ctx, q);
  }

  @Get(':id') @RequirePermissions('inventory.view')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.warehouses.get(ctx, id);
  }

  @Post() @RequirePermissions('inventory.warehouses.manage')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateWarehouseDto) {
    return new Result(await this.warehouses.create(ctx, m, dto), 'Warehouse created');
  }

  @Patch(':id') @RequirePermissions('inventory.warehouses.manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWarehouseDto,
  ) {
    return new Result(await this.warehouses.update(ctx, m, id, dto), 'Warehouse updated');
  }

  @Get(':id/locations') @RequirePermissions('inventory.view')
  listLocations(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) warehouseId: string,
    @Query() q: ListLocationsDto,
  ) {
    return this.warehouses.listLocations(ctx, warehouseId, q);
  }

  @Post(':id/locations') @RequirePermissions('inventory.warehouses.manage')
  async createLocation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) warehouseId: string,
    @Body() dto: CreateLocationDto,
  ) {
    return new Result(await this.warehouses.createLocation(ctx, m, warehouseId, dto), 'Warehouse location created');
  }

  @Patch(':id/locations/:locationId') @RequirePermissions('inventory.warehouses.manage')
  async updateLocation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) warehouseId: string,
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: UpdateLocationDto,
  ) {
    return new Result(await this.warehouses.updateLocation(ctx, m, warehouseId, locationId, dto), 'Warehouse location updated');
  }
}
