import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { ApplicationsService } from './applications.service';
import { CandidatesService } from './candidates.service';
import {
  AnonymiseCandidateDto,
  CloseVacancyDto,
  CreateApplicationDto,
  CreateCandidateDto,
  CreateInterviewDto,
  CreateOfferDto,
  CreateStageDto,
  CreateVacancyDto,
  DeclineOfferDto,
  FunnelReportDto,
  HireFromOfferDto,
  InterviewActionDto,
  ListApplicationsDto,
  ListCandidatesDto,
  ListInterviewsDto,
  ListOffersDto,
  ListStagesDto,
  ListVacanciesDto,
  MoveApplicationStageDto,
  OfferActionDto,
  RejectApplicationDto,
  ReorderStagesDto,
  SaveFeedbackDto,
  SubmitFeedbackDto,
  UpdateCandidateDto,
  UpdateInterviewDto,
  UpdateOfferDto,
  UpdateStageDto,
  UpdateVacancyDto,
  VacancyActionDto,
} from './dto/recruitment.dto';
import { InterviewsService } from './interviews.service';
import { OffersService } from './offers.service';
import { StagesService } from './stages.service';
import { VacanciesService } from './vacancies.service';

@ApiTags('recruitment')
@Controller('recruitment')
export class RecruitmentController {
  constructor(
    private readonly stages: StagesService,
    private readonly vacancies: VacanciesService,
    private readonly candidates: CandidatesService,
    private readonly applications: ApplicationsService,
    private readonly interviews: InterviewsService,
    private readonly offers: OffersService,
  ) {}

  // ------------------------------------------------------------------ stages

  @Get('stages')
  @RequirePermissions('recruitment.view')
  listStages(@CurrentContext() ctx: RequestContext, @Query() q: ListStagesDto) {
    return this.stages.list(ctx, !!q.includeInactive);
  }

  @Post('stages')
  @RequirePermissions('recruitment.manage')
  async createStage(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateStageDto) {
    return new Result(await this.stages.create(ctx, m, dto), 'Recruitment stage created');
  }

  @Post('stages/reorder')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async reorderStages(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: ReorderStagesDto) {
    return new Result(await this.stages.reorder(ctx, m, dto), 'Recruitment stages reordered');
  }

  @Patch('stages/:id')
  @RequirePermissions('recruitment.manage')
  async updateStage(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStageDto,
  ) {
    return new Result(await this.stages.update(ctx, m, id, dto), 'Recruitment stage updated');
  }

  // ------------------------------------------------------------------ vacancies

  @Get('vacancies')
  @RequirePermissions('recruitment.view')
  listVacancies(@CurrentContext() ctx: RequestContext, @Query() q: ListVacanciesDto) {
    return this.vacancies.list(ctx, q);
  }

  @Post('vacancies')
  @RequirePermissions('recruitment.manage')
  async createVacancy(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateVacancyDto) {
    return new Result(await this.vacancies.create(ctx, m, dto), 'Vacancy created');
  }

  @Get('vacancies/:id')
  @RequirePermissions('recruitment.view')
  getVacancy(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.vacancies.get(ctx, id);
  }

  @Patch('vacancies/:id')
  @RequirePermissions('recruitment.manage')
  async updateVacancy(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVacancyDto,
  ) {
    return new Result(await this.vacancies.update(ctx, m, id, dto), 'Vacancy updated');
  }

  @Post('vacancies/:id/open')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async openVacancy(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VacancyActionDto,
  ) {
    return new Result(await this.vacancies.open(ctx, m, id, dto), 'Vacancy opened');
  }

  @Post('vacancies/:id/hold')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async holdVacancy(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VacancyActionDto,
  ) {
    return new Result(await this.vacancies.hold(ctx, m, id, dto), 'Vacancy put on hold');
  }

  @Post('vacancies/:id/close')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async closeVacancy(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseVacancyDto,
  ) {
    return new Result(await this.vacancies.close(ctx, m, id, dto), 'Vacancy closed');
  }

  // ------------------------------------------------------------------ candidates

  @Get('candidates')
  @RequirePermissions('recruitment.view')
  listCandidates(@CurrentContext() ctx: RequestContext, @Query() q: ListCandidatesDto) {
    return this.candidates.list(ctx, q);
  }

  @Post('candidates')
  @RequirePermissions('recruitment.manage')
  async createCandidate(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCandidateDto) {
    return new Result(await this.candidates.create(ctx, m, dto), 'Candidate created');
  }

  @Get('candidates/:id')
  @RequirePermissions('recruitment.view')
  getCandidate(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.candidates.get(ctx, id);
  }

  @Patch('candidates/:id')
  @RequirePermissions('recruitment.manage')
  async updateCandidate(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCandidateDto,
  ) {
    return new Result(await this.candidates.update(ctx, m, id, dto), 'Candidate updated');
  }

  @Post('candidates/:id/anonymise')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async anonymiseCandidate(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnonymiseCandidateDto,
  ) {
    return new Result(await this.candidates.anonymise(ctx, m, id, dto), 'Candidate anonymised');
  }

  // ------------------------------------------------------------------ applications

  @Get('applications')
  @RequirePermissions('recruitment.view')
  listApplications(@CurrentContext() ctx: RequestContext, @Query() q: ListApplicationsDto) {
    return this.applications.list(ctx, q);
  }

  @Post('applications')
  @RequirePermissions('recruitment.manage')
  async createApplication(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateApplicationDto,
  ) {
    return new Result(await this.applications.apply(ctx, m, dto), 'Application created');
  }

