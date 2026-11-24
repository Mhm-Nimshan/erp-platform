import { createParamDecorator, ExecutionContext, SetMetadata, UnauthorizedException } from '@nestjs/common';
import type { RequestContext, RequestWithContext } from './request-context';

export const IS_PUBLIC = 'erp:isPublic';
export const PERMISSIONS = 'erp:permissions';
export const AUTH_ONLY = 'erp:authOnly';

/** Requires a valid session but no specific permission (own-profile style endpoints). */
export const Authenticated = () => SetMetadata(AUTH_ONLY, true);

/** Explicitly marks an endpoint as not requiring authentication (login, health, ...). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Declares the permission keys (all required) for an endpoint, e.g. @RequirePermissions('employees.view'). */
export const RequirePermissions = (...keys: string[]) => SetMetadata(PERMISSIONS, keys);

/** Injects the authenticated RequestContext. */
export const CurrentContext = createParamDecorator((_: unknown, host: ExecutionContext): RequestContext => {
  const ctx = host.switchToHttp().getRequest<RequestWithContext>().ctx;
  if (!ctx) throw new UnauthorizedException();
  return ctx;
});
