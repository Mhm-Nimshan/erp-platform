import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { BusinessRuleException } from '../../common/errors/business.exception';
import type { RequestContext } from '../../common/auth/request-context';

/**
 * No privilege escalation: an actor may only grant, create or remove access made of permissions
 * they hold themselves. Prevents a "users.manage" admin from minting a Super Admin.
 */
export function assertGrantable(actor: ReadonlySet<string>, keys: Iterable<string>): void {
  const missing = [...new Set(keys)].filter((k) => !actor.has(k));
  if (missing.length > 0) {
    throw new ForbiddenException({
      code: 'PRIVILEGE_ESCALATION',
      message: 'You cannot grant or change access that exceeds your own permissions',
    });
  }
}

/** Users must not alter their own access. */
export function assertNotSelf(ctx: RequestContext, targetUserId: string, what = 'your own access'): void {
  if (ctx.userId === targetUserId) {
    throw new BusinessRuleException('SELF_MODIFICATION', `You cannot change ${what}`, 422);
  }
}

export const versionMismatch = () =>
  new BusinessRuleException('VERSION_MISMATCH', 'The record was changed by someone else; reload and try again', 409);

export const notFound = (what: string) => new NotFoundException(`${what} not found`);
