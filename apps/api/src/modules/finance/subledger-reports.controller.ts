import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { AgeingQueryDto, AsOfReportQueryDto, DateRangeReportQueryDto, GeneralLedgerQueryDto, TrialBalanceQueryDto } from './dto/reports.dto';
import {
  CreateAllocationDto, CreatePaymentDto, CreateSubledgerDocDto, ListAllocationsDto, ListPaymentsDto, ListSubledgerDocsDto, UpdatePaymentDto, VoidDocDto,
} from './dto/subledger.dto';
import { ReportsService } from './reports.service';
import { SubledgerService } from './subledger.service';

@ApiTags('finance-subledger-reports')
@Controller('finance')
export class SubledgerReportsController {
  constructor(
    private readonly subledger: SubledgerService,
    private readonly reports: ReportsService,
  ) {}

  // ---- Subledger Documents (AR / AP)
  @Get('subledger-docs')
  @RequirePermissions('accounting.reports.view')
  listDocs(@CurrentContext() ctx: RequestContext, @Query() q: ListSubledgerDocsDto) {
    return this.subledger.listDocs(ctx, q);
  }

  @Get('subledger-docs/:id')
  @RequirePermissions('accounting.reports.view')
  getDoc(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.subledger.getDoc(ctx, id);
  }

  @Post('subledger-docs')
  @RequirePermissions('accounting.invoices.manage')
  async createDoc(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateSubledgerDocDto) {
    return new Result(await this.subledger.createDoc(ctx, m, dto), 'Subledger document issued');
  }

  @Post('subledger-docs/:id/void')
  @HttpCode(200)
  @RequirePermissions('accounting.invoices.manage')
  async voidDoc(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidDocDto,
  ) {
    return new Result(await this.subledger.voidDoc(ctx, m, id, dto), 'Subledger document voided');
  }

  // ---- Payments (Receipts & Vouchers)
  @Get('payments')
  @RequirePermissions('accounting.reports.view')
  listPayments(@CurrentContext() ctx: RequestContext, @Query() q: ListPaymentsDto) {
    return this.subledger.listPayments(ctx, q);
  }

  @Get('payments/:id')
  @RequirePermissions('accounting.reports.view')
  getPayment(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.subledger.getPayment(ctx, id);
  }

  @Post('payments')
  @RequirePermissions('accounting.payments.manage')
  async createPayment(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreatePaymentDto) {
    return new Result(await this.subledger.createPayment(ctx, m, dto), 'Payment recorded');
  }

  @Patch('payments/:id')
  @RequirePermissions('accounting.payments.manage')
  async updatePayment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePaymentDto,
  ) {
    return new Result(await this.subledger.updatePayment(ctx, m, id, dto), 'Payment updated');
  }

  @Post('payments/:id/void')
  @HttpCode(200)
  @RequirePermissions('accounting.payments.manage')
  async voidPayment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidDocDto,
  ) {
    return new Result(await this.subledger.voidPayment(ctx, m, id, dto), 'Payment voided');
  }

  // ---- Allocations
  @Get('allocations')
  @RequirePermissions('accounting.reports.view')
  listAllocations(@CurrentContext() ctx: RequestContext, @Query() q: ListAllocationsDto) {
    return this.subledger.listAllocations(ctx, q);
  }

  @Post('allocations')
  @RequirePermissions('accounting.payments.manage')
  async createAllocation(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateAllocationDto) {
    return new Result(await this.subledger.createAllocation(ctx, m, dto), 'Allocation recorded');
  }

  // ---- Financial Statements & Reports
  @Get('reports/trial-balance')
  @RequirePermissions('accounting.reports.view')
  trialBalance(@CurrentContext() ctx: RequestContext, @Query() q: TrialBalanceQueryDto) {
    return this.reports.trialBalance(ctx, q);
  }

  @Get('reports/general-ledger')
  @RequirePermissions('accounting.reports.view')
  generalLedger(@CurrentContext() ctx: RequestContext, @Query() q: GeneralLedgerQueryDto) {
    return this.reports.generalLedger(ctx, q);
  }

  @Get('reports/profit-and-loss')
  @RequirePermissions('accounting.reports.view')
  profitAndLoss(@CurrentContext() ctx: RequestContext, @Query() q: DateRangeReportQueryDto) {
    return this.reports.profitAndLoss(ctx, q);
  }

  @Get('reports/balance-sheet')
  @RequirePermissions('accounting.reports.view')
  balanceSheet(@CurrentContext() ctx: RequestContext, @Query() q: AsOfReportQueryDto) {
    return this.reports.balanceSheet(ctx, q);
  }

  @Get('reports/cash-flow')
  @RequirePermissions('accounting.reports.view')
  cashFlow(@CurrentContext() ctx: RequestContext, @Query() q: DateRangeReportQueryDto) {
    return this.reports.cashFlow(ctx, q);
  }

  @Get('reports/ageing')
  @RequirePermissions('accounting.reports.view')
  ageing(@CurrentContext() ctx: RequestContext, @Query() q: AgeingQueryDto) {
    return this.reports.ageing(ctx, q);
  }
}
