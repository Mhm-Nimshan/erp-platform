import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { cookieSecure, Env } from '../../config/env';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Session cookies. Access and refresh tokens are httpOnly (unreadable by scripts). The CSRF token is a
 * double-submit cookie: scripts read it and echo it in the X-CSRF-Token header on state-changing requests.
 * `__Host-` prefix (Secure, Path=/, no Domain) is used whenever cookies are Secure.
 */
@Injectable()
export class AuthCookieService {
  readonly secure: boolean;
  readonly names: { access: string; refresh: string; csrf: string };
  private readonly accessMs: number;
  private readonly refreshMs: number;

  constructor(config: ConfigService<Env, true>) {
    const env = {
      NODE_ENV: config.get('NODE_ENV', { infer: true }),
      COOKIE_SECURE: config.get('COOKIE_SECURE', { infer: true }),
    } as Env;
    this.secure = cookieSecure(env);
    const p = this.secure ? '__Host-' : '';
    this.names = { access: `${p}erp_at`, refresh: `${p}erp_rt`, csrf: `${p}erp_csrf` };
    this.accessMs = config.get('ACCESS_TTL_SECONDS', { infer: true }) * 1000;
    this.refreshMs = config.get('REFRESH_TTL_DAYS', { infer: true }) * 86_400_000;
  }

  private base(httpOnly: boolean, maxAge: number): CookieOptions {
    return { httpOnly, secure: this.secure, sameSite: 'lax', path: '/', maxAge };
  }

  private clearVariant(res: Response, secure: boolean): void {
    const p = secure ? '__Host-' : '';
    for (const [key, suffix] of [
      ['access', 'erp_at'],
      ['refresh', 'erp_rt'],
      ['csrf', 'erp_csrf'],
    ] as const) {
      res.clearCookie(`${p}${suffix}`, { httpOnly: key !== 'csrf', secure, sameSite: 'lax', path: '/' });
    }
  }

  set(res: Response, t: { access: string; refresh: string; csrf: string }): void {
    // Evict any stale cookies from the opposite COOKIE_SECURE mode so client and server never disagree.
    this.clearVariant(res, !this.secure);
    res.cookie(this.names.access, t.access, this.base(true, this.accessMs));
    res.cookie(this.names.refresh, t.refresh, this.base(true, this.refreshMs));
    res.cookie(this.names.csrf, t.csrf, this.base(false, this.refreshMs));
  }

  clear(res: Response): void {
    this.clearVariant(res, this.secure);
    this.clearVariant(res, !this.secure);
  }

  cookie(req: Request, name: 'access' | 'refresh'): string | undefined {
    const v = (req.cookies as Record<string, unknown> | undefined)?.[this.names[name]];
    return typeof v === 'string' && v.length > 0 ? v : undefined;
  }

  /** Double-submit check for state-changing requests authenticated by cookie. */
  assertCsrf(req: Request): void {
    if (SAFE_METHODS.has(req.method)) return;
    const header = req.headers['x-csrf-token'];
    const cookie = (req.cookies as Record<string, unknown> | undefined)?.[this.names.csrf];
    if (typeof header !== 'string' || typeof cookie !== 'string' || header.length === 0) {
      throw new ForbiddenException({ code: 'CSRF_INVALID', message: 'CSRF token missing or invalid' });
    }
    const a = Buffer.from(header);
    const b = Buffer.from(cookie);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new ForbiddenException({ code: 'CSRF_INVALID', message: 'CSRF token missing or invalid' });
    }
  }
}
