# ERP Platform

Modular monolith ERP (NestJS API + Next.js web + PostgreSQL + Redis). Design docs are in [docs/](docs/).
Current status: **All core platform and business modules + Web UI implemented**: Core (auth, RBAC, users/roles/branches/companies, audit trail, notifications, approval workflows, settings, document numbering, transactional outbox, documents), HRM (organization, employees, leave, attendance, payroll, recruitment, performance & training), CRM, Inventory & Warehouse, Procurement, Sales & POS (with offline sync), Finance & Accounting, Projects & Timesheets, and Cross-Module Reporting & Analytics — with full Next.js web screens for every module.

## Prerequisites
Node 22+ (developed on 24), pnpm 11, Docker.

## Setup
```bash
cp .env.example .env         # then replace every CHANGE_ME with a random value
pnpm install
pnpm infra:up                # Postgres (host port 5433), Redis (6380)
cd apps/api
cp ../../.env .env
pnpm exec prisma generate
pnpm prisma:migrate          # applies migrations as the owner role
pnpm seed                    # demo companies, roles, users; passwords are random and printed ONCE
pnpm dev                     # API on :3001, Swagger at /api/docs
```
In another terminal: `pnpm --filter @erp/web dev` (web on :3000).

## Tests
Tests use a separate `erp_test` database so they never touch dev data:
```bash
sh scripts/create-test-db.sh   # once; needs the compose Postgres running
DATABASE_MIGRATOR_URL=<migrator url ending /erp_test> pnpm --filter @erp/api prisma:migrate
```
Run **one** test process at a time: suites share `erp_test` and delete each other's rows if run concurrently.

## Checks
```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```
`apps/api/test/rls.e2e-spec.ts` needs the compose Postgres with migrations applied; it proves tenant isolation through PostgreSQL row level security using the non-owner `erp_app` role.

## Notes
- Two DB roles: `erp_migrator` (owner, migrations) and `erp_app` (runtime, subject to RLS). See `infrastructure/docker/postgres-init.sh`.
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
- Documents (`/documents`): metadata in Postgres, bytes behind `ObjectStorage` (local disk now, S3 driver written but not yet run against a live S3 service). Extension allow-list plus magic-byte check, server-chosen MIME type, random storage keys, owner-type permission policies, downloads always as attachments with `nosniff`, soft delete.
- HR (see `docs/modules/hr-organization-employees.md`): departments, teams, designations, job grades; employee master with generated numbers, encrypted national IDs (AES-256-GCM, needs `ENCRYPTION_KEY`), append-only employment history, loop-free reporting hierarchy and org chart, termination with safeguards and instant access revocation, self-service, employee documents.
- Leave (see `docs/modules/hr-leave.md`): append-only ledger balances, manager approval via the workflow engine (new `manager` approver), pro-rated and monthly accrual, holiday calendar and configurable weekends, race-proof overlap (DB exclusion constraint) and balance checks, year-end rollover, automatic entitlements from the `employee.created` outbox event.
- Not yet implemented: MFA (TOTP), password reset/invite emails, global user disable (platform level), Redis-backed permission cache, HRM attendance/payroll/recruitment/performance, and the other business modules (CRM, inventory, procurement, POS, sales, finance, projects, reporting) plus the web UI.
