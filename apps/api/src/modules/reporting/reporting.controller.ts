import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  CreateScheduledReportDto,
  DashboardQueryDto,
  ExportReportQueryDto,
  ListReportExecutionsDto,
  ListScheduledReportsDto,
  ReportQueryDto,
  UpdateScheduledReportDto,
} from './dto/reporting.dto';
import { ReportingService } from './reporting.service';

@ApiTags('reporting')
@Controller('reports')
export class ReportingController {
  constructor(private readonly reporting: ReportingService) {}

  // ---- executive dashboard ----

  @Get('dashboard')
  @RequirePermissions('reports.view')
  dashboard(@CurrentContext() ctx: RequestContext, @Query() q: DashboardQueryDto) {
    return this.reporting.getDashboard(ctx, q);
  }

  // ---- tabular reports & exports ----

  @Get('run/:reportType')
  @RequirePermissions('reports.view')
  runReport(
    @CurrentContext() ctx: RequestContext,
    @Param('reportType') reportType: string,
    @Query() q: ReportQueryDto,
  ) {
    return this.reporting.runReport(ctx, reportType, q);
  }

  @Get('export/:reportType')
  @RequirePermissions('reports.export')
  async exportReport(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('reportType') reportType: string,
    @Query() q: ExportReportQueryDto,
    @Res() res: Response,
  ) {
    const out = await this.reporting.exportReport(ctx, meta, reportType, q);
    res.set({
      'Content-Type': out.contentType,
      'Content-Disposition': `attachment; filename="${out.filename}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.send(out.body);
  }

  // ---- scheduled reports ----

  @Get('schedules')
  @RequirePermissions('reports.schedules.manage')
  listSchedules(@CurrentContext() ctx: RequestContext, @Query() q: ListScheduledReportsDto) {
    return this.reporting.listSchedules(ctx, q);
  }

  @Post('schedules')
  @RequirePermissions('reports.schedules.manage')
  async createSchedule(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Body() dto: CreateScheduledReportDto,
  ) {
    return new Result(await this.reporting.createSchedule(ctx, meta, dto), 'Scheduled report created');
  }

  @Get('schedules/:id')
  @RequirePermissions('reports.schedules.manage')
  getSchedule(
    @CurrentContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.reporting.getSchedule(ctx, id);
  }

  @Patch('schedules/:id')
  @RequirePermissions('reports.schedules.manage')
  async updateSchedule(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateScheduledReportDto,
  ) {
    return new Result(await this.reporting.updateSchedule(ctx, meta, id, dto), 'Scheduled report updated');
  }

  @Delete('schedules/:id')
  @HttpCode(200)
  @RequirePermissions('reports.schedules.manage')
  async deleteSchedule(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.reporting.deleteSchedule(ctx, meta, id);
    return new Result(null, 'Scheduled report deleted');
  }

  @Post('schedules/:id/run')
  @HttpCode(200)
  @RequirePermissions('reports.schedules.manage')
  async runSchedule(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() meta: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return new Result(await this.reporting.runScheduleNow(ctx, meta, id), 'Scheduled report executed');
  }

  // ---- execution history ----

  @Get('executions')
  @RequirePermissions('reports.view')
  listExecutions(@CurrentContext() ctx: RequestContext, @Query() q: ListReportExecutionsDto) {
    return this.reporting.listExecutions(ctx, q);
  }
}
