import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../database/prisma.service';
import { IS_PUBLIC } from '../../common/auth/decorators';
import type { RequestWithContext } from '../../common/auth/request-context';
import { RbacService } from '../rbac/rbac.service';
import { AuthCookieService } from './auth-cookie.service';
import { TokenService } from './token.service';

/**
 * Authenticates the request and builds req.ctx from the verified session. The active company comes from the
 * server-side session row, never from the request. Cookie-authenticated mutations must pass the CSRF check;
 * bearer-token callers are exempt (a browser never attaches an Authorization header on its own).
 * Public routes continue unauthenticated when no valid session is present.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly cookies: AuthCookieService,
    private readonly prisma: PrismaService,
    private readonly rbac: RbacService,
  ) {}

  async canActivate(host: ExecutionContext): Promise<boolean> {
    const isPublic = !!this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [host.getHandler(), host.getClass()]);
    const req = host.switchToHttp().getRequest<RequestWithContext>();

    const bearer = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const token = bearer ?? this.cookies.cookie(req, 'access');
    if (!token) return this.deny(isPublic, 'Authentication required');

    let claims;
    try {
      claims = await this.tokens.verifyAccess(token);
    } catch {
      return this.deny(isPublic, 'Invalid or expired token');
    }

    if (!isPublic && !bearer) this.cookies.assertCsrf(req);

    // One indexed lookup (primary key + join on the user) instead of loading the full session and user rows.
    // Never cached: revocation, logout and user deactivation must take effect on the very next request.
    const session = await this.prisma.userSession.findFirst({
      where: {
        id: claims.sid,
        userId: claims.sub,
        revokedAt: null,
        absoluteExpiresAt: { gt: new Date() },
        user: { status: 'active' },
      },
      select: { id: true, userId: true, companyId: true },
    });
    if (!session) {
      return this.deny(isPublic, 'Session is no longer valid');
    }
    if (!session.companyId) {
      if (isPublic) return true;
      throw new ForbiddenException({ code: 'NO_COMPANY_ACCESS', message: 'No active company' });
    }

    const access = await this.rbac.loadAccess(session.userId, session.companyId);
    if (access.assignmentCount === 0) {
      if (isPublic) return true;
      throw new ForbiddenException({ code: 'NO_COMPANY_ACCESS', message: 'Access to this company was revoked' });
    }

    req.ctx = {
      userId: session.userId,
      sessionId: session.id,
      companyId: session.companyId,
      branchIds: access.branchIds,
      permissions: access.permissions,
    };
    return true;
  }

  private deny(isPublic: boolean, message: string): boolean {
    if (isPublic) return true;
    throw new UnauthorizedException(message);
  }
}
