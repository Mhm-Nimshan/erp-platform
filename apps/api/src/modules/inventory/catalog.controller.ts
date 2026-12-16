import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { CatalogService } from './catalog.service';
import {
  CreateBarcodeDto,
  CreateCategoryDto,
  CreateProductDto,
  CreateUnitConversionDto,
  CreateUnitDto,
  CreateVariantDto,
  ListCategoriesDto,
  ListProductsDto,
  ListUnitsDto,
  UpdateCategoryDto,
  UpdateProductDto,
  UpdateUnitDto,
  UpdateVariantDto,
} from './dto/catalog.dto';

@ApiTags('inventory-catalog')
@Controller('inventory')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  // ---------------------------------------------------------------- Categories

  @Get('categories') @RequirePermissions('inventory.view')
  listCategories(@CurrentContext() ctx: RequestContext, @Query() q: ListCategoriesDto) {
    return this.catalog.listCategories(ctx, q);
  }

  @Get('categories/tree') @RequirePermissions('inventory.view')
  categoryTree(@CurrentContext() ctx: RequestContext, @Query('includeInactive') includeInactive?: string) {
    return this.catalog.categoryTree(ctx, includeInactive === 'true');
  }

  @Get('categories/:id') @RequirePermissions('inventory.view')
  getCategory(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getCategory(ctx, id);
  }

  @Post('categories') @RequirePermissions('inventory.products.manage')
  async createCategory(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCategoryDto) {
    return new Result(await this.catalog.createCategory(ctx, m, dto), 'Category created');
  }

  @Patch('categories/:id') @RequirePermissions('inventory.products.manage')
  async updateCategory(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return new Result(await this.catalog.updateCategory(ctx, m, id, dto), 'Category updated');
  }

  @Delete('categories/:id') @HttpCode(200) @RequirePermissions('inventory.products.manage')
  async deleteCategory(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.catalog.deleteCategory(ctx, m, id), 'Category deleted');
  }

  // ---------------------------------------------------------------- Units & Conversions

  @Get('units') @RequirePermissions('inventory.view')
  listUnits(@CurrentContext() ctx: RequestContext, @Query() q: ListUnitsDto) {
    return this.catalog.listUnits(ctx, q);
  }

  @Post('units') @RequirePermissions('inventory.products.manage')
  async createUnit(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateUnitDto) {
    return new Result(await this.catalog.createUnit(ctx, m, dto), 'Unit created');
  }

  @Patch('units/:id') @RequirePermissions('inventory.products.manage')
  async updateUnit(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUnitDto,
  ) {
    return new Result(await this.catalog.updateUnit(ctx, m, id, dto), 'Unit updated');
  }

  @Delete('units/:id') @HttpCode(200) @RequirePermissions('inventory.products.manage')
  async deleteUnit(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.catalog.deleteUnit(ctx, m, id), 'Unit deleted');
  }

  @Get('unit-conversions') @RequirePermissions('inventory.view')
  listUnitConversions(@CurrentContext() ctx: RequestContext) {
    return this.catalog.listUnitConversions(ctx);
  }

  @Post('unit-conversions') @RequirePermissions('inventory.products.manage')
  async createUnitConversion(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateUnitConversionDto,
  ) {
    return new Result(await this.catalog.createUnitConversion(ctx, m, dto), 'Unit conversion created');
  }

  @Delete('unit-conversions/:id') @HttpCode(200) @RequirePermissions('inventory.products.manage')
  async deleteUnitConversion(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.catalog.deleteUnitConversion(ctx, m, id), 'Unit conversion deleted');
  }

  // ---------------------------------------------------------------- Products

  @Get('products') @RequirePermissions('inventory.view')
  listProducts(@CurrentContext() ctx: RequestContext, @Query() q: ListProductsDto) {
    return this.catalog.listProducts(ctx, q);
  }

  @Get('products/:id') @RequirePermissions('inventory.view')
  getProduct(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getProduct(ctx, id);
  }

  @Post('products') @RequirePermissions('inventory.products.manage')
  async createProduct(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateProductDto) {
    return new Result(await this.catalog.createProduct(ctx, m, dto), 'Product created');
  }

  @Patch('products/:id') @RequirePermissions('inventory.products.manage')
  async updateProduct(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return new Result(await this.catalog.updateProduct(ctx, m, id, dto), 'Product updated');
  }

  @Delete('products/:id') @HttpCode(200) @RequirePermissions('inventory.products.manage')
  async deleteProduct(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.catalog.deleteProduct(ctx, m, id), 'Product deleted');
  }

  // ---------------------------------------------------------------- Variants & Barcodes

  @Post('products/:id/variants') @RequirePermissions('inventory.products.manage')
  async createVariant(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) productId: string,
    @Body() dto: CreateVariantDto,
  ) {
    return new Result(await this.catalog.createVariant(ctx, m, productId, dto), 'Variant created');
  }

  @Get('variants/:id') @RequirePermissions('inventory.view')
  getVariant(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getVariant(ctx, id);
  }

  @Patch('variants/:id') @RequirePermissions('inventory.products.manage')
  async updateVariant(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVariantDto,
  ) {
    return new Result(await this.catalog.updateVariant(ctx, m, id, dto), 'Variant updated');
  }

  @Delete('variants/:id') @HttpCode(200) @RequirePermissions('inventory.products.manage')
  async deleteVariant(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.catalog.deleteVariant(ctx, m, id), 'Variant deleted');
  }

  @Post('variants/:id/barcodes') @RequirePermissions('inventory.products.manage')
  async addBarcode(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) variantId: string,
    @Body() dto: CreateBarcodeDto,
  ) {
    return new Result(await this.catalog.addBarcode(ctx, m, variantId, dto), 'Barcode added');
  }

  @Get('barcodes/:code') @RequirePermissions('inventory.view')
  lookupBarcode(@CurrentContext() ctx: RequestContext, @Param('code') code: string) {
    return this.catalog.lookupBarcode(ctx, code);
  }

  @Delete('barcodes/:id') @HttpCode(200) @RequirePermissions('inventory.products.manage')
  async deleteBarcode(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.catalog.deleteBarcode(ctx, m, id), 'Barcode deleted');
  }
}
