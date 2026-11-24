import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Authenticated, CurrentContext, RequirePermissions } from '../../common/auth/decorators';
import { RequestContext } from '../../common/auth/request-context';
import { Result } from '../../common/http/api-response';
import { ListNotificationsDto, SetPreferenceDto, UpsertTemplateDto } from './dto/notification.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  // ---- the signed-in user's own inbox (no extra permission: scoped to the caller) ----

  @Get('notifications') @Authenticated()
  list(@CurrentContext() ctx: RequestContext, @Query() q: ListNotificationsDto) {
    return this.notifications.list(ctx, q);
  }

  @Get('notifications/unread-count') @Authenticated()
  unread(@CurrentContext() ctx: RequestContext) {
    return this.notifications.unreadCount(ctx);
  }

  @Post('notifications/read-all') @HttpCode(200) @Authenticated()
  async readAll(@CurrentContext() ctx: RequestContext) {
    return new Result(await this.notifications.markAllRead(ctx), 'All notifications marked as read');
  }

  @Post('notifications/:id/read') @HttpCode(200) @Authenticated()
  async read(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return new Result(await this.notifications.markRead(ctx, id), 'Notification marked as read');
  }

  @Get('notification-preferences') @Authenticated()
  preferences(@CurrentContext() ctx: RequestContext) {
    return this.notifications.preferences(ctx);
  }

  @Put('notification-preferences') @Authenticated()
  async setPreference(@CurrentContext() ctx: RequestContext, @Body() dto: SetPreferenceDto) {
    return new Result(await this.notifications.setPreference(ctx, dto), 'Preference saved');
  }

  // ---- company templates (admin) ----

  @Get('notification-templates') @RequirePermissions('settings.manage')
  templates(@CurrentContext() ctx: RequestContext) {
    return this.notifications.listTemplates(ctx);
  }

  @Put('notification-templates/:type') @RequirePermissions('settings.manage')
  async upsertTemplate(@CurrentContext() ctx: RequestContext, @Param('type') type: string, @Body() dto: UpsertTemplateDto) {
    return new Result(await this.notifications.upsertTemplate(ctx, type, dto), 'Template saved');
  }

  @Delete('notification-templates/:type') @HttpCode(200) @RequirePermissions('settings.manage')
  async resetTemplate(@CurrentContext() ctx: RequestContext, @Param('type') type: string) {
    return new Result(await this.notifications.resetTemplate(ctx, type), 'Template reset to default');
  }
}
