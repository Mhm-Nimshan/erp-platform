import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { AccountsService } from './accounts.service';
import {
  CreateAccountCategoryDto, CreateGlAccountDto, ListAccountsDto, ListCategoriesDto, UpdateAccountCategoryDto, UpdateGlAccountDto,
} from './dto/accounts.dto';
import { CreateFiscalYearDto, ListFiscalPeriodsDto, ListFiscalYearsDto, TransitionFiscalPeriodDto } from './dto/fiscal.dto';
import { FiscalService } from './fiscal.service';

@ApiTags('finance-accounts-fiscal')
@Controller('finance')
export class AccountsFiscalController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly fiscal: FiscalService,
  ) {}

  // ---- Account Categories
  @Get('account-categories')
  @RequirePermissions('accounting.reports.view')
  listCategories(@CurrentContext() ctx: RequestContext, @Query() q: ListCategoriesDto) {
    return this.accounts.listCategories(ctx, q);
  }

  @Post('account-categories')
  @RequirePermissions('accounting.accounts.manage')
  async createCategory(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateAccountCategoryDto) {
    return new Result(await this.accounts.createCategory(ctx, m, dto), 'Account category created');
  }

  @Patch('account-categories/:id')
  @RequirePermissions('accounting.accounts.manage')
  async updateCategory(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountCategoryDto,
  ) {
    return new Result(await this.accounts.updateCategory(ctx, m, id, dto), 'Account category updated');
  }

  // ---- Chart of Accounts
  @Get('accounts')
  @RequirePermissions('accounting.reports.view')
  listAccounts(@CurrentContext() ctx: RequestContext, @Query() q: ListAccountsDto) {
    return this.accounts.listAccounts(ctx, q);
  }

  @Get('accounts/tree')
  @RequirePermissions('accounting.reports.view')
  accountTree(@CurrentContext() ctx: RequestContext, @Query('includeInactive') includeInactive?: string) {
    return this.accounts.accountTree(ctx, includeInactive === 'true');
  }

  @Get('accounts/:id')
  @RequirePermissions('accounting.reports.view')
  getAccount(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.getAccount(ctx, id);
  }

  @Post('accounts')
  @RequirePermissions('accounting.accounts.manage')
  async createAccount(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateGlAccountDto) {
    return new Result(await this.accounts.createAccount(ctx, m, dto), 'GL account created');
  }

  @Patch('accounts/:id')
  @RequirePermissions('accounting.accounts.manage')
  async updateAccount(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGlAccountDto,
  ) {
    return new Result(await this.accounts.updateAccount(ctx, m, id, dto), 'GL account updated');
  }

  // ---- Fiscal Years & Periods
  @Get('fiscal-years')
  @RequirePermissions('accounting.reports.view')
  listFiscalYears(@CurrentContext() ctx: RequestContext, @Query() q: ListFiscalYearsDto) {
    return this.fiscal.listFiscalYears(ctx, q);
  }

  @Get('fiscal-years/:id')
  @RequirePermissions('accounting.reports.view')
  getFiscalYear(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.fiscal.getFiscalYear(ctx, id);
  }

  @Post('fiscal-years')
  @RequirePermissions('accounting.config.manage')
  async createFiscalYear(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateFiscalYearDto) {
    return new Result(await this.fiscal.createFiscalYear(ctx, m, dto), 'Fiscal year created');
  }

  @Get('fiscal-periods')
  @RequirePermissions('accounting.reports.view')
  listPeriods(@CurrentContext() ctx: RequestContext, @Query() q: ListFiscalPeriodsDto) {
    return this.fiscal.listPeriods(ctx, q);
  }

  @Post('fiscal-periods/:id/close')
  @HttpCode(200)
  @RequirePermissions('accounting.periods.close')
  async closePeriod(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionFiscalPeriodDto,
  ) {
    return new Result(await this.fiscal.closePeriod(ctx, m, id, dto), 'Fiscal period closed');
  }

  @Post('fiscal-periods/:id/reopen')
  @HttpCode(200)
  @RequirePermissions('accounting.periods.close')
  async reopenPeriod(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionFiscalPeriodDto,
  ) {
    return new Result(await this.fiscal.reopenPeriod(ctx, m, id, dto), 'Fiscal period reopened');
  }
}
