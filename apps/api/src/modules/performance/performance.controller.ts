import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { PageQueryDto } from '../../common/http/pagination';
import { PerfAppraisalsService } from './appraisals.service';
import { PerfCatalogService } from './catalog.service';
import { PerfCyclesService } from './cycles.service';
import {
  AcknowledgeDto,
  CalibrateDto,
  CancelGoalDto,
  CloseCycleDto,
  CreateCompetencyDto,
  CreateCycleDto,
  CreateGoalDto,
  CreateKpiDto,
  CreateTrainingDto,
  CycleReportDto,
  FinalizeDto,
  GoalProgressDto,
  ListAppraisalsDto,
  ListCatalogDto,
  ListCyclesDto,
  ListFeedbackDto,
  ListGoalsDto,
  ListTrainingDto,
  RequestFeedbackDto,
  SaveAssessmentDto,
  SetRatingScaleDto,
  SubmitFeedbackDto,
  UpdateCompetencyDto,
  UpdateCycleDto,
  UpdateGoalDto,
  UpdateKpiDto,
  UpdateTrainingDto,
  VersionDto,
} from './dto/performance.dto';
import { PerfFeedbackService } from './feedback.service';
import { PerfGoalsService } from './goals.service';
import { TrainingService } from './training.service';

@ApiTags('performance')
@Controller('performance')
export class PerformanceController {
  constructor(
    private readonly catalog: PerfCatalogService,
    private readonly cycles: PerfCyclesService,
    private readonly goals: PerfGoalsService,
    private readonly appraisals: PerfAppraisalsService,
    private readonly feedback: PerfFeedbackService,
  ) {}

  // ---- rating scale ----
  @Get('rating-scale') @Authenticated()
  getRatingScale(@CurrentContext() ctx: RequestContext) {
    return this.catalog.getRatingScale(ctx);
  }

  @Put('rating-scale') @RequirePermissions('performance.manage')
  async setRatingScale(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: SetRatingScaleDto) {
    return new Result(await this.catalog.setRatingScale(ctx, m, dto), 'Rating scale updated');
  }

  // ---- competencies ----
  @Get('competencies') @Authenticated()
  listCompetencies(@CurrentContext() ctx: RequestContext, @Query() q: ListCatalogDto) {
    return this.catalog.listCompetencies(ctx, q);
  }

  @Post('competencies') @RequirePermissions('performance.manage')
  async createCompetency(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCompetencyDto) {
    return new Result(await this.catalog.createCompetency(ctx, m, dto), 'Competency created');
  }

  @Get('competencies/:id') @Authenticated()
  getCompetency(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getCompetency(ctx, id);
  }

  @Patch('competencies/:id') @RequirePermissions('performance.manage')
  async updateCompetency(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCompetencyDto,
  ) {
    return new Result(await this.catalog.updateCompetency(ctx, m, id, dto), 'Competency updated');
  }

  // ---- KPIs ----
  @Get('kpis') @Authenticated()
  listKpis(@CurrentContext() ctx: RequestContext, @Query() q: ListCatalogDto) {
    return this.catalog.listKpis(ctx, q);
  }

  @Post('kpis') @RequirePermissions('performance.manage')
  async createKpi(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateKpiDto) {
    return new Result(await this.catalog.createKpi(ctx, m, dto), 'KPI created');
  }

  @Get('kpis/:id') @Authenticated()
  getKpi(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.getKpi(ctx, id);
  }

  @Patch('kpis/:id') @RequirePermissions('performance.manage')
  async updateKpi(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateKpiDto,
  ) {
    return new Result(await this.catalog.updateKpi(ctx, m, id, dto), 'KPI updated');
  }

  // ---- cycles ----
  @Get('cycles') @Authenticated()
  listCycles(@CurrentContext() ctx: RequestContext, @Query() q: ListCyclesDto) {
    return this.cycles.list(ctx, q);
  }

  @Post('cycles') @RequirePermissions('performance.manage')
  async createCycle(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCycleDto) {
    return new Result(await this.cycles.create(ctx, m, dto), 'Cycle created');
  }

  @Get('cycles/:id') @Authenticated()
  getCycle(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.cycles.get(ctx, id);
  }

  @Patch('cycles/:id') @RequirePermissions('performance.manage')
  async updateCycle(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCycleDto,
  ) {
    return new Result(await this.cycles.update(ctx, m, id, dto), 'Cycle updated');
  }

