# Module playbook

How to add a business module to this ERP so it is consistent with the ones already built. Read this, then read the
exemplar code it points to. Everything here is enforced by the existing tests or by review; deviating needs a stated reason.

**Exemplars (read these before writing code):**
- `apps/api/src/modules/employees/*` and `organization/*`: master data, encrypted sensitive fields, history, scoping, self-service, documents.
- `apps/api/src/modules/leave/*`: ledger-based balances, workflow approval, outbox events (published AND consumed), accrual jobs, race-proof checks.
- `apps/api/src/modules/workflows/*`: the approval engine (`WorkflowsService.submit`, `WorkflowRegistry`, `WorkflowApproverResolvers`).
- `apps/api/src/modules/{sequences,settings,outbox,documents,notifications,audit}`: platform services you must use instead of reinventing.
- Tests: `apps/api/test/hr.e2e-spec.ts` and `leave.e2e-spec.ts` show the expected depth and style. Module docs: `docs/modules/hr-*.md` show the expected documentation.
- Background: `docs/architecture.md`, `docs/database-design.md`, `docs/api-standards.md`, `docs/security-architecture.md`, `docs/module-dependencies.md`.

## 1. Non-negotiable rules
1. **Tenant isolation.** Every tenant table has `company_id`; add the model name to `src/database/tenant-models.ts` (a unit test fails if you forget) because tenant isolation is applied by `withTenant`, not by the database (MySQL has no RLS). Every query runs inside `PrismaService.withTenant(toTenant(ctx), tx => ...)`. The company comes from `RequestContext` only, never from a request body or param. Another company's rows must be invisible (404, never 403).
2. **Authorization.** Every route has `@RequirePermissions('x.y')` or `@Authenticated()` (the route-audit test fails otherwise). New permission keys go into `modules/rbac/permissions.catalogue.ts` and, where sensible, into `ROLE_TEMPLATES`. Branch-limited users: honour `ctx.branchIds` (null = all branches) for branch-owned data.
3. **Audit.** Every state change writes an audit row IN THE SAME TRANSACTION: `audit.recordInTx(tx, auditEntry(ctx, meta, {...}))`. Never put secrets or sensitive personal data in audit snapshots.
4. **Money and quantities.** `NUMERIC` columns, `Prisma.Decimal` in code, **decimal strings in the API** (`"1250.00"`), never JS floats for money. Percentages/rates `NUMERIC(9,6)`. No hardcoded tax rates, statutory percentages or regional rules: configuration/data only.
5. **Immutable history.** Ledgers, journals once posted, history tables: append-only (trigger + `REVOKE UPDATE, DELETE, TRUNCATE ... FROM erp_app`); corrections are new rows (reversals). Copy the pattern from `leave_ledger` / `employment_history`.
6. **Concurrency.** Optimistic locking with a `version` column on editable documents (409 `VERSION_MISMATCH`); row locks (`SELECT ... FOR UPDATE`) or DB constraints for anything that must not race (balances, stock, numbering). Prove it with a test that fires simultaneous requests.
7. **Transactions.** The business change, its audit row, its outbox event and its notification commit together. External IO happens after commit (outbox/queue).
8. **Document numbers** come from `SequencesService.next(tx, companyId, key)`; add new keys to `modules/sequences/sequence.keys.ts` (the key set is closed on purpose).
9. **Company settings** are declared in `modules/settings/settings.definitions.ts` with a validator and default.
10. **Approvals** use the workflow engine: submit inside your transaction, register a `WorkflowRegistry` handler for your entity type (it runs inside the approval transaction; throwing aborts the approval). Do not build module-specific approval logic.
11. **Cross-module integration** goes through (a) exported services of lower layers, (b) outbox events (`OutboxService.publishInTx` / `OutboxRegistry.on(type, uniqueHandlerName, fn)`), (c) registries. Never read or write another module's tables directly; never import a module that imports you (no cycles). Identity tables are touched only through `RbacService`.
12. **Documents** attach through `DocumentPolicyRegistry.register(ownerType, {view,upload,delete}, existsCheck)`.
13. **Errors** use `BusinessRuleException(code, message, status)` with stable machine codes; validation errors via DTOs; unknown/other-company ids are 404. Never leak internals.
14. **List endpoints** paginate server-side (`PageQueryDto`, `buildOrderBy` with an allow-list, `toPage`). Unknown sort fields are 400.
15. **Sensitive data** (national IDs, bank accounts, salaries): encrypt with `CryptoService` or restrict by a dedicated permission, mask by default, never log or audit it.

