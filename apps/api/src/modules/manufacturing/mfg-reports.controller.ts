import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { MfgReportsService } from './mfg-reports.service';

@ApiTags('manufacturing-reports')
@ApiBearerAuth()
@Controller('manufacturing/analytics')
export class MfgReportsController {
  constructor(private readonly service: MfgReportsService) {}

  @Get(':reportKey')
  @RequirePermissions('manufacturing.reports.view')
  runReport(
    @CurrentContext() ctx: RequestContext,
    @Param('reportKey') reportKey: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('branchId') branchId?: string,
    @Query('employeeId') employeeId?: string,
  ) {
    return this.service.runReport(ctx, reportKey, { from, to, branchId, employeeId });
  }

  @Get(':reportKey/export')
  @RequirePermissions('manufacturing.reports.export')
  async exportReport(
    @CurrentContext() ctx: RequestContext,
    @Param('reportKey') reportKey: string,
    @Query('format') format: 'xlsx' | 'csv' = 'xlsx',
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('branchId') branchId?: string,
    @Query('employeeId') employeeId?: string,
    @Res() res?: Response,
  ) {
    const result = await this.service.runReport(ctx, reportKey, { from, to, branchId, employeeId });
    const dateStamp = new Date().toISOString().slice(0, 10);

    if (format === 'csv') {
      const csv = this.service.exportReportCsv(result);
      res!.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res!.setHeader('Content-Disposition', `attachment; filename="${reportKey}_${dateStamp}.csv"`);
      res!.send(csv);
      return;
    }

    const xlsx = await this.service.exportReportXlsx(result);
    res!.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res!.setHeader('Content-Disposition', `attachment; filename="${reportKey}_${dateStamp}.xlsx"`);
    res!.send(xlsx);
  }
}
