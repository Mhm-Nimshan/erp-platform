import { Body, Controller, Get, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { CompaniesService } from './companies.service';
import { CreateCompanyDto, ListCompaniesDto, UpdateCompanyDto } from './dto/company.dto';

@ApiTags('companies')
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  /** The active company; every signed-in user may read it. Declared before ':id'-style routes. */
  @Get('current') @Authenticated()
  current(@CurrentContext() ctx: RequestContext) {
    return this.companies.current(ctx);
  }

  @Patch('current') @RequirePermissions('companies.manage')
  async update(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Body() dto: UpdateCompanyDto) {
    return new Result(await this.companies.updateCurrent(ctx, meta, dto), 'Company updated');
  }

  @Get() @RequirePermissions('platform.companies.manage')
  list(@Query() q: ListCompaniesDto) {
    return this.companies.listAll(q);
  }

  @Post() @RequirePermissions('platform.companies.manage')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Body() dto: CreateCompanyDto) {
    return new Result(await this.companies.create(ctx, meta, dto), 'Company created');
  }
}
