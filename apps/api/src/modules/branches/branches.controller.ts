import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { BranchesService } from './branches.service';
import { CreateBranchDto, ListBranchesDto, UpdateBranchDto } from './dto/branch.dto';

@ApiTags('branches')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @Get() @RequirePermissions('branches.manage')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListBranchesDto) {
    return this.branches.list(ctx, q);
  }

  @Get(':id') @RequirePermissions('branches.manage')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.branches.get(ctx, id);
  }

  @Post() @RequirePermissions('branches.manage')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Body() dto: CreateBranchDto) {
    return new Result(await this.branches.create(ctx, meta, dto), 'Branch created');
  }

  @Patch(':id') @RequirePermissions('branches.manage')
  async update(
    @CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBranchDto,
  ) {
    return new Result(await this.branches.update(ctx, meta, id, dto), 'Branch updated');
  }

  @Delete(':id') @HttpCode(200) @RequirePermissions('branches.manage')
  async deactivate(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.branches.deactivate(ctx, meta, id), 'Branch deactivated');
  }
}
