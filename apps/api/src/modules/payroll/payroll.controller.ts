import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  ApprovePayrollRunDto,
  CancelPayrollRunDto,
  CreateEmployeeSalaryDto,
  CreatePayrollRunDto,
  CreateSalaryComponentDto,
  CreateSalaryStructureDto,
  CreateStatutoryRuleDto,
  ListEmployeeSalariesDto,
  ListPayrollRunsDto,
  ListPayslipsDto,
  ListSalaryComponentsDto,
  ListSalaryStructuresDto,
  ListStatutoryRulesDto,
  MarkPaidPayrollRunDto,
  MyPayslipsDto,
  RecalculatePayrollRunDto,
  SubmitPayrollRunDto,
  UpdateEmployeeSalaryDto,
  UpdatePayrollItemSheetDto,
  UpdateSalaryComponentDto,
  UpdateSalaryStructureDto,
  UpdateStatutoryRuleDto,
} from './dto/payroll.dto';
import { PayrollConfigService } from './payroll-config.service';
import { PayrollRunService } from './payroll-run.service';

@ApiTags('payroll')
@Controller('payroll')
export class PayrollController {
  constructor(
    private readonly config: PayrollConfigService,
    private readonly runs: PayrollRunService,
  ) {}

  // ---- salary components ----

  @Get('components')
  @RequirePermissions('payroll.view')
  listComponents(@CurrentContext() ctx: RequestContext, @Query() q: ListSalaryComponentsDto) {
    return this.config.listComponents(ctx, q);
  }

  @Post('components')
  @RequirePermissions('payroll.process')
  async createComponent(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateSalaryComponentDto,
  ) {
    return new Result(await this.config.createComponent(ctx, m, dto), 'Salary component created');
  }

  @Get('components/:id')
  @RequirePermissions('payroll.view')
  getComponent(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.config.getComponent(ctx, id);
  }

  @Patch('components/:id')
  @RequirePermissions('payroll.process')
  async updateComponent(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSalaryComponentDto,
  ) {
    return new Result(await this.config.updateComponent(ctx, m, id, dto), 'Salary component updated');
  }

  // ---- salary structures ----

  @Get('structures')
  @RequirePermissions('payroll.view')
  listStructures(@CurrentContext() ctx: RequestContext, @Query() q: ListSalaryStructuresDto) {
    return this.config.listStructures(ctx, q);
  }

  @Post('structures')
  @RequirePermissions('payroll.process')
  async createStructure(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateSalaryStructureDto,
  ) {
    return new Result(await this.config.createStructure(ctx, m, dto), 'Salary structure created');
  }

  @Get('structures/:id')
  @RequirePermissions('payroll.view')
  getStructure(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.config.getStructure(ctx, id);
  }

  @Patch('structures/:id')
  @RequirePermissions('payroll.process')
  async updateStructure(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSalaryStructureDto,
  ) {
    return new Result(await this.config.updateStructure(ctx, m, id, dto), 'Salary structure updated');
  }

  // ---- employee salaries (effective-dated) ----

  @Get('employee-salaries')
  @RequirePermissions('payroll.view')
  listEmployeeSalaries(@CurrentContext() ctx: RequestContext, @Query() q: ListEmployeeSalariesDto) {
    return this.config.listEmployeeSalaries(ctx, q);
  }

  @Post('employee-salaries')
  @RequirePermissions('payroll.process')
  async createEmployeeSalary(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateEmployeeSalaryDto,
  ) {
    return new Result(await this.config.createEmployeeSalary(ctx, m, dto), 'Employee salary assigned');
  }

  @Get('employee-salaries/:id')
  @RequirePermissions('payroll.view')
  getEmployeeSalary(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.config.getEmployeeSalary(ctx, id);
  }

  @Patch('employee-salaries/:id')
  @RequirePermissions('payroll.process')
  async updateEmployeeSalary(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEmployeeSalaryDto,
  ) {
    return new Result(await this.config.updateEmployeeSalary(ctx, m, id, dto), 'Employee salary updated');
  }

  // ---- statutory rules (data-driven, effective-dated) ----

