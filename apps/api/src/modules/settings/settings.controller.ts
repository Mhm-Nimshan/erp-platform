import { Body, Controller, Delete, Get, HttpCode, Param, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Allow } from 'class-validator';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { RequestMeta, RequestMetadata } from '../../common/auth/request-meta';
import { Result } from '../../common/http/api-response';
import { SettingsService } from './settings.service';

class SetSettingDto {
  /** Validated against the setting's own schema in the service. */
  @Allow()
  value!: unknown;
}

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  /** Effective settings are readable by every signed-in user (formats and display rules, never secrets). */
  @Get() @Authenticated()
  list(@CurrentContext() ctx: RequestContext) {
    return this.settings.list(ctx);
  }

  @Put(':key') @RequirePermissions('settings.manage')
  async set(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('key') key: string, @Body() dto: SetSettingDto) {
    return new Result(await this.settings.set(ctx, meta, key, dto.value), 'Setting saved');
  }

  @Delete(':key') @HttpCode(200) @RequirePermissions('settings.manage')
  async reset(@CurrentContext() ctx: RequestContext, @RequestMeta() meta: RequestMetadata, @Param('key') key: string) {
    return new Result(await this.settings.reset(ctx, meta, key), 'Setting reset to default');
  }
}
