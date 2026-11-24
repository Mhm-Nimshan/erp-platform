import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  ActDto, CancelDto, CommentDto, CreateDefinitionDto, CreateDelegationDto, DelegateDto, ListInstancesDto, ResubmitDto,
} from './dto/workflow.dto';
import { WorkflowsService } from './workflows.service';

/**
 * Instances are created by domain modules (WorkflowsService.submit inside their own transaction), never directly
 * over HTTP, so an approval can only exist for something the owning module actually created.
 * Endpoints marked @Authenticated enforce their own rules in the service (approvers, requester, viewers).
 */
@ApiTags('workflows')
@Controller('workflows')
export class WorkflowsController {
  constructor(private readonly workflows: WorkflowsService) {}

  // ---- definitions ----

  @Post('definitions') @RequirePermissions('workflows.manage')
  async createDefinition(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Body() dto: CreateDefinitionDto) {
    return new Result(await this.workflows.createDefinition(ctx, meta, dto), 'Workflow definition created');
  }

  @Get('definitions') @RequirePermissions('workflows.manage')
  listDefinitions(@CurrentContext() ctx: RequestContext, @Query('entityType') entityType?: string) {
    return this.workflows.listDefinitions(ctx, entityType);
  }

  @Get('definitions/:id') @RequirePermissions('workflows.manage')
  getDefinition(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.workflows.getDefinition(ctx, id);
  }

  @Post('definitions/:id/deactivate') @HttpCode(200) @RequirePermissions('workflows.manage')
  async deactivate(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.workflows.deactivateDefinition(ctx, meta, id), 'Workflow definition deactivated');
  }

  // ---- my work ----

  @Get('inbox') @Authenticated()
  inbox(@CurrentContext() ctx: RequestContext) {
    return this.workflows.inbox(ctx);
  }

  @Get('instances') @Authenticated()
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListInstancesDto) {
    return this.workflows.list(ctx, q);
  }

  @Get('instances/:id') @Authenticated()
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.workflows.get(ctx, id);
  }

  @Post('instances/:id/act') @HttpCode(200) @Authenticated()
  async act(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ActDto) {
    return new Result(await this.workflows.act(ctx, meta, id, dto), dto.decision === 'approve' ? 'Approved' : 'Rejected');
  }

  @Post('instances/:id/resubmit') @HttpCode(200) @Authenticated()
  async resubmit(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ResubmitDto) {
    return new Result(await this.workflows.resubmit(ctx, meta, id, dto), 'Resubmitted');
  }

  @Post('instances/:id/cancel') @HttpCode(200) @Authenticated()
  async cancel(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelDto) {
    return new Result(await this.workflows.cancel(ctx, meta, id, dto), 'Cancelled');
  }

  @Post('instances/:id/delegate') @HttpCode(200) @Authenticated()
  async delegate(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DelegateDto) {
    return new Result(await this.workflows.delegate(ctx, meta, id, dto), 'Delegated');
  }

  @Post('instances/:id/comment') @HttpCode(200) @Authenticated()
  async comment(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto) {
    return new Result(await this.workflows.comment(ctx, meta, id, dto), 'Comment added');
  }

  // ---- standing delegations (out-of-office cover) ----

  @Post('delegations') @Authenticated()
  async createDelegation(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Body() dto: CreateDelegationDto) {
    return new Result(await this.workflows.createDelegation(ctx, meta, dto), 'Delegation created');
  }

  @Get('delegations') @Authenticated()
  delegations(@CurrentContext() ctx: RequestContext) {
    return this.workflows.listDelegations(ctx);
  }

  @Delete('delegations/:id') @HttpCode(200) @Authenticated()
  async revokeDelegation(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    await this.workflows.revokeDelegation(ctx, meta, id);
    return new Result(null, 'Delegation revoked');
  }
}
