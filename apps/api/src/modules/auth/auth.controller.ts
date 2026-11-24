import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Authenticated, CurrentContext, Public } from '../../common/auth/decorators';
import type { RequestContext } from '../../common/auth/request-context';
import { Result } from '../../common/http/api-response';
import { AuthCookieService } from './auth-cookie.service';
import { AuthService, ClientMeta } from './auth.service';
import { LoginDto, SwitchCompanyDto } from './dto/auth.dto';

const meta = (req: Request): ClientMeta => ({
  ip: req.ip,
  userAgent: req.headers['user-agent'],
  correlationId: req.id !== undefined ? String(req.id) : undefined,
});

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: AuthCookieService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { tokens, profile } = await this.auth.login(dto, meta(req));
    this.cookies.set(res, tokens);
    return new Result(profile, 'Logged in');
  }

  /** Cookie-authenticated, so it carries the same CSRF requirement as any mutation. */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.cookies.assertCsrf(req);
    const tokens = await this.auth.refresh(this.cookies.cookie(req, 'refresh'), meta(req));
    this.cookies.set(res, tokens);
    return new Result(null, 'Session refreshed');
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.cookies.assertCsrf(req);
    await this.auth.logout(this.cookies.cookie(req, 'refresh'), meta(req));
    this.cookies.clear(res);
    return new Result(null, 'Logged out');
  }

  @Authenticated()
  @Get('me')
  me(@CurrentContext() ctx: RequestContext) {
    return this.auth.profile(ctx.userId, ctx.companyId);
  }

  @Authenticated()
  @Post('switch-company')
  @HttpCode(200)
  async switchCompany(@CurrentContext() ctx: RequestContext, @Body() dto: SwitchCompanyDto, @Req() req: Request) {
    return new Result(await this.auth.switchCompany(ctx.userId, ctx.sessionId, dto.companyId, meta(req)), 'Company switched');
  }

  @Authenticated()
  @Get('sessions')
  sessions(@CurrentContext() ctx: RequestContext) {
    return this.auth.listSessions(ctx.userId, ctx.sessionId);
  }

  @Authenticated()
  @Delete('sessions/:id')
  @HttpCode(200)
  async revokeSession(@CurrentContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.auth.revokeOwnSession(ctx.userId, id);
    return new Result(null, 'Session revoked');
  }
}