## 2. Module layout
```
apps/api/src/modules/<name>/
  dto/*.dto.ts            class-validator DTOs; dates as YYYY-MM-DD strings parsed strictly; update DTOs carry `version`
  <name>.service.ts       business rules + transactions (split into several services if large)
  <name>.controller.ts    thin: parse, authorize, call service, wrap in Result()/Paginated
  <name>.module.ts        register workflow handlers / outbox handlers / document policies in onModuleInit
```
Register the module in `app.module.ts`. Public APIs for other modules are exported services with `tx` as the first parameter.

## 3. Database work
- Add models to `apps/api/prisma/schema.prisma` (append at the end; back-relations on `Company`, `Employee`, `User`, `Branch` as needed, each on its own line). Money `@db.Decimal(19, 4)`, quantities `@db.Decimal(19, 4)`, dates `@db.Date`, timestamps plain `DateTime` (stored as UTC `DATETIME(3)`), ids `@default(uuid(7)) @db.Char(36)`, long text `@db.Text`, strings `@db.VarChar(255)`, `@@map` snake_case.
- Create your migration directory with the **number you were assigned** (`prisma/migrations/0000000000000N_<name>/migration.sql`). Generate the structural SQL with `prisma migrate diff --from-schema <copy of the schema before your edit> --to-schema prisma/schema.prisma --script`, then append hand-written integrity SQL: CHECK constraints, append-only triggers (`SIGNAL SQLSTATE '45000'`), and for a partial unique index a nullable `uq_*` helper column filled by BEFORE INSERT/UPDATE triggers (MySQL/MariaDB cannot index a conditional expression). See `00000000000001_integrity_constraints` and `00000000000002_integrity_triggers` for the patterns. Never edit a migration that already exists.
- Apply to your private database with `sh scripts/agent-db.sh <name>`; then `pnpm --filter @erp/api exec prisma generate`.
- Windows gotcha: bash heredocs containing complex quoting/`'` characters can fail to parse. Put SQL/Python/long scripts in files with the Write tool and run them.

## 4. Tests (required, in the style of hr/leave)
- Real database, real HTTP via supertest and `Test.createTestingModule({ imports: [AppModule] })` + `configureApp(app, [...])`.
- Cover: happy paths; validation (400 with field details); permissions (401/403); cross-company isolation (404); branch scoping; optimistic locking; every business rule and its error code; races (simultaneous requests); atomicity (a failure leaves nothing behind); append-only enforcement; audit chain `verifyChain(companyId).ok === true`; integration events published/consumed.
- Fixtures: create your own company named `<Prefix>Test ...` and clean up ONLY rows of companies/users with your prefix (`@yourmodule.invalid` emails). **Never** delete globally. Dates relative to "today" in the company's time zone (the suite must pass on any day, including near year-end). Use unique emails/codes.
- Run **jest alone**, one process, never chained with other commands: `cd apps/api && TEST_DB=erp_test_<name> pnpm exec jest --runInBand --silent <path>`. Full suite: `... pnpm exec jest --runInBand --silent` (~90 s).
- `tsconfig` has `noUncheckedIndexedAccess`: `record[key]` is `T | undefined` (use `!` in tests). Test files are type-checked.

## 5. Quality gates (all must pass in your worktree before you finish)
`pnpm --filter @erp/api typecheck`, `pnpm --filter @erp/api lint`, `pnpm --filter @erp/api build`, and the full jest suite on your private database. Lint forbids `$executeRawUnsafe`/`$queryRawUnsafe`, `any`, `require()`, unused variables. Report real numbers; never claim a check passed that you did not run.

## 6. Documentation (required)
`docs/modules/<name>.md` in the format of `docs/modules/hr-leave.md`: purpose, permissions, model, business rules, endpoints, tables, events, error codes, **known limits stated honestly**, acceptance (what the tests prove).

## 7. Shared-file protocol for parallel work
You work in an isolated git worktree and will be merged with other modules afterwards. To keep merges mechanical:
- Do **not** edit modules you do not own (read them; call their exported services). If you need a change in another module, say so in your report instead.
- Shared registries (`permissions.catalogue.ts`, `sequence.keys.ts`, `settings.definitions.ts`, `app.module.ts`, `schema.prisma` tail, `.env.example`): add your lines in ONE contiguous block with a comment `// --- <module> ---`; do not reformat or reorder existing lines.
- Do not add npm dependencies unless unavoidable; if you do, list them in your report.
- Do not touch `README.md`, CI, Docker or compose files (the integrator updates them).
- Commit your work in the worktree branch (several commits are fine). Commit messages end with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
