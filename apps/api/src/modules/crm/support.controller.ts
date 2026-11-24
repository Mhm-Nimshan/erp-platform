import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { CampaignsService } from './campaigns.service';
import { AddMembersDto, CampaignStatusDto, CreateCampaignDto, ListCampaignsDto, ListMembersDto, RespondDto, UpdateCampaignDto } from './dto/campaign.dto';
import { CreateCommentDto, CreateTicketDto, ListTicketsDto, TicketStatusDto, UpdateTicketDto } from './dto/support.dto';
import { SupportService } from './support.service';

@ApiTags('crm-campaigns')
@Controller('crm/campaigns')
export class CampaignsController {
  constructor(private readonly campaigns: CampaignsService) {}

  @Get() @RequirePermissions('crm.campaigns.view')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListCampaignsDto) { return this.campaigns.list(ctx, q); }

  @Get(':id') @RequirePermissions('crm.campaigns.view')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.get(ctx, id); }

  @Get(':id/performance') @RequirePermissions('crm.campaigns.view')
  performance(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.campaigns.performance(ctx, id); }

  @Get(':id/members') @RequirePermissions('crm.campaigns.view')
  members(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Query() q: ListMembersDto) { return this.campaigns.listMembers(ctx, id, q); }

  @Post() @RequirePermissions('crm.campaigns.manage')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCampaignDto) {
    return new Result(await this.campaigns.create(ctx, m, dto), 'Campaign created');
  }

  @Patch(':id') @RequirePermissions('crm.campaigns.manage')
  async update(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCampaignDto) {
    return new Result(await this.campaigns.update(ctx, m, id, dto), 'Campaign updated');
  }

  @Post(':id/status') @HttpCode(200) @RequirePermissions('crm.campaigns.manage')
  async status(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CampaignStatusDto) {
    return new Result(await this.campaigns.setStatus(ctx, m, id, dto), 'Campaign status changed');
  }

  @Post(':id/members') @RequirePermissions('crm.campaigns.manage')
  async addMembers(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AddMembersDto) {
    return new Result(await this.campaigns.addMembers(ctx, m, id, dto), 'Members added');
  }

  @Post(':id/members/:memberId/response') @HttpCode(200) @RequirePermissions('crm.campaigns.manage')
  async respond(
    @CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string, @Body() dto: RespondDto,
  ) {
    return new Result(await this.campaigns.recordResponse(ctx, m, id, memberId, dto), 'Response recorded');
  }

  @Delete(':id/members/:memberId') @HttpCode(200) @RequirePermissions('crm.campaigns.manage')
  async removeMember(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Param('memberId', ParseUUIDPipe) memberId: string) {
    return new Result(await this.campaigns.removeMember(ctx, m, id, memberId), 'Member removed');
  }
}

@ApiTags('crm-support')
@Controller('crm/tickets')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get() @RequirePermissions('crm.support.view')
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListTicketsDto) { return this.support.list(ctx, q); }

  @Get(':id') @RequirePermissions('crm.support.view')
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.support.get(ctx, id); }

  @Get(':id/history') @RequirePermissions('crm.support.view')
  history(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.support.historyOf(ctx, id); }

  @Get(':id/comments') @RequirePermissions('crm.support.view')
  comments(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.support.comments(ctx, id); }

  @Post() @RequirePermissions('crm.support.manage')
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateTicketDto) {
    return new Result(await this.support.create(ctx, m, dto), 'Ticket created');
  }

  @Patch(':id') @RequirePermissions('crm.support.manage')
  async update(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTicketDto) {
    return new Result(await this.support.update(ctx, m, id, dto), 'Ticket updated');
  }

  @Post(':id/status') @HttpCode(200) @RequirePermissions('crm.support.manage')
  async status(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TicketStatusDto) {
    return new Result(await this.support.setStatus(ctx, m, id, dto), 'Ticket status changed');
  }

  @Post(':id/comments') @RequirePermissions('crm.support.manage')
  async comment(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateCommentDto) {
    return new Result(await this.support.addComment(ctx, m, id, dto), 'Comment added');
  }
}
