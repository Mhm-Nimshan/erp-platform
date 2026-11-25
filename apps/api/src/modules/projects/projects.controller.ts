import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { PageQueryDto } from '../../common/http/pagination';
import {
  AddProjectMemberDto,
  AddTaskCommentDto,
  AddTaskDependencyDto,
  CreateMilestoneDto,
  CreateProjectDto,
  CreateTaskDto,
  ListProjectsDto,
  ListTasksDto,
  TransitionProjectStatusDto,
  TransitionTaskStatusDto,
  UpdateMilestoneDto,
  UpdateProjectDto,
  UpdateProjectMemberDto,
  UpdateTaskDto,
} from './dto/projects.dto';
import {
  CancelTimesheetDto,
  CreateCostRateDto,
  CreateProjectExpenseDto,
  CreateTimesheetDto,
  ListCostEntriesDto,
  ListCostRatesDto,
  ListProjectExpensesDto,
  ListTimesheetsDto,
  RejectTimesheetDto,
  ReverseTimesheetDto,
  SubmitTimesheetDto,
  UpdateTimesheetDto,
  UpsertBudgetLineDto,
  VoidProjectExpenseDto,
} from './dto/timesheets.dto';
import { ProjectCostsService } from './project-costs.service';
import { ProjectsService } from './projects.service';
import { TasksService } from './tasks.service';
import { TimesheetsService } from './timesheets.service';

