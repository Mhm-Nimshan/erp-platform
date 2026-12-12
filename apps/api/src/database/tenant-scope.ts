import { NULLABLE_TENANT_MODELS, TENANT_MODELS } from './tenant-models';

/**
 * Tenant isolation for MySQL/MariaDB.
 *
 * PostgreSQL enforced tenancy in the database (row level security). MySQL cannot, so every Prisma query issued through
 * `PrismaService.withTenant` is rewritten here: reads/updates/deletes are AND-ed with `companyId = <tenant>`, creates are
 * stamped with the tenant, and a create/update that names a different company fails loudly.
 *
 * Limits (keep these in mind when writing code):
 *  - raw SQL (`$queryRaw`) is NOT rewritten: always filter on company_id yourself;
 *  - relation loads (`include`/`select`) follow foreign keys from an already scoped parent and are not re-filtered;
 *  - nested writes (`create: { lines: { create: [...] } }`) are not stamped: set `companyId` on child rows explicitly.
 */

export class TenantViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantViolationError';
  }
}

type AnyArgs = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const READ_OPS = new Set(['findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy']);
const WHERE_OPS = new Set(['update', 'updateMany', 'updateManyAndReturn', 'delete', 'deleteMany', 'upsert']);

function and(where: unknown, extra: Record<string, unknown>): AnyArgs {
  const w = (where ?? {}) as AnyArgs;
  const existing = w.AND === undefined ? [] : Array.isArray(w.AND) ? w.AND : [w.AND];
  return { ...w, AND: [extra, ...existing] };
}

function assertSameCompany(value: unknown, companyId: string, model: string, what: string): void {
  if (value === undefined) return;
  if (value === null || typeof value === 'string') {
    if (value === companyId) return;
    throw new TenantViolationError(`${model}: ${what} companyId does not match the active tenant`);
  }
  // `{ set: x }` style update payloads
  if (typeof value === 'object' && 'set' in (value as object) && (value as AnyArgs).set === companyId) return;
  throw new TenantViolationError(`${model}: ${what} companyId does not match the active tenant`);
}

function stampCreate(data: AnyArgs, companyId: string, model: string): AnyArgs {
  if (data.company !== undefined) throw new TenantViolationError(`${model}: create via the "company" relation is not allowed in a tenant context; set companyId`);
  if (data.companyId === undefined) return { ...data, companyId };
  // AuditLog: null (platform event) or the tenant itself
  if (data.companyId === null && NULLABLE_TENANT_MODELS.has(model) && model === 'AuditLog') return data;
  assertSameCompany(data.companyId, companyId, model, 'create');
  return data;
}

function stampCreateData(data: unknown, companyId: string, model: string): unknown {
  return Array.isArray(data)
    ? data.map((d) => stampCreate(d as AnyArgs, companyId, model))
    : stampCreate(data as AnyArgs, companyId, model);
}

/** Condition applied to reads: system roles (company null) are readable by every tenant, audit rows are not. */
function readScope(model: string, companyId: string): Record<string, unknown> {
  if (model === 'Role') return { OR: [{ companyId }, { companyId: null }] };
  return { companyId };
}

/** Returns the args to hand to Prisma for this operation, or `args` untouched when the model is not a tenant model. */
export function scopeArgs(model: string, operation: string, args: unknown, companyId: string): unknown {
  if (!TENANT_MODELS.has(model)) return args;
  const a: AnyArgs = { ...((args as AnyArgs | undefined) ?? {}) };

  if (READ_OPS.has(operation)) {
    a.where = and(a.where, readScope(model, companyId));
    return a;
  }

  switch (operation) {
    case 'create':
    case 'createManyAndReturn':
    case 'createMany':
      a.data = stampCreateData(a.data, companyId, model);
      return a;
    case 'upsert':
      a.where = and(a.where, { companyId });
      a.create = stampCreate(a.create, companyId, model);
      if (a.update && typeof a.update === 'object') assertSameCompany((a.update as AnyArgs).companyId, companyId, model, 'update');
      return a;
    default:
      if (WHERE_OPS.has(operation)) {
        a.where = and(a.where, { companyId });
        if (a.data && typeof a.data === 'object') assertSameCompany((a.data as AnyArgs).companyId, companyId, model, 'update');
        return a;
      }
      // Unknown operation on a tenant model: refuse rather than run it unscoped.
      throw new TenantViolationError(`${model}.${operation} is not supported in a tenant context`);
  }
}
