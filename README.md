# ERP Platform

Modular monolith ERP (NestJS API + Next.js web + MySQL 8 / MariaDB 10.6+; Redis optional). Design docs are in [docs/](docs/). Hosting on cPanel: [docs/deploy-cpanel.md](docs/deploy-cpanel.md). Moving from the old PostgreSQL build: [docs/mysql-migration.md](docs/mysql-migration.md).
Current status: **All core platform and business modules + Web UI implemented**: Core (auth, RBAC, users/roles/branches/companies, audit trail, notifications, approval workflows, settings, document numbering, transactional outbox, documents), HRM (organization, employees, leave, attendance, payroll, recruitment, performance & training), CRM, Inventory & Warehouse, Manufacturing (BOMs, work orders, costing & margin, warehouse & inter-branch transfers), Procurement, Sales & POS (with offline sync), Finance & Accounting, Projects & Timesheets, and Cross-Module Reporting & Analytics — with full Next.js web screens for every module.

## Prerequisites
Node 22+ (developed on 24), pnpm 11, Docker.

## Setup
```bash
cp .env.example .env         # then replace every CHANGE_ME with a random value
pnpm install
pnpm infra:up                # MySQL 8 (host port 3307). Redis is optional: docker compose --profile redis up -d redis
cd apps/api
cp ../../.env .env
pnpm exec prisma generate
pnpm prisma:migrate          # applies migrations (DATABASE_MIGRATOR_URL, falls back to DATABASE_URL)
pnpm seed                    # demo companies, roles, users; passwords are random and printed ONCE
pnpm dev                     # API on :3001, Swagger at /api/docs
```
In another terminal: `pnpm --filter @erp/web dev` (web on :3000).

## Tests
Tests use a separate `erp_test` database so they never touch dev data:
```bash
sh scripts/create-test-db.sh   # once; needs the compose MySQL running
DATABASE_MIGRATOR_URL=<migrator url ending /erp_test> pnpm --filter @erp/api prisma:migrate
```
Run **one** test process at a time: suites share `erp_test` and delete each other's rows if run concurrently.

## Checks
```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```
`apps/api/test/tenant-isolation.e2e-spec.ts` needs the compose MySQL with migrations applied; it proves tenant isolation, which on MySQL is enforced in the application layer (`src/database/tenant-scope.ts`) because MySQL has no row level security.

## Notes
- One database user is enough (cPanel gives you one). Optionally use a separate `DATABASE_MIGRATOR_URL` with CREATE/ALTER/TRIGGER rights. See `infrastructure/docker/mysql-init.sh`.
- CI runs the whole suite on MySQL 8.0 and MariaDB 10.11 (`.github/workflows/ci.yml`); a green CI on `main` triggers the cPanel deploy (`.github/workflows/deploy.yml`).
- NestJS is pinned to 11.x because 12.x is ESM-only and the Jest/ts-jest toolchain here is CommonJS. Revisit when migrating to ESM.
- ESLint is pinned to 9.x because `eslint-config-next` does not yet support 10.
- `jose` is pinned to 5.x (CommonJS); 6.x is ESM-only and breaks the CommonJS Jest setup, same reason as NestJS 11.
- Auth: access JWT (HS256, 10 min) + rotating opaque refresh token with reuse detection, both httpOnly cookies, plus a double-submit CSRF cookie. Bearer tokens are accepted for non-browser callers.
- Management APIs (`/api/v1`): `users`, `roles`, `permissions`, `branches`, `companies`, `audit-logs`. Rules enforced: no privilege escalation (you can only grant what you hold), no self-modification of access, optimistic locking via `version`, per-company isolation (other companies' records return 404), every change audited in the same transaction.
- Notifications: in-app inbox + email. Written in the caller's transaction (atomic with the business change); emails go through an outbox table (`notification_deliveries`) swept every 5 s by a BullMQ scheduler with exponential backoff (30 s doubling, 5 attempts). `EMAIL_TRANSPORT=log` (default) or `smtp`. Set `WORKERS_ENABLED=false` on API replicas when running a dedicated worker.
- Workflows (`/api/v1/workflows`): versioned definitions, single/multi-level and conditional steps (restricted JSON-logic, no eval), role or user approvers (any-of), reject/resubmit rounds, per-task and standing delegation, SLA escalation, comments, cancel. Domain modules call `WorkflowsService.submit(tx, ...)` inside their own transaction and register `onApproved/onRejected/onCancelled` handlers on `WorkflowRegistry`; handlers run inside the approval transaction, so a failing handler rolls the approval back.
- Settings (`/settings`): typed, validated per key with declared defaults; unknown keys rejected. Statutory rates are NOT settings (they will be effective-dated rule tables in payroll/finance).
- Document numbers: `SequencesService.next(tx, companyId, key)` allocates inside the caller's transaction (atomic upsert, gapless, no duplicates under concurrency, yearly reset at the company's local New Year). Prefix/padding are configurable per company via `/sequences`.
- Outbox: `OutboxService.publishInTx(tx, event)` + `OutboxRegistry.on(type, handlerName, fn)`. At-least-once delivery, exactly-once effect per handler (the handler's work and its marker commit together), per-handler retry with backoff, dead-lettering after 8 attempts.
- Documents (`/documents`): metadata in MySQL, bytes behind `ObjectStorage` (local disk now, S3 driver written but not yet run against a live S3 service). Extension allow-list plus magic-byte check, server-chosen MIME type, random storage keys, owner-type permission policies, downloads always as attachments with `nosniff`, soft delete.
- HR (see `docs/modules/hr-organization-employees.md`): departments, teams, designations, job grades; employee master with generated numbers, encrypted national IDs (AES-256-GCM, needs `ENCRYPTION_KEY`), append-only employment history, loop-free reporting hierarchy and org chart, termination with safeguards and instant access revocation, self-service, employee documents.
- Leave (see `docs/modules/hr-leave.md`): append-only ledger balances, manager approval via the workflow engine (new `manager` approver), pro-rated and monthly accrual, holiday calendar and configurable weekends, race-proof overlap (DB exclusion constraint) and balance checks, year-end rollover, automatic entitlements from the `employee.created` outbox event.
- Not yet implemented: MFA (TOTP), password reset/invite emails, global user disable (platform level), Redis-backed permission cache.