@ApiTags('projects')
@Controller('projects')
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly tasks: TasksService,
    private readonly costs: ProjectCostsService,
  ) {}

  // ---- effective-dated employee cost rates (fixed path before ':id') ----

  @Get('cost-rates')
  @RequirePermissions('projects.manage')
  listCostRates(@CurrentContext() ctx: RequestContext, @Query() q: ListCostRatesDto) {
    return this.costs.listCostRates(ctx, q);
  }

  @Post('cost-rates')
  @RequirePermissions('projects.manage')
  async createCostRate(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: CreateCostRateDto,
  ) {
    return new Result(await this.costs.createCostRate(ctx, meta, dto), 'Cost rate created');
  }

  @Delete('cost-rates/:rateId')
  @HttpCode(200)
  @RequirePermissions('projects.manage')
  async deleteCostRate(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('rateId', ParseUUIDPipe) rateId: string,
  ) {
    await this.costs.deleteCostRate(ctx, meta, rateId);
    return new Result(null, 'Cost rate deleted');
  }

  // ---- projects ----

  @Get()
  @Authenticated()
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListProjectsDto) {
    return this.projects.list(ctx, q);
  }

  @Post()
  @RequirePermissions('projects.manage')
  async create(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: CreateProjectDto,
  ) {
    return new Result(await this.projects.create(ctx, meta, dto), 'Project created');
  }

  @Get(':id')
  @Authenticated()
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.get(ctx, id);
  }

  @Patch(':id')
  @RequirePermissions('projects.manage')
  async update(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProjectDto,
  ) {
    return new Result(await this.projects.update(ctx, meta, id, dto), 'Project updated');
  }

  @Post(':id/status')
  @HttpCode(200)
  @RequirePermissions('projects.manage')
  async transitionStatus(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransitionProjectStatusDto,
  ) {
    return new Result(await this.projects.transitionStatus(ctx, meta, id, dto), 'Project status updated');
  }

  // ---- project members ----

  @Get(':id/members')
  @Authenticated()
  listMembers(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.projects.listMembers(ctx, id);
  }

  @Post(':id/members')
  @RequirePermissions('projects.manage')
  async addMember(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddProjectMemberDto,
  ) {
    return new Result(await this.projects.addMember(ctx, meta, id, dto), 'Member added');
  }

  @Patch(':id/members/:memberId')
  @RequirePermissions('projects.manage')
  async updateMember(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body() dto: UpdateProjectMemberDto,
  ) {
    return new Result(await this.projects.updateMember(ctx, meta, id, memberId, dto), 'Member updated');
  }

  @Delete(':id/members/:memberId')
  @HttpCode(200)
  @RequirePermissions('projects.manage')
  async removeMember(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    await this.projects.removeMember(ctx, meta, id, memberId);
    return new Result(null, 'Member removed');
  }

  // ---- milestones ----

  @Get(':id/milestones')
  @Authenticated()
  listMilestones(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.tasks.listMilestones(ctx, id);
  }

  @Post(':id/milestones')
  @RequirePermissions('projects.manage')
  async createMilestone(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateMilestoneDto,
  ) {
    return new Result(await this.tasks.createMilestone(ctx, meta, id, dto), 'Milestone created');
  }

  @Patch(':id/milestones/:milestoneId')
  @RequirePermissions('projects.manage')
  async updateMilestone(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
    @Body() dto: UpdateMilestoneDto,
  ) {
    return new Result(await this.tasks.updateMilestone(ctx, meta, id, milestoneId, dto), 'Milestone updated');
  }

  @Delete(':id/milestones/:milestoneId')
  @HttpCode(200)
  @RequirePermissions('projects.manage')
  async deleteMilestone(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
  ) {
    await this.tasks.deleteMilestone(ctx, meta, id, milestoneId);
    return new Result(null, 'Milestone deleted');
  }

  // ---- tasks, dependencies & comments ----

  @Get(':id/tasks')
  @Authenticated()
  listTasks(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ListTasksDto,
  ) {
    return this.tasks.listTasks(ctx, id, q);
  }

  @Post(':id/tasks')
  @RequirePermissions('projects.tasks.manage')
  async createTask(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateTaskDto,
  ) {
    return new Result(await this.tasks.createTask(ctx, meta, id, dto), 'Task created');
  }

  @Get(':id/tasks/:taskId')
  @Authenticated()
  getTask(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
  ) {
    return this.tasks.getTask(ctx, id, taskId);
  }

  @Patch(':id/tasks/:taskId')
  @RequirePermissions('projects.tasks.manage')
  async updateTask(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return new Result(await this.tasks.updateTask(ctx, meta, id, taskId, dto), 'Task updated');
  }

  @Post(':id/tasks/:taskId/status')
  @HttpCode(200)
  @RequirePermissions('projects.tasks.manage')
  async transitionTaskStatus(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Body() dto: TransitionTaskStatusDto,
  ) {
    return new Result(await this.tasks.transitionTaskStatus(ctx, meta, id, taskId, dto), 'Task status updated');
  }

  @Get(':id/tasks/:taskId/dependencies')
  @Authenticated()
  listDependencies(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
  ) {
    return this.tasks.listDependencies(ctx, id, taskId);
  }

  @Post(':id/tasks/:taskId/dependencies')
  @RequirePermissions('projects.tasks.manage')
  async addDependency(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Body() dto: AddTaskDependencyDto,
  ) {
    return new Result(await this.tasks.addDependency(ctx, meta, id, taskId, dto), 'Dependency added');
  }

  @Delete(':id/tasks/:taskId/dependencies/:dependsOnTaskId')
  @HttpCode(200)
  @RequirePermissions('projects.tasks.manage')
  async removeDependency(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Param('dependsOnTaskId', ParseUUIDPipe) dependsOnTaskId: string,
  ) {
    await this.tasks.removeDependency(ctx, meta, id, taskId, dependsOnTaskId);
    return new Result(null, 'Dependency removed');
  }

  @Get(':id/tasks/:taskId/comments')
  @Authenticated()
  listComments(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Query() q: PageQueryDto,
  ) {
    return this.tasks.listComments(ctx, id, taskId, q);
  }

  @Post(':id/tasks/:taskId/comments')
  @Authenticated()
  async addComment(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Body() dto: AddTaskCommentDto,
  ) {
    return new Result(await this.tasks.addComment(ctx, meta, id, taskId, dto), 'Comment added');
  }

  // ---- budget lines, expenses, cost ledger & cost report ----

  @Get(':id/budget-lines')
  @RequirePermissions('projects.view')
  listBudgetLines(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.costs.listBudgetLines(ctx, id);
  }

  @Put(':id/budget-lines')
  @RequirePermissions('projects.manage')
  async upsertBudgetLine(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpsertBudgetLineDto,
  ) {
    return new Result(await this.costs.upsertBudgetLine(ctx, meta, id, dto), 'Budget line saved');
  }

  @Delete(':id/budget-lines/:category')
  @HttpCode(200)
  @RequirePermissions('projects.manage')
  async deleteBudgetLine(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('category') category: string,
  ) {
    await this.costs.deleteBudgetLine(ctx, meta, id, category);
    return new Result(null, 'Budget line deleted');
  }

  @Get(':id/expenses')
  @RequirePermissions('projects.view')
  listExpenses(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ListProjectExpensesDto,
  ) {
    return this.costs.listExpenses(ctx, id, q);
  }

  @Post(':id/expenses')
  @RequirePermissions('projects.manage')
  async createExpense(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateProjectExpenseDto,
  ) {
    return new Result(await this.costs.createExpense(ctx, meta, id, dto), 'Project expense recorded');
  }

  @Post(':id/expenses/:expenseId/void')
  @HttpCode(200)
  @RequirePermissions('projects.manage')
  async voidExpense(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('expenseId', ParseUUIDPipe) expenseId: string,
    @Body() dto: VoidProjectExpenseDto,
  ) {
    return new Result(await this.costs.voidExpense(ctx, meta, id, expenseId, dto), 'Project expense voided');
  }

  @Get(':id/cost-entries')
  @RequirePermissions('projects.view')
  listCostEntries(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ListCostEntriesDto,
  ) {
    return this.costs.listCostEntries(ctx, id, q);
  }

  @Get(':id/cost-report')
  @RequirePermissions('projects.view')
  costReport(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.costs.costReport(ctx, id);
  }
}