  @Get('statutory-rules')
  @RequirePermissions('payroll.view')
  listStatutoryRules(@CurrentContext() ctx: RequestContext, @Query() q: ListStatutoryRulesDto) {
    return this.config.listStatutoryRules(ctx, q);
  }

  @Post('statutory-rules')
  @RequirePermissions('payroll.process')
  async createStatutoryRule(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreateStatutoryRuleDto,
  ) {
    return new Result(await this.config.createStatutoryRule(ctx, m, dto), 'Statutory rule created');
  }

  @Get('statutory-rules/:id')
  @RequirePermissions('payroll.view')
  getStatutoryRule(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.config.getStatutoryRule(ctx, id);
  }

  @Patch('statutory-rules/:id')
  @RequirePermissions('payroll.process')
  async updateStatutoryRule(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStatutoryRuleDto,
  ) {
    return new Result(await this.config.updateStatutoryRule(ctx, m, id, dto), 'Statutory rule updated');
  }

  // ---- payroll runs ----

  @Get('runs')
  @RequirePermissions('payroll.view')
  listRuns(@CurrentContext() ctx: RequestContext, @Query() q: ListPayrollRunsDto) {
    return this.runs.listRuns(ctx, q);
  }

  @Post('runs')
  @RequirePermissions('payroll.process')
  async createRun(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Body() dto: CreatePayrollRunDto,
  ) {
    return new Result(await this.runs.createRun(ctx, m, dto), 'Payroll run created');
  }

  @Get('runs/:id')
  @RequirePermissions('payroll.view')
  getRun(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.runs.getRun(ctx, id);
  }

  @Post('runs/:id/recalculate')
  @HttpCode(200)
  @RequirePermissions('payroll.process')
  async recalculateRun(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecalculatePayrollRunDto,
  ) {
    return new Result(await this.runs.recalculateRun(ctx, m, id, dto), 'Payroll run recalculated');
  }

  @Patch('runs/:id/items/:itemId')
  @RequirePermissions('payroll.process')
  async updateRunItemSheet(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdatePayrollItemSheetDto,
  ) {
    return new Result(await this.runs.updateRunItemSheet(ctx, m, id, itemId, dto), 'Payslip sheet updated');
  }

  @Post('runs/:id/submit')
  @HttpCode(200)
  @RequirePermissions('payroll.process')
  async submitRun(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubmitPayrollRunDto,
  ) {
    return new Result(await this.runs.submitRun(ctx, m, id, dto), 'Payroll run submitted for approval');
  }

  @Post('runs/:id/approve')
  @HttpCode(200)
  @RequirePermissions('payroll.approve')
  async approveRun(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApprovePayrollRunDto,
  ) {
    return new Result(await this.runs.approveRun(ctx, m, id, dto), 'Payroll run approved');
  }

  @Post('runs/:id/mark-paid')
  @HttpCode(200)
  @RequirePermissions('payroll.post')
  async markPaid(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkPaidPayrollRunDto,
  ) {
    return new Result(await this.runs.markPaid(ctx, m, id, dto), 'Payroll run marked paid');
  }

  @Post('runs/:id/cancel')
  @HttpCode(200)
  @RequirePermissions('payroll.process')
  async cancelRun(
    @CurrentContext() ctx: RequestContext,
    @RequestMeta() m: RequestMetadata,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPayrollRunDto,
  ) {
    return new Result(await this.runs.cancelRun(ctx, m, id, dto), 'Payroll run cancelled');
  }

  // ---- payslips (HR & self-service) ----

  @Get('payslips')
  @RequirePermissions('payroll.view')
  listPayslips(@CurrentContext() ctx: RequestContext, @Query() q: ListPayslipsDto) {
    return this.runs.listPayslips(ctx, q);
  }

  @Get('payslips/:id')
  @RequirePermissions('payroll.view')
  getPayslip(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.runs.getPayslip(ctx, id);
  }

  @Get('my-payslips')
  @RequirePermissions('ess.access')
  myPayslips(@CurrentContext() ctx: RequestContext, @Query() q: MyPayslipsDto) {
    return this.runs.myPayslips(ctx, q);
  }

  @Get('my-payslips/:id')
  @RequirePermissions('ess.access')
  getMyPayslip(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.runs.getMyPayslip(ctx, id);
  }
}
