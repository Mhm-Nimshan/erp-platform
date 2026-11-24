import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import {
  AccrueDto, AdjustLeaveDto, ApplyLeaveDto, BalancesDto, CalendarDto, CancelLeaveDto, CreateHolidayDto, CreateLeaveTypeDto, ListHolidaysDto,
  ListLeaveRequestsDto, ListLeaveTypesDto, RolloverDto, UpdateLeaveTypeDto,
} from './dto/leave.dto';
import { LeaveConfigService } from './leave-config.service';
import { LeaveService } from './leave.service';

@ApiTags('leave')
@Controller()
export class LeaveController {
  constructor(
    private readonly leave: LeaveService,
    private readonly config: LeaveConfigService,
  ) {}

  // ---- leave types and holidays (everyone can read them to apply; HR manages) ----
  @Get('leave-types') @Authenticated()
  types(@CurrentContext() ctx: RequestContext, @Query() q: ListLeaveTypesDto) {
    return this.config.listTypes(ctx, !!q.includeInactive && ctx.permissions.has('leave.manage'));
  }

  @Post('leave-types') @RequirePermissions('leave.manage')
  async createType(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateLeaveTypeDto) {
    return new Result(await this.config.createType(ctx, m, dto), 'Leave type created');
  }

  @Patch('leave-types/:id') @RequirePermissions('leave.manage')
  async updateType(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLeaveTypeDto) {
    return new Result(await this.config.updateType(ctx, m, id, dto), 'Leave type updated');
  }

  @Get('holidays') @Authenticated()
  holidays(@CurrentContext() ctx: RequestContext, @Query() q: ListHolidaysDto) {
    return this.config.listHolidays(ctx, q.year);
  }

  @Post('holidays') @RequirePermissions('leave.manage')
  async createHoliday(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: CreateHolidayDto) {
    return new Result(await this.config.createHoliday(ctx, m, dto), 'Holiday added');
  }

  @Delete('holidays/:id') @HttpCode(200) @RequirePermissions('leave.manage')
  async deleteHoliday(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string) {
    await this.config.deleteHoliday(ctx, m, id);
    return new Result(null, 'Holiday removed');
  }

  // ---- requests: the service enforces "own request" vs "on behalf" vs "HR" rules ----
  @Get('leave/balances') @Authenticated()
  balances(@CurrentContext() ctx: RequestContext, @Query() q: BalancesDto) {
    return this.leave.balances(ctx, q);
  }

  @Post('leave/requests') @Authenticated()
  async apply(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: ApplyLeaveDto) {
    return new Result(await this.leave.apply(ctx, m, dto), 'Leave request submitted');
  }

  @Get('leave/requests') @Authenticated()
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListLeaveRequestsDto) {
    return this.leave.list(ctx, q);
  }

  @Get('leave/requests/:id') @Authenticated()
  get(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.leave.get(ctx, id);
  }

  @Post('leave/requests/:id/cancel') @HttpCode(200) @Authenticated()
  async cancel(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelLeaveDto) {
    return new Result(await this.leave.cancel(ctx, m, id, dto), 'Leave request cancelled');
  }

  @Get('leave/calendar') @RequirePermissions('leave.view')
  calendar(@CurrentContext() ctx: RequestContext, @Query() q: CalendarDto) {
    return this.leave.calendar(ctx, q);
  }

  // ---- HR operations ----
  @Post('leave/adjustments') @RequirePermissions('leave.manage')
  async adjust(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: AdjustLeaveDto) {
    return new Result(await this.leave.adjust(ctx, m, dto), 'Adjustment recorded');
  }

  @Post('leave/entitlements/accrue') @HttpCode(200) @RequirePermissions('leave.manage')
  async accrue(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: AccrueDto) {
    return new Result(await this.leave.accrueAs(ctx, m, dto.year), 'Entitlements accrued');
  }

  @Post('leave/entitlements/rollover') @HttpCode(200) @RequirePermissions('leave.manage')
  async rollover(@CurrentContext() ctx: RequestContext, @RequestMeta() m: RequestMetadata, @Body() dto: RolloverDto) {
    return new Result(await this.leave.rollover(ctx, m, dto.fromYear), 'Year rolled over');
  }
}