@ApiTags('timesheets')
@Controller('timesheets')
export class TimesheetsController {
  constructor(private readonly timesheets: TimesheetsService) {}

  @Get()
  @Authenticated()
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListTimesheetsDto) {
    return this.timesheets.list(ctx, q);
  }

  @Post()
  @Authenticated()
  async create(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: CreateTimesheetDto,
  ) {
    return new Result(await this.timesheets.create(ctx, meta, dto), 'Timesheet created');
  }

  @Get(':id')
  @Authenticated()
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.timesheets.get(ctx, id);
  }

  @Patch(':id')
  @Authenticated()
  async update(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTimesheetDto,
  ) {
    return new Result(await this.timesheets.update(ctx, meta, id, dto), 'Timesheet updated');
  }

  @Post(':id/submit')
  @HttpCode(200)
  @Authenticated()
  async submit(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitTimesheetDto,
  ) {
    return new Result(await this.timesheets.submit(ctx, meta, id, dto), 'Timesheet submitted');
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions('projects.timesheets.approve')
  async approve(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.timesheets.approve(ctx, id), 'Timesheet approved');
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('projects.timesheets.approve')
  async reject(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectTimesheetDto,
  ) {
    return new Result(await this.timesheets.reject(ctx, meta, id, dto), 'Timesheet rejected');
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Authenticated()
  async cancel(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelTimesheetDto,
  ) {
    return new Result(await this.timesheets.cancel(ctx, meta, id, dto), 'Timesheet cancelled');
  }

  @Post(':id/reverse')
  @HttpCode(200)
  @RequirePermissions('projects.timesheets.approve')
  async reverse(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReverseTimesheetDto,
  ) {
    return new Result(await this.timesheets.reverse(ctx, meta, id, dto), 'Timesheet reversed');
  }
}
