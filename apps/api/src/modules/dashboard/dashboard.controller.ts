import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentContext } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { DashboardService } from './dashboard.service';

@ApiTags('dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /** Home dashboard figures in one call; each section is filtered by the caller's own permissions and branch scope. */
  @Get('summary') @Authenticated()
  summary(@CurrentContext() ctx: RequestContext) {
    return this.dashboard.summary(ctx);
  }
}
