import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { AttendanceService } from './attendance.service';
import { CorrectionsService } from './corrections.service';
import {
  CancelCorrectionDto, CreateAssignmentDto, CreateCorrectionDto, CreateShiftDto, DailySummaryDto, ExportRecordsDto, ImportPunchesDto, ListAssignmentsDto,
  ListCorrectionsDto, ListPunchesDto, ListRecordsDto, ListShiftsDto, ManualPunchDto, MissingDto, MonthlySummaryDto, RecomputeDto, UpdateAssignmentDto, UpdateShiftDto,
} from './dto/attendance.dto';
import { ShiftsService } from './shifts.service';

@ApiTags('attendance')
@Controller('attendance')
export class AttendanceController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly shifts: ShiftsService,
    private readonly corrections: CorrectionsService,
  ) {}

  // ---- self service ----
  @Post('check-in') @RequirePermissions('ess.access')
  async checkIn(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata) {
    return new Result(await this.attendance.punchSelf(ctx, m, 'in'), 'Checked in');
  }

  @Post('check-out') @RequirePermissions('ess.access')
  async checkOut(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata) {
    return new Result(await this.attendance.punchSelf(ctx, m, 'out'), 'Checked out');
  }

  @Get('me/today') @RequirePermissions('ess.access')
  myToday(@CurrentContext() ctx: RequestContext) {
    return this.attendance.myToday(ctx);
  }

  // ---- punches ----
  @Post('punches/manual') @RequirePermissions('attendance.manage')
  async manual(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: ManualPunchDto) {
    return new Result(await this.attendance.manualPunch(ctx, m, dto), 'Punch recorded');
  }

  @Post('import') @HttpCode(200) @RequirePermissions('attendance.manage')
  async import(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: ImportPunchesDto) {
    return new Result(await this.attendance.importPunches(ctx, m, dto), 'Import processed');
  }

  /** The service decides between "own" and "everyone in scope". */
  @Get('punches') @Authenticated()
  punches(@CurrentContext() ctx: RequestContext, @Query() q: ListPunchesDto) {
    return this.attendance.listPunches(ctx, q);
  }

  // ---- records and summaries ----
  @Get('records') @Authenticated()
  records(@CurrentContext() ctx: RequestContext, @Query() q: ListRecordsDto) {
    return this.attendance.listRecords(ctx, q);
  }

  @Get('records/export') @RequirePermissions('reports.export')
  async export(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Query() q: ExportRecordsDto, @Res() res: Response) {
    const { filename, csv } = await this.attendance.exportCsv(ctx, m, q);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    res.send(csv);
  }

  @Get('daily-summary') @RequirePermissions('attendance.view')
  daily(@CurrentContext() ctx: RequestContext, @Query() q: DailySummaryDto) {
    return this.attendance.dailySummary(ctx, q);
  }

  @Get('monthly-summary') @Authenticated()
  monthly(@CurrentContext() ctx: RequestContext, @Query() q: MonthlySummaryDto) {
    return this.attendance.monthlyReport(ctx, q);
  }

  @Get('missing') @RequirePermissions('attendance.view')
  missing(@CurrentContext() ctx: RequestContext, @Query() q: MissingDto) {
    return this.attendance.missing(ctx, q);
  }

  @Post('missing/mark-absent') @HttpCode(200) @RequirePermissions('attendance.manage')
  async markAbsent(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: MissingDto) {
    return new Result(await this.attendance.markAbsent(ctx, m, dto), 'Absences recorded');
  }

  @Post('recompute') @HttpCode(200) @RequirePermissions('attendance.manage')
  async recompute(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: RecomputeDto) {
    return new Result(await this.attendance.recompute(ctx, m, dto), 'Attendance recomputed');
  }

  // ---- shifts ----
  @Get('shifts') @RequirePermissions('attendance.view')
  listShifts(@CurrentContext() ctx: RequestContext, @Query() q: ListShiftsDto) {
    return this.shifts.listShifts(ctx, !!q.includeInactive);
  }

  @Post('shifts') @RequirePermissions('attendance.manage')
  async createShift(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateShiftDto) {
    return new Result(await this.shifts.createShift(ctx, m, dto), 'Shift created');
  }

  @Get('shifts/:id') @RequirePermissions('attendance.view')
  getShift(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.shifts.getShift(ctx, id);
  }

  @Patch('shifts/:id') @RequirePermissions('attendance.manage')
  async updateShift(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateShiftDto) {
    return new Result(await this.shifts.updateShift(ctx, m, id, dto), 'Shift updated');
  }

  // ---- shift assignments ----
  @Get('shift-assignments') @RequirePermissions('attendance.view')
  listAssignments(@CurrentContext() ctx: RequestContext, @Query() q: ListAssignmentsDto) {
    return this.shifts.listAssignments(ctx, q);
  }

  @Post('shift-assignments') @RequirePermissions('attendance.manage')
  async createAssignment(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateAssignmentDto) {
    return new Result(await this.shifts.createAssignment(ctx, m, dto), 'Shift assigned');
  }

  @Patch('shift-assignments/:id') @RequirePermissions('attendance.manage')
  async updateAssignment(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAssignmentDto) {
    return new Result(await this.shifts.updateAssignment(ctx, m, id, dto), 'Assignment updated');
  }

  @Delete('shift-assignments/:id') @HttpCode(200) @RequirePermissions('attendance.manage')
  async deleteAssignment(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    await this.shifts.deleteAssignment(ctx, m, id);
    return new Result(null, 'Assignment removed');
  }

  // ---- corrections (approval runs through the workflow engine: POST /workflows/instances/:id/act) ----
  @Post('corrections') @Authenticated()
  async createCorrection(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateCorrectionDto) {
    return new Result(await this.corrections.create(ctx, m, dto), 'Correction submitted');
  }

  @Get('corrections') @Authenticated()
  listCorrections(@CurrentContext() ctx: RequestContext, @Query() q: ListCorrectionsDto) {
    return this.corrections.list(ctx, q);
  }

  @Get('corrections/:id') @Authenticated()
  getCorrection(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.corrections.get(ctx, id);
  }

  @Post('corrections/:id/cancel') @HttpCode(200) @Authenticated()
  async cancelCorrection(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelCorrectionDto) {
    return new Result(await this.corrections.cancel(ctx, m, id, dto), 'Correction cancelled');
  }
}
