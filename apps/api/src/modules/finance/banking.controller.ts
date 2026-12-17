import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { BankingService } from './banking.service';
import {
  ClearBankTransactionDto,
  CreateBankTransactionDto,
  CreateChequeBookDto,
  CreateChequeDto,
  DepositChequesDto,
  ListBankTransactionsDto,
  ListChequeBooksDto,
  ListChequesDto,
  ListSriLankaBanksDto,
  TransitionChequeDto,
  UpdateChequeBookDto,
  VoidBankTransactionDto,
} from './dto/banking.dto';

@ApiTags('finance-banking')
@Controller('finance')
export class BankingController {
  constructor(private readonly banking: BankingService) {}

  // ---- Sri Lanka Bank Directory (CBSL / LankaPay SLIPS & CEFTS)
  @Get('bank-directory/sri-lanka')
  @Authenticated()
  listSriLankaBanks(@Query() q: ListSriLankaBanksDto) {
    return this.banking.listSriLankaBanks(q);
  }

  // ---- Banking Dashboard Summary
  @Get('banking/summary')
  @RequirePermissions('accounting.bank.manage')
  getSummary(@CurrentContext() ctx: RequestContext) {
    return this.banking.getSummary(ctx);
  }

  // ---- Cheque Books
  @Get('banking/cheque-books')
  @RequirePermissions('accounting.bank.manage')
  listChequeBooks(@CurrentContext() ctx: RequestContext, @Query() q: ListChequeBooksDto) {
    return this.banking.listChequeBooks(ctx, q);
  }

  @Post('banking/cheque-books')
  @RequirePermissions('accounting.bank.manage')
  async createChequeBook(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateChequeBookDto) {
    return new Result(await this.banking.createChequeBook(ctx, m, dto), 'Cheque book registered');
  }

  @Patch('banking/cheque-books/:id')
  @RequirePermissions('accounting.bank.manage')
  async updateChequeBook(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateChequeBookDto,
  ) {
    return new Result(await this.banking.updateChequeBook(ctx, m, id, dto), 'Cheque book updated');
  }

  // ---- Cheques (Incoming / Outgoing)
  @Get('banking/cheques')
  @RequirePermissions('accounting.bank.manage')
  listCheques(@CurrentContext() ctx: RequestContext, @Query() q: ListChequesDto) {
    return this.banking.listCheques(ctx, q);
  }

  @Post('banking/cheques/sync')
  @HttpCode(200)
  @RequirePermissions('accounting.bank.manage')
  async syncPaymentCheques(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata) {
    return new Result(await this.banking.syncPaymentCheques(ctx, m), 'Cheques synced from payments');
  }

  @Post('banking/cheques/deposit')
  @HttpCode(200)
  @RequirePermissions('accounting.bank.manage')
  async depositCheques(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: DepositChequesDto) {
    return new Result(await this.banking.depositCheques(ctx, m, dto), 'Cheques deposited');
  }

  @Get('banking/cheques/:id')
  @RequirePermissions('accounting.bank.manage')
  getCheque(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.banking.getCheque(ctx, id);
  }

  @Post('banking/cheques')
  @RequirePermissions('accounting.bank.manage')
  async createCheque(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateChequeDto) {
    return new Result(await this.banking.createCheque(ctx, m, dto), 'Cheque recorded');
  }

  @Post('banking/cheques/:id/transition')
  @HttpCode(200)
  @RequirePermissions('accounting.bank.manage')
  async transitionCheque(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionChequeDto,
  ) {
    return new Result(await this.banking.transitionCheque(ctx, m, id, dto), 'Cheque status updated');
  }

  // ---- Bank Transactions (Cash Deposits, Card Payments/Receipts, Transfers, Charges)
  @Get('banking/transactions')
  @RequirePermissions('accounting.bank.manage')
  listTransactions(@CurrentContext() ctx: RequestContext, @Query() q: ListBankTransactionsDto) {
    return this.banking.listTransactions(ctx, q);
  }

  @Get('banking/transactions/:id')
  @RequirePermissions('accounting.bank.manage')
  getTransaction(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.banking.getTransaction(ctx, id);
  }

  @Post('banking/transactions')
  @RequirePermissions('accounting.bank.manage')
  async createTransaction(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateBankTransactionDto) {
    return new Result(await this.banking.createTransaction(ctx, m, dto), 'Bank transaction recorded');
  }

  @Post('banking/transactions/:id/clear')
  @HttpCode(200)
  @RequirePermissions('accounting.bank.manage')
  async clearTransaction(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ClearBankTransactionDto,
  ) {
    return new Result(await this.banking.clearTransaction(ctx, m, id, dto), 'Bank transaction cleared');
  }

  @Post('banking/transactions/:id/void')
  @HttpCode(200)
  @RequirePermissions('accounting.bank.manage')
  async voidTransaction(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidBankTransactionDto,
  ) {
    return new Result(await this.banking.voidTransaction(ctx, m, id, dto), 'Bank transaction voided');
  }
}
