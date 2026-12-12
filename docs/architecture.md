# Architecture (Phase 02)

Status: DRAFT for approval. Decisions D1-D11 from scope.md are taken at their proposed defaults. Nothing here is implemented or tested yet.

## 1. Overview
Modular monolith: one NestJS API, one Next.js web app, one MySQL 8 / MariaDB 10.6+ database, optional Redis for queues (without it the schedules run in-process), S3-compatible object storage. Modules are separated by code boundaries and event contracts so any can later be extracted.

```mermaid
flowchart LR
  Browser[Next.js web / POS PWA] -->|HTTPS| Nginx
  Nginx --> Web[apps/web SSR]
  Nginx -->|/api/v1| API[apps/api NestJS]
  Web -->|server-side fetch| API
  API --> PG[(MySQL / MariaDB)]
  API --> Redis[(Redis)]
  API --> S3[(S3 storage)]
  Worker[apps/api worker mode: BullMQ] --> PG
  Worker --> Redis
  Worker --> SMTP
  API -.errors.-> Sentry
```

The API image runs in two modes from one codebase: `api` (HTTP) and `worker` (BullMQ processors, outbox dispatcher, schedulers). Both are stateless and scale horizontally.

## 2. Repository layout
As in the master prompt, with these decisions: pnpm workspaces + Turborepo; `packages/shared-validation` holds Zod schemas used by the web app; API DTOs use class-validator, and a contract test asserts the two agree on shared inputs. (Alternative to evaluate in the Phase 03 spike: `nestjs-zod` to use one schema source.)

## 3. Backend architecture
**Module structure** (each folder under `src/modules/<name>`):
```
<name>/
  <name>.module.ts
  controllers/      HTTP only: parse, authorize, call service, shape response
  services/         business rules + transactions (public API of the module)
  repositories/     the only place that touches Prisma for this module's tables
  dto/              request/response DTOs (never Prisma models)
  events/           event types emitted/consumed
  <name>.permissions.ts
```
**Rules (enforced in CI with dependency-cruiser + ESLint):**
1. Controllers never use Prisma. Repositories never call other modules' repositories.
2. A module imports only lower layers (see module-dependencies.md) or the exported service of a peer.
3. Upward notification uses outbox events.

**Request pipeline:** Helmet → CORS → request-ID/correlation middleware → rate limiter → `AuthGuard` (JWT) → `CompanyContextGuard` (resolves active company/branch scope from the session, not the body) → `PermissionsGuard` (`@RequirePermissions('payroll.process')`) → validation pipe (whitelist, forbidNonWhitelisted) → idempotency interceptor (for routes with `@Idempotent()`) → controller → audit interceptor → response envelope → global exception filter.

**Transactions:** services open `prisma.$transaction` through a `UnitOfWork` helper that also sets the tenant session variables (section 5). Business change + audit row (for financial/permission data) + outbox row commit together.

**Background:** BullMQ queues: `notifications`, `outbox`, `reports`, `imports`, `scheduled`. Outbox dispatcher polls `outbox_events` with `FOR UPDATE SKIP LOCKED`, publishes to handlers, retries with backoff, dead-letters after N attempts into an admin-visible table.

**Document numbering:** `number_sequences(company_id, key, period, next_value)`, allocated with `UPDATE ... RETURNING` in the caller's transaction. Gap-tolerant, duplicate-free.

**Concurrency:** optimistic locking via `version` on editable documents (409 on mismatch). Stock balance updates use a single atomic statement guarded by a non-negative check (where negative stock is not allowed) inside the same transaction as the ledger insert.

**Money:** `Decimal` (decimal.js via Prisma.Decimal) only; DTOs carry money as strings; ESLint rule bans `number` in money fields via naming convention check; DB `NUMERIC(19,4)` (quantities `NUMERIC(19,4)`, rates `NUMERIC(9,6)`).

## 4. Frontend architecture
- Next.js App Router, TypeScript strict. Route groups: `(auth)`, `(app)` (sidebar shell), `(pos)` (full-screen terminal, PWA).
- Feature folders `features/<module>/{components,hooks,api,schemas}`; shared UI in `components/ui` (shadcn). Reusable `DataTable` (server-side pagination/sort/filter, column visibility, export), `FormField`, `ConfirmDialog`, `EmptyState`, `ErrorState`, `Skeleton`.
- Server data via TanStack Query; Zustand only for POS cart, UI shell, and offline queue view state.
- Auth: tokens are **never in localStorage**. API sets httpOnly, Secure, SameSite=Lax cookies; the Next.js server forwards them. Mutating requests use double-submit CSRF token header.
- Permission-aware UI (hide/disable) is convenience only; the API is authoritative.
- POS offline: Service Worker caches the app shell; IndexedDB stores catalog snapshot, price lists and a durable queue of sales (each with a client UUID, device ID, sequence number). Sync endpoint is idempotent (section 7).

