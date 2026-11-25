import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  CalculateTaxDto, CreateBankAccountDto, CreateReconciliationDto, CreateTaxCodeDto, GetBankAccountQueryDto, ImportStatementLinesDto,
  ListBankAccountsDto, ListReconciliationsDto, ListStatementLinesDto, ListTaxCodesDto, MatchStatementLineDto, UpdateBankAccountDto,
  UpdateTaxCodeDto,
} from './dto/tax-bank.dto';
import { TaxBankService } from './tax-bank.service';

@ApiTags('finance-tax-bank')
@Controller('finance')
export class TaxBankController {
  constructor(private readonly taxBank: TaxBankService) {}

  // ---- Tax Codes
  @Get('tax-codes')
  @RequirePermissions('accounting.reports.view')
  listTaxCodes(@CurrentContext() ctx: RequestContext, @Query() q: ListTaxCodesDto) {
    return this.taxBank.listTaxCodes(ctx, q);
  }

  @Post('tax-codes/calculate')
  @HttpCode(200)
  @RequirePermissions('accounting.reports.view')
  calculateTax(@CurrentContext() ctx: RequestContext, @Body() dto: CalculateTaxDto) {
    return this.taxBank.calculateTax(ctx, dto);
  }

  @Get('tax-codes/:id')
  @RequirePermissions('accounting.reports.view')
  getTaxCode(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.taxBank.getTaxCode(ctx, id);
  }

  @Post('tax-codes')
  @RequirePermissions('accounting.config.manage')
  async createTaxCode(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateTaxCodeDto) {
    return new Result(await this.taxBank.createTaxCode(ctx, m, dto), 'Tax code created');
  }

  @Patch('tax-codes/:id')
  @RequirePermissions('accounting.config.manage')
  async updateTaxCode(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTaxCodeDto,
  ) {
    return new Result(await this.taxBank.updateTaxCode(ctx, m, id, dto), 'Tax code updated');
  }

  // ---- Bank Accounts
  @Get('bank-accounts')
  @RequirePermissions('accounting.bank.manage')
  listBankAccounts(@CurrentContext() ctx: RequestContext, @Query() q: ListBankAccountsDto) {
    return this.taxBank.listBankAccounts(ctx, q);
  }

  @Get('bank-accounts/:id')
  @RequirePermissions('accounting.bank.manage')
  getBankAccount(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: GetBankAccountQueryDto,
  ) {
    return this.taxBank.getBankAccount(ctx, id, q.reveal === true);
  }

  @Post('bank-accounts')
  @RequirePermissions('accounting.bank.manage')
  async createBankAccount(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateBankAccountDto) {
    return new Result(await this.taxBank.createBankAccount(ctx, m, dto), 'Bank account created');
  }

  @Patch('bank-accounts/:id')
  @RequirePermissions('accounting.bank.manage')
  async updateBankAccount(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBankAccountDto,
  ) {
    return new Result(await this.taxBank.updateBankAccount(ctx, m, id, dto), 'Bank account updated');
  }

  // ---- Statement Lines
  @Get('bank-accounts/:id/statement-lines')
  @RequirePermissions('accounting.bank.manage')
  listStatementLines(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ListStatementLinesDto,
  ) {
    return this.taxBank.listStatementLines(ctx, id, q);
  }

  @Post('bank-accounts/:id/statement-lines/import')
  @HttpCode(200)
  @RequirePermissions('accounting.bank.manage')
  async importStatementLines(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ImportStatementLinesDto,
  ) {
    return new Result(await this.taxBank.importStatementLines(ctx, m, id, dto), 'Statement lines imported');
  }

  @Post('bank-accounts/:id/statement-lines/:lineId/match')
  @HttpCode(200)
  @RequirePermissions('accounting.bank.manage')
  async matchStatementLine(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body() dto: MatchStatementLineDto,
  ) {
    return new Result(await this.taxBank.matchStatementLine(ctx, m, id, lineId, dto), 'Statement line matched');
  }

  @Post('bank-accounts/:id/statement-lines/:lineId/unmatch')
  @HttpCode(200)
  @RequirePermissions('accounting.bank.manage')
  async unmatchStatementLine(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('lineId', ParseUUIDPipe) lineId: string,
  ) {
    return new Result(await this.taxBank.unmatchStatementLine(ctx, m, id, lineId), 'Statement line unmatched');
  }

  // ---- Bank Reconciliations
  @Get('bank-accounts/:id/reconciliations')
  @RequirePermissions('accounting.bank.manage')
  listReconciliations(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ListReconciliationsDto,
  ) {
    return this.taxBank.listReconciliations(ctx, id, q);
  }

  @Post('bank-accounts/:id/reconciliations')
  @RequirePermissions('accounting.bank.manage')
  async createReconciliation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateReconciliationDto,
  ) {
    return new Result(await this.taxBank.createReconciliation(ctx, m, id, dto), 'Reconciliation started');
  }

  @Get('reconciliations/:id')
  @RequirePermissions('accounting.bank.manage')
  getReconciliation(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.taxBank.getReconciliation(ctx, id);
  }

  @Post('reconciliations/:id/complete')
  @HttpCode(200)
  @RequirePermissions('accounting.bank.manage')
  async completeReconciliation(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.taxBank.completeReconciliation(ctx, m, id), 'Reconciliation completed');
  }
}