  @Get('applications/:id')
  @RequirePermissions('recruitment.view')
  getApplication(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.applications.get(ctx, id);
  }

  @Get('applications/:id/history')
  @RequirePermissions('recruitment.view')
  applicationHistory(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.applications.history(ctx, id);
  }

  @Post('applications/:id/move-stage')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async moveApplicationStage(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveApplicationStageDto,
  ) {
    return new Result(await this.applications.moveStage(ctx, m, id, dto), 'Application moved to new stage');
  }

  @Post('applications/:id/reject')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async rejectApplication(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectApplicationDto,
  ) {
    return new Result(await this.applications.reject(ctx, m, id, dto), 'Application rejected');
  }

  // ------------------------------------------------------------------ interviews & feedback

  @Get('interviews/mine')
  @RequirePermissions('recruitment.interview')
  listMyInterviews(@CurrentContext() ctx: RequestContext, @Query() q: ListInterviewsDto) {
    return this.interviews.listMine(ctx, q);
  }

  @Get('interviews')
  @RequirePermissions('recruitment.view')
  listInterviews(@CurrentContext() ctx: RequestContext, @Query() q: ListInterviewsDto) {
    return this.interviews.list(ctx, q);
  }

  @Post('interviews')
  @RequirePermissions('recruitment.manage')
  async scheduleInterview(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateInterviewDto,
  ) {
    return new Result(await this.interviews.schedule(ctx, m, dto), 'Interview scheduled');
  }

  @Get('interviews/:id')
  @RequirePermissions('recruitment.view')
  getInterview(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.interviews.get(ctx, id);
  }

  @Patch('interviews/:id')
  @RequirePermissions('recruitment.manage')
  async updateInterview(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateInterviewDto,
  ) {
    return new Result(await this.interviews.update(ctx, m, id, dto), 'Interview updated');
  }

  @Post('interviews/:id/complete')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async completeInterview(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InterviewActionDto,
  ) {
    return new Result(await this.interviews.complete(ctx, m, id, dto), 'Interview marked completed');
  }

  @Post('interviews/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async cancelInterview(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InterviewActionDto,
  ) {
    return new Result(await this.interviews.cancel(ctx, m, id, dto), 'Interview cancelled');
  }

  @Get('interviews/:id/feedback')
  @RequirePermissions('recruitment.view')
  listInterviewFeedback(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.interviews.listFeedback(ctx, id);
  }

  @Put('interviews/:id/feedback')
  @RequirePermissions('recruitment.interview')
  async saveFeedbackDraft(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveFeedbackDto,
  ) {
    return new Result(await this.interviews.saveFeedbackDraft(ctx, m, id, dto), 'Interview feedback draft saved');
  }

  @Post('interviews/:id/feedback/submit')
  @HttpCode(200)
  @RequirePermissions('recruitment.interview')
  async submitFeedback(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitFeedbackDto,
  ) {
    return new Result(await this.interviews.submitFeedback(ctx, m, id, dto), 'Interview feedback submitted');
  }

  // ------------------------------------------------------------------ offers & hire

  @Get('offers')
  @RequirePermissions('recruitment.view')
  listOffers(@CurrentContext() ctx: RequestContext, @Query() q: ListOffersDto) {
    return this.offers.list(ctx, q);
  }

  @Post('offers')
  @RequirePermissions('recruitment.manage')
  async createOffer(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateOfferDto) {
    return new Result(await this.offers.create(ctx, m, dto), 'Job offer created');
  }

  @Get('offers/:id')
  @RequirePermissions('recruitment.view')
  getOffer(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.offers.get(ctx, id);
  }

  @Patch('offers/:id')
  @RequirePermissions('recruitment.manage')
  async updateOffer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOfferDto,
  ) {
    return new Result(await this.offers.update(ctx, m, id, dto), 'Job offer updated');
  }

  @Post('offers/:id/submit')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async submitOffer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OfferActionDto,
  ) {
    return new Result(await this.offers.submit(ctx, m, id, dto), 'Job offer submitted');
  }

  @Post('offers/:id/send')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async sendOffer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OfferActionDto,
  ) {
    return new Result(await this.offers.send(ctx, m, id, dto), 'Job offer sent');
  }

  @Post('offers/:id/accept')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async acceptOffer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OfferActionDto,
  ) {
    return new Result(await this.offers.accept(ctx, m, id, dto), 'Job offer accepted');
  }

  @Post('offers/:id/decline')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async declineOffer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DeclineOfferDto,
  ) {
    return new Result(await this.offers.decline(ctx, m, id, dto), 'Job offer declined');
  }

  @Post('offers/:id/expire')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async expireOffer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OfferActionDto,
  ) {
    return new Result(await this.offers.expire(ctx, m, id, dto), 'Job offer expired');
  }

  @Post('offers/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async cancelOffer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OfferActionDto,
  ) {
    return new Result(await this.offers.cancel(ctx, m, id, dto), 'Job offer cancelled');
  }

  @Post('offers/:id/hire')
  @HttpCode(200)
  @RequirePermissions('recruitment.manage')
  async hireOffer(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HireFromOfferDto,
  ) {
    return new Result(await this.offers.hire(ctx, m, id, dto), 'Candidate hired and employee created');
  }

  // ------------------------------------------------------------------ reports

  @Get('reports/funnel')
  @RequirePermissions('recruitment.view')
  funnelReport(@CurrentContext() ctx: RequestContext, @Query() q: FunnelReportDto) {
    return this.applications.funnelReport(ctx, q);
  }
}