## 5. Multi-tenancy and data isolation (D2, D3)
Three layers, all required:
1. **Context:** `company_id` comes only from the authenticated session's assignments. Request bodies/params containing `companyId` are ignored or rejected.
2. **Application:** every repository method takes a `TenantContext` and always filters by `company_id` (and branch where relevant). A Prisma client extension injects `company_id` into `where`/`data` for tenant models and throws if absent.
3. **Database:** MySQL has no row level security, so layer 2 is the enforcing layer: `PrismaService.withTenant` returns a per-company Prisma client extension (`src/database/tenant-scope.ts`) that ANDs `company_id` into every read/update/delete, stamps creates and rejects a foreign `companyId`. Raw SQL is not rewritten and must filter on `company_id` itself. Integrity rules that PostgreSQL did with constraints/triggers (append-only tables, closed periods, overlap checks, partial unique indexes) are MySQL triggers and trigger-maintained unique columns; see [mysql-migration.md](mysql-migration.md). (Earlier revisions of this document describe PostgreSQL RLS here.)
Branch scope is app-layer (list of allowed branch IDs) because it is a multi-valued per-user restriction.
**Spike required before Phase 04** (not yet run): confirm Prisma interactive transactions + `set_config` on pooled connections work reliably with PgBouncer-less pooling, and measure overhead.

## 6. Authentication and authorization (D1)
Detailed in security-architecture.md. Summary: built-in auth module behind an `IdentityProvider` interface so a Keycloak/OIDC adapter can replace it later without touching guards. Access JWT 10 min; refresh token 7 days, rotating, stored hashed server-side with family tracking and reuse detection; cookies httpOnly.

## 7. Key designs
**Approval engine (`workflows`)**: `workflow_definitions` (per company, entity type, versioned) → `workflow_steps` (order, approver rule: user/role/manager-of-requester, condition expression as JSON, SLA hours, escalation target) → `workflow_instances` (entity ref, status, current step, requester) → `workflow_actions` (approve/reject/delegate/comment/escalate, actor, timestamp). Domain modules call `workflows.submit(entityRef, ctx)` and subscribe to `workflow.completed|rejected` to apply their own state change. Conditions use a restricted JSON-logic evaluator (no eval).

**Stock ledger (`inventory`)**: `stock_ledger` is append-only (DB trigger rejects UPDATE/DELETE). Columns: product/variant, warehouse, location, batch, serial, qty_in, qty_out, unit_cost, source_type/source_id, posted_at. `stock_balances` is maintained in the same transaction; a nightly job recomputes from the ledger and alerts on drift. Reversal = new opposite row linked by `reverses_id`.

**Accounting (`accounting`)**: `journal_entries` + `journal_lines` (debit/credit NUMERIC, CHECK each line has exactly one non-zero side; deferred constraint trigger asserts sum(debit)=sum(credit) at commit for `posted` entries). Posted entries immutable (trigger); reversal creates a new entry. `posting_rules(company_id, event_type, version, mapping JSON)` convert events into journals; unmapped events land in a failed-posting queue.

**POS offline sync**: `pos_sales.id` is the client UUID; `POST /pos/sync` upserts by `(company_id, id)` with `ON CONFLICT DO NOTHING` semantics and returns per-sale status (`created|duplicate|conflict`). Conflicts (e.g. insufficient stock at sync time) record the sale, allow negative stock for that line if policy permits, and raise an exception item for a manager rather than rejecting a sale already paid for.

**Documents**: metadata in `documents`; object key is random; downloads via API-authorized short-lived pre-signed URL; MIME sniffing + size limits + extension allow-list; optional AV scan hook.

**Audit**: `audit_logs` is append-only (trigger + the app role has INSERT only). Optional hash chaining (each row stores hash of previous) to make tampering detectable — proposed, decision D12.

**Reporting**: v1 queries live tables with indexes and server-side aggregation; heavy reports run as BullMQ jobs producing files in object storage; materialized views added only when measured necessary.

## 8. Deployment architecture (D9)
Docker Compose on a VM: nginx (TLS), web, api, worker, mysql, optional redis, minio (dev/staging; managed S3 in prod). Environments: dev (local compose), staging, prod, each with its own secrets. GitHub Actions: lint → typecheck → unit → integration (Postgres+Redis service containers) → build images → deploy (manual approval for prod). Backups: nightly `pg_dump` + WAL archiving target, retention policy documented, **restore drill scheduled** in Phase 12.

## 9. Scalability notes
Stateless API/worker replicas; read replicas later for reports; partition `audit_logs`, `stock_ledger`, `journal_lines`, `outbox_events` by month if volumes require; cache catalog and permission sets in Redis with explicit invalidation.

## 10. New open decisions
- D12 Audit hash chaining: yes/no (default yes).
- D13 Allow negative stock per company/warehouse setting (default: off, POS offline sync exception handled as in section 7).
- D14 Zod/class-validator duplication vs `nestjs-zod` (decide after spike).
