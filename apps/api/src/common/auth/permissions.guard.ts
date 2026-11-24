import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RequestWithContext } from './request-context';
import { AUTH_ONLY, IS_PUBLIC, PERMISSIONS } from './decorators';

/**
 * Default-deny authorization. Runs after the AuthGuard has populated req.ctx.
 * - @Public()               -> allowed without a session
 * - @RequirePermissions(..) -> every listed permission must be held
 * - neither                 -> denied (a missing declaration is a bug, never an open door)
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly logger = new Logger(PermissionsGuard.name);
  constructor(private readonly reflector: Reflector) {}

  canActivate(host: ExecutionContext): boolean {
    const targets = [host.getHandler(), host.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const ctx = host.switchToHttp().getRequest<RequestWithContext>().ctx;
    if (!ctx) throw new UnauthorizedException('Authentication required');

    if (this.reflector.getAllAndOverride<boolean>(AUTH_ONLY, targets)) return true;

    const required = this.reflector.getAllAndOverride<string[] | undefined>(PERMISSIONS, targets);
    if (!required || required.length === 0) {
      this.logger.error(`Route ${host.getClass().name}.${host.getHandler().name} declares no permissions; denied`);
      throw new ForbiddenException('Access denied');
    }
    if (!required.every((p) => ctx.permissions.has(p))) throw new ForbiddenException('Access denied');
    return true;
  }
}
