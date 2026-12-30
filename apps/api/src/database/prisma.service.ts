import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import { TenantContext } from './tenant-context';
import { scopeArgs } from './tenant-scope';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Writes to these models change what someone may do, so cached access (RbacService) must be dropped after commit. */
const ACCESS_MODELS = new Set(['Role', 'RolePermission', 'UserRoleAssignment', 'UserPermissionOverride', 'Permission']);
const READ_OPERATIONS = new Set(['findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy']);

interface TxState {
  accessChanged: boolean;
}

/**
 * Parses `mysql://user:password@host:3306/database?connection_limit=10` (the password may be URL-encoded, which
 * matters for generated cPanel passwords full of symbols) into a driver config.
 */
/**
 * Text protocol (`query`) instead of prepared statements (`execute`): MySQL refuses SAVEPOINT / RELEASE SAVEPOINT / DDL in the
 * prepared-statement protocol, and the services use savepoints to retry a failed posting without aborting the transaction.
 */
export const ADAPTER_OPTIONS = { useTextProtocol: true } as const;

export function parseDatabaseUrl(connectionString: string) {
  const url = new URL(connectionString);
  if (url.protocol !== 'mysql:' && url.protocol !== 'mariadb:') {
    throw new Error('DATABASE_URL must start with mysql:// (MySQL / MariaDB)');
  }
  const limit = Number(url.searchParams.get('connection_limit') ?? 10);
  return {
    host: decodeURIComponent(url.hostname),
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    connectionLimit: Number.isInteger(limit) && limit > 0 ? limit : 10,
    // Every DATETIME is stored and read as UTC; the application converts to the company time zone for display.
    timezone: 'Z',
    allowPublicKeyRetrieval: true,
    // The services were written against PostgreSQL's default, READ COMMITTED: every statement sees the latest committed rows
    // (overlap triggers and "check then write" logic rely on it). MySQL/MariaDB default to REPEATABLE READ, which would
    // keep showing a stale snapshot inside a transaction.
    initSql: 'SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED',
    // Return DECIMAL/BIGINT as strings so Prisma (not the driver) controls precision.
    decimalAsNumber: false,
    bigIntAsNumber: false,
    ssl: url.searchParams.get('ssl') === 'true' ? { rejectUnauthorized: false } : undefined,
  };
}

/** The tenant-scoped client only needs to open transactions; its model delegates are reached through `tx`. */
interface ScopedClient {
  $transaction<R>(fn: (tx: Prisma.TransactionClient) => Promise<R>): Promise<R>;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  /** One scoped client per company: creating an extension is cheap, but there is no reason to rebuild it per request. */
  private readonly scoped = new Map<string, ScopedClient>();
  /** Tracks, per tenant transaction, whether it wrote to an access-control table. */
  private readonly txState = new AsyncLocalStorage<TxState>();
  private readonly accessListeners = new Set<() => void>();

  constructor(connectionString: string = process.env.DATABASE_URL ?? '') {
    super({ adapter: new PrismaMariaDb(parseDatabaseUrl(connectionString), ADAPTER_OPTIONS) });
  }

  private scopedFor(companyId: string): ScopedClient {
    let client = this.scoped.get(companyId);
    if (!client) {
      client = this.$extends({
        name: 'tenant-scope',
        query: {
          $allModels: {
            $allOperations: async ({ model, operation, args, query }) => {
              const result = await query(scopeArgs(model, operation, args, companyId) as never);
              if (ACCESS_MODELS.has(model) && !READ_OPERATIONS.has(operation)) this.markAccessChanged();
              return result;
            },
          },
        },
      }) as unknown as ScopedClient;
      // Bounded: a deployment serves a handful of companies, but never let this grow without limit.
      if (this.scoped.size >= 500) this.scoped.delete(this.scoped.keys().next().value as string);
      this.scoped.set(companyId, client);
    }
    return client;
  }

  /**
   * Runs `fn` in a transaction scoped to the tenant. MySQL has no row level security, so isolation is applied in the
   * application: every model query made through `tx` is rewritten to include the company (see ./tenant-scope.ts).
   * Raw SQL is not rewritten, so it must filter on company_id itself.
   */
  async withTenant<T>(
    ctx: TenantContext,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!UUID_RE.test(ctx.companyId)) throw new Error('Invalid tenant context');
    const client = this.scopedFor(ctx.companyId.toLowerCase());
    const state: TxState = { accessChanged: false };
    const result = await this.txState.run(state, () => client.$transaction(fn));
    // Only after COMMIT: invalidating earlier would let a concurrent reader re-cache the pre-commit rows.
    if (state.accessChanged) this.emitAccessChanged();
    return result;
  }

  /**
   * Tenant-scoped READ access without a transaction. Same isolation rewrite as `withTenant`, but each query takes its own
   * pooled connection, so `Promise.all` inside `fn` really runs in parallel (inside an interactive transaction Prisma
   * serialises every query on one connection) and no BEGIN/COMMIT round trips or transaction timeouts are involved.
   * Under READ COMMITTED every statement already sees the latest committed data, so read-only code loses nothing.
   * Use it only for code that does not write.
   */
  async withTenantRead<T>(
    ctx: TenantContext,
    fn: (db: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!UUID_RE.test(ctx.companyId)) throw new Error('Invalid tenant context');
    const client = this.scopedFor(ctx.companyId.toLowerCase());
    return fn(client as unknown as Prisma.TransactionClient);
  }

  /** Registers a callback fired after any committed change to roles, role permissions or role assignments. */
  onAccessChanged(listener: () => void): () => void {
    this.accessListeners.add(listener);
    return () => this.accessListeners.delete(listener);
  }

  private markAccessChanged(): void {
    const state = this.txState.getStore();
    if (state) state.accessChanged = true;
    else this.emitAccessChanged(); // outside a transaction the write is already committed
  }

  private emitAccessChanged(): void {
    for (const listener of this.accessListeners) listener();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