  @Post('cycles/:id/open') @HttpCode(200) @RequirePermissions('performance.manage')
  async openCycle(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.cycles.open(ctx, m, id), 'Cycle opened');
  }

  @Post('cycles/:id/close') @HttpCode(200) @RequirePermissions('performance.manage')
  async closeCycle(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseCycleDto,
  ) {
    return new Result(await this.cycles.close(ctx, m, id, dto), 'Cycle closed');
  }

  // ---- goals ----
  @Get('goals') @Authenticated()
  listGoals(@CurrentContext() ctx: RequestContext, @Query() q: ListGoalsDto) {
    return this.goals.list(ctx, q);
  }

  @Post('goals') @Authenticated()
  async createGoal(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateGoalDto) {
    return new Result(await this.goals.create(ctx, m, dto), 'Goal created');
  }

  @Get('goals/:id') @Authenticated()
  getGoal(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.goals.get(ctx, id);
  }

  @Patch('goals/:id') @Authenticated()
  async updateGoal(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGoalDto,
  ) {
    return new Result(await this.goals.update(ctx, m, id, dto), 'Goal updated');
  }

  @Post('goals/:id/progress') @HttpCode(200) @Authenticated()
  async updateGoalProgress(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GoalProgressDto,
  ) {
    return new Result(await this.goals.updateProgress(ctx, m, id, dto), 'Goal progress updated');
  }

  @Post('goals/:id/cancel') @HttpCode(200) @Authenticated()
  async cancelGoal(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelGoalDto,
  ) {
    return new Result(await this.goals.cancel(ctx, m, id, dto), 'Goal cancelled');
  }

  // ---- appraisals ----
  @Get('appraisals') @Authenticated()
  listAppraisals(@CurrentContext() ctx: RequestContext, @Query() q: ListAppraisalsDto) {
    return this.appraisals.list(ctx, q);
  }

  @Get('appraisals/:id') @Authenticated()
  getAppraisal(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.appraisals.get(ctx, id);
  }

  @Get('appraisals/:id/history') @Authenticated()
  appraisalHistory(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.appraisals.history(ctx, id);
  }

  @Put('appraisals/:id/self') @RequirePermissions('performance.participate')
  async saveSelf(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveAssessmentDto,
  ) {
    return new Result(await this.appraisals.saveSelf(ctx, m, id, dto), 'Self assessment saved');
  }

  @Post('appraisals/:id/submit-self') @HttpCode(200) @RequirePermissions('performance.participate')
  async submitSelf(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionDto,
  ) {
    return new Result(await this.appraisals.submitSelf(ctx, m, id, dto), 'Self assessment submitted');
  }

  @Put('appraisals/:id/manager') @Authenticated()
  async saveManager(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveAssessmentDto,
  ) {
    return new Result(await this.appraisals.saveManager(ctx, m, id, dto), 'Manager assessment saved');
  }

  @Post('appraisals/:id/submit-manager') @HttpCode(200) @Authenticated()
  async submitManager(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VersionDto,
  ) {
    return new Result(await this.appraisals.submitManager(ctx, m, id, dto), 'Manager assessment submitted');
  }

  @Post('appraisals/:id/calibrate') @HttpCode(200) @RequirePermissions('performance.manage')
  async calibrate(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CalibrateDto,
  ) {
    return new Result(await this.appraisals.calibrate(ctx, m, id, dto), 'Appraisal calibrated');
  }

  @Post('appraisals/:id/finalize') @HttpCode(200) @RequirePermissions('performance.manage')
  async finalize(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FinalizeDto,
  ) {
    return new Result(await this.appraisals.finalize(ctx, m, id, dto), 'Appraisal finalised');
  }

  @Post('appraisals/:id/acknowledge') @HttpCode(200) @RequirePermissions('performance.participate')
  async acknowledge(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AcknowledgeDto,
  ) {
    return new Result(await this.appraisals.acknowledge(ctx, m, id, dto), 'Appraisal acknowledged');
  }

  // ---- reminders ----
  @Post('reminders/send') @HttpCode(200) @RequirePermissions('performance.manage')
  async sendReminders(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata) {
    return new Result(await this.appraisals.sendDueReminders(ctx, m), 'Due reminders processed');
  }

  // ---- 360 feedback ----
  @Post('feedback/requests') @Authenticated()
  async requestFeedback(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: RequestFeedbackDto) {
    return new Result(await this.feedback.request(ctx, m, dto), 'Feedback requested');
  }

  @Get('feedback/assigned') @RequirePermissions('performance.participate')
  listAssignedFeedback(@CurrentContext() ctx: RequestContext, @Query() q: PageQueryDto) {
    return this.feedback.listAssigned(ctx, q);
  }

  @Get('feedback') @Authenticated()
  listFeedback(@CurrentContext() ctx: RequestContext, @Query() q: ListFeedbackDto) {
    return this.feedback.list(ctx, q);
  }

  @Get('feedback/:id') @Authenticated()
  getFeedback(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.feedback.get(ctx, id);
  }

  @Post('feedback/:id/submit') @HttpCode(200) @RequirePermissions('performance.participate')
  async submitFeedback(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitFeedbackDto,
  ) {
    return new Result(await this.feedback.submit(ctx, m, id, dto), 'Feedback submitted');
  }

  @Post('feedback/:id/decline') @HttpCode(200) @RequirePermissions('performance.participate')
  async declineFeedback(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.feedback.decline(ctx, m, id), 'Feedback declined');
  }

  // ---- reports ----
  @Get('reports/cycle') @RequirePermissions('performance.view')
  cycleReport(@CurrentContext() ctx: RequestContext, @Query() q: CycleReportDto) {
    return this.cycles.cycleReport(ctx, q.cycleId);
  }
}

@ApiTags('training')
@Controller('training')
export class TrainingController {
  constructor(private readonly training: TrainingService) {}

  @Get() @Authenticated()
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListTrainingDto) {
    return this.training.list(ctx, q);
  }

  @Post() @Authenticated()
  async create(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateTrainingDto) {
    return new Result(await this.training.create(ctx, m, dto), 'Training record created');
  }

  @Get(':id') @Authenticated()
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.training.get(ctx, id);
  }

  @Patch(':id') @Authenticated()
  async update(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTrainingDto,
  ) {
    return new Result(await this.training.update(ctx, m, id, dto), 'Training record updated');
  }
}
