import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { CreateJournalDto, ListJournalsDto, PostJournalDto, ReverseJournalDto, UpdateJournalDto } from './dto/journals.dto';
import { CreatePostingRuleDto, ListPostingFailuresDto, ListPostingRulesDto } from './dto/posting.dto';
import { JournalsService } from './journals.service';
import { PostingService } from './posting.service';

@ApiTags('finance-journals-posting')
@Controller('finance')
export class JournalsPostingController {
  constructor(
    private readonly journals: JournalsService,
    private readonly posting: PostingService,
  ) {}

  // ---- Journals
  @Get('journals')
  @RequirePermissions('accounting.reports.view')
  listJournals(@CurrentContext() ctx: RequestContext, @Query() q: ListJournalsDto) {
    return this.journals.list(ctx, q);
  }

  @Get('journals/:id')
  @RequirePermissions('accounting.reports.view')
  getJournal(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.journals.get(ctx, id);
  }

  @Post('journals')
  @RequirePermissions('accounting.journals.create')
  async createJournal(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateJournalDto) {
    return new Result(await this.journals.createDraft(ctx, m, dto), 'Journal draft created');
  }

  @Patch('journals/:id')
  @RequirePermissions('accounting.journals.create')
  async updateJournal(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateJournalDto,
  ) {
    return new Result(await this.journals.updateDraft(ctx, m, id, dto), 'Journal draft updated');
  }

  @Delete('journals/:id')
  @RequirePermissions('accounting.journals.create')
  async deleteJournal(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.journals.deleteDraft(ctx, m, id), 'Journal draft deleted');
  }

  @Post('journals/:id/post')
  @HttpCode(200)
  @RequirePermissions('accounting.journals.post')
  async postJournal(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PostJournalDto,
  ) {
    return new Result(await this.journals.post(ctx, m, id, dto), 'Journal posted');
  }

  @Post('journals/:id/reverse')
  @HttpCode(200)
  @RequirePermissions('accounting.journals.reverse')
  async reverseJournal(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReverseJournalDto,
  ) {
    return new Result(await this.journals.reverse(ctx, m, id, dto), 'Journal reversed');
  }

  // ---- Posting Rules
  @Get('posting-rules')
  @RequirePermissions('accounting.reports.view')
  listRules(@CurrentContext() ctx: RequestContext, @Query() q: ListPostingRulesDto) {
    return this.posting.listRules(ctx, q);
  }

  @Get('posting-rules/:id')
  @RequirePermissions('accounting.reports.view')
  getRule(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.posting.getRule(ctx, id);
  }

  @Post('posting-rules')
  @RequirePermissions('accounting.config.manage')
  async createRule(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreatePostingRuleDto) {
    return new Result(await this.posting.createRule(ctx, m, dto), 'Posting rule version created');
  }

  @Post('posting-rules/:id/activate')
  @HttpCode(200)
  @RequirePermissions('accounting.config.manage')
  async activateRule(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.posting.activateRule(ctx, m, id), 'Posting rule activated');
  }

  @Post('posting-rules/:id/deactivate')
  @HttpCode(200)
  @RequirePermissions('accounting.config.manage')
  async deactivateRule(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.posting.deactivateRule(ctx, m, id), 'Posting rule deactivated');
  }

  // ---- Posting Failures
  @Get('posting-failures')
  @RequirePermissions('accounting.reports.view')
  listFailures(@CurrentContext() ctx: RequestContext, @Query() q: ListPostingFailuresDto) {
    return this.posting.listFailures(ctx, q);
  }

  @Get('posting-failures/:id')
  @RequirePermissions('accounting.reports.view')
  getFailure(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.posting.getFailure(ctx, id);
  }

  @Post('posting-failures/:id/retry')
  @HttpCode(200)
  @RequirePermissions('accounting.journals.post')
  async retryFailure(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.posting.retryFailure(ctx, m, id), 'Posting failure retried and resolved');
  }
}
