# Module: Reporting & Analytics (RPT-01..05)

Status: **implemented** (`apps/api/src/modules/reporting`; tests `test/reporting.e2e-spec.ts` and `reporting.logic.spec.ts`).
Not yet built: BullMQ recurring cron registration calling `ReportingService.runDueSchedulesForCompany(companyId)`, email attachment delivery to schedule `recipients`, PDF/XLSX renderers, UI dashboards.

## Purpose
Cross-module executive KPI dashboard, parameterized tabular analytical reports across HR, Attendance, Payroll, CRM, Inventory, Procurement, Sales, POS, Finance and Projects, RFC 4180 CSV and JSON downloads hardened against spreadsheet formula injection, scheduled report definitions with manual and background execution, and execution history tracking.

## Permissions
| Permission | Allows |
|---|---|
| `reports.view` | View the executive KPI dashboard (`GET /reports/dashboard`), run tabular reports (`GET /reports/run/:reportType`), and list report execution history (`GET /reports/executions`) |
| `reports.export` | Export tabular reports as CSV or JSON (`GET /reports/export/:reportType`), recording a `ReportExecution` and audit entry |
| `reports.schedules.manage` | List, view, create, update, delete, and manually trigger scheduled reports (`GET/POST/PATCH/DELETE /reports/schedules*`, `POST /reports/schedules/:id/run`) |

All three permission keys already exist in `permissions.catalogue.ts` (`Company Admin` carries all three; `HR Manager`, `Finance Manager`, and `Sales Manager` carry `reports.view` + `reports.export`; `HR Officer`, `Accountant`, `Inventory Manager`, `Procurement Manager`, and `Project Manager` carry `reports.view`).

## Model
- `scheduled_reports`: per-company scheduled report definitions (`name` unique per company, `report_type`, `format` `csv|json`, `cadence` `daily|weekly|monthly`, `filters` JSONB, `recipients` email list, `is_active`, `last_run_at`, `next_run_at`, `version` for optimistic locking, `created_by`). Protected by PostgreSQL RLS (`tenant_isolation`) and CHECK constraints on `format` and `cadence`.
- `report_executions`: log of every export and scheduled execution (`scheduled_report_id` nullable with `ON DELETE SET NULL`, `report_type`, `format`, `filters` JSONB, `status` `running|completed|failed`, `row_count`, `error_message`, `executed_by`, `executed_at`). Protected by PostgreSQL RLS (`tenant_isolation`) and CHECK constraint on `status`.

## Business rules
- **Tenant isolation & RLS**: every query runs inside `PrismaService.withTenant(toTenant(ctx), tx => ...)`; company always comes from `RequestContext`. Other companies' schedules return `404`, and all cross-module KPIs/reports are strictly isolated by tenant.
- **Branch scoping**: all branch-owned KPIs and tabular reports honour `ctx.branchIds` (`null` = all branches). If a branch-restricted user supplies an explicit `branchId` outside their assigned branches, the intersection yields an empty scope (zero rows / zero totals) rather than leaking whether the branch exists.
- **Date validation** (`reporting.logic.ts`, pure and unit tested): dates are strict `YYYY-MM-DD` real calendar dates (e.g. `2026-02-30` is rejected with `400 INVALID_DATE`); `to < from` returns `422 INVALID_RANGE`; inclusive spans above `366` days return `422 RANGE_TOO_LARGE`. When omitted, date ranges default to month-to-date in the company's IANA time zone (`companies.timezone`).
- **Money & quantities**: every monetary total, weighted forecast, inventory valuation, payroll total, trial balance, and project cost variance is accumulated with `Prisma.Decimal` and returned as an exact decimal string (`"140000.00"`), never JS floats.
- **Executive Dashboard (`GET /reports/dashboard`)**: live read-only aggregations across seven operational domains:
  - `hr`: active employee count, pending leave requests, today's attendance status breakdown (in company time zone).
  - `crm`: open leads (`new|contacted|qualified`), open opportunities count, open pipeline value, probability-weighted forecast, open support tickets (`open|in_progress|waiting`).
  - `inventory`: active products, active SKU variants, total stock valuation (`SUM(qty_on_hand * avg_cost)`), low-stock items count (`qty_on_hand <= reorder_level`).
  - `procurement`: open POs (`draft|pending_approval|approved|partially_received`) count & total value, pending requisitions (`pending_approval`).
  - `salesAndPos`: issued/paid sales invoices count & total, completed POS sales count & total (within date range in company time zone), combined sales total.
  - `finance`: posted journals count in range, cash GL accounts balance (`debit - credit` across `posted`/`reversed` entries), AR & AP open subledger totals (credit/debit notes subtracted).
  - `projects`: active projects count, logged time-entry hours in range.
- **Tabular Reports (`GET /reports/run/:reportType`)**: supports 9 report types — `hr_headcount`, `attendance_monthly`, `payroll_summary`, `crm_pipeline`, `inventory_valuation`, `sales_summary`, `pos_daily`, `finance_trial_balance`, `project_costs` — capped at 20,000 rows per run.
- **CSV & JSON Exports (`GET /reports/export/:reportType`)**:
  - CSV serializer (`reporting.logic.ts`) applies RFC 4180 quoting (`"`, `,`, `\r`, `\n`) and neutralises spreadsheet formula injection (CSV/DDE) by prefixing cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'`.
  - Served with `Content-Disposition: attachment; filename="<reportType>_<YYYY-MM-DD>.<ext>"`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.
  - Records a `ReportExecution` row and an audit entry (`module: 'reporting', action: 'export'`) in the same transaction.
- **Scheduled Reports**:
  - Unique `name` per company (`409 DUPLICATE_SCHEDULE_NAME`).
  - Optimistic locking via `version` on `PATCH /reports/schedules/:id` (`409 VERSION_MISMATCH`).
  - Next-run calculation (`computeNextRunAt`) advances `daily` (+1 UTC day), `weekly` (+7 UTC days), or `monthly` (+1 UTC calendar month with month-end clamping, e.g. Jan 31 -> Feb 28 / Feb 29 in leap years). Deactivating sets `nextRunAt = null`.
  - Manual trigger (`POST /reports/schedules/:id/run`) runs the configured report, writes a `ReportExecution`, advances `lastRunAt` / `nextRunAt`, increments `version`, and records an audit entry atomically.
  - Deleting a schedule preserves historical `report_executions` rows (`scheduled_report_id` set to `NULL`).

## Exported API for other modules
- `ReportingModule` exports `ReportingService`.
- `ReportingService.runDueSchedulesForCompany(companyId, now?)` — scheduler entry point (for BullMQ / cron integration). Opens its own tenant transaction, runs every active schedule with `next_run_at IS NULL OR next_run_at <= now`, records `completed` or `failed` `ReportExecution` rows, advances `next_run_at`, and audits each run.

## Endpoints (`/api/v1/reports`)
- Dashboard: `GET dashboard` (`reports.view`).
- Reports & Exports: `GET run/:reportType` (`reports.view`), `GET export/:reportType` (`reports.export`).
- Schedules: `GET schedules`, `POST schedules`, `GET schedules/:id`, `PATCH schedules/:id`, `DELETE schedules/:id`, `POST schedules/:id/run` (all `reports.schedules.manage`).
- Execution History: `GET executions` (`reports.view`).
- Lists paginate server-side via `PageQueryDto` and `buildOrderBy` with strict sort allow-lists (unknown sort field = `400`).

## Tables
`scheduled_reports`, `report_executions` (tenant tables with RLS; migration `00000000000019_reporting`).

## Events (outbox)
None published or consumed; reporting is a read-side analytical layer over module tables plus its own schedule/execution metadata.

## Error codes
`UNKNOWN_REPORT_TYPE` (400), `INVALID_DATE` (400), `VALIDATION_ERROR` (400), `INVALID_RANGE` (422), `RANGE_TOO_LARGE` (422), `DUPLICATE_SCHEDULE_NAME` (409), `VERSION_MISMATCH` (409). Standard `401`/`403`/`404` for auth, permission, and tenant-scoped missing resources.

## Known limits
- **Direct read queries across module tables**: as the cross-module analytics layer, `ReportingService` executes read-only Prisma queries across HR, Attendance, Payroll, CRM, Inventory, Procurement, Sales/POS, Finance and Projects tables inside the caller's tenant RLS transaction rather than importing every domain service (which would create a heavy module dependency fan-in). It never mutates another module's tables.
- **No automated email delivery or BullMQ cron wiring yet**: `runDueSchedulesForCompany(companyId)` executes due schedules and records `ReportExecution` rows, but the BullMQ repeatable job registration and SMTP/file-attachment delivery to `recipients` are not wired yet.
- **Row cap & formats**: tabular reports and exports cap at 20,000 rows per request and output CSV or JSON only (no streaming export, XLSX, or PDF generation).
- **Finance AR/AP open totals on dashboard**: `fin_subledger_docs` does not carry a `branch_id` column, so `finance.arOpenTotal` and `finance.apOpenTotal` reflect company-wide open subledger balances even when filtered by branch; GL journal counts, cash balance, and `finance_trial_balance` honour `branchId` / `departmentId` via `journal_lines`.
- **Inventory product/SKU counts**: `products` and `product_variants` are company-wide catalog entities (not branch-owned), so `totalProducts` and `totalVariants` are company totals while `totalValuation` and `lowStockItems` are branch-scoped via `warehouses.branch_id`.

## Acceptance
- Unit tests (`reporting.logic.spec.ts`): RFC 4180 CSV quoting, formula injection neutralisation (`=`, `+`, `-`, `@`, `\t`, `\r`), `computeNextRunAt` (`daily`, `weekly`, `monthly`, leap-year and month-end clamping, year rollover), date range validation (invalid dates, reversed range, 366-day boundary), timezone day bounds, exact `Prisma.Decimal` summation.
- E2E suite (`test/reporting.e2e-spec.ts`): executive dashboard KPIs verified against seeded records across HR, Attendance, Leave, CRM, Inventory, Procurement, Sales, POS, Finance, and Projects; branch scoping and out-of-scope branch filter isolation; all 9 tabular report types and filters; CSV export headers (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`) and formula injection neutralisation (`=SUM(A1)` prefixed with `'`); JSON export; scheduled report CRUD, duplicate name 409, sort allow-list 400, optimistic locking 409, manual trigger, `runDueSchedulesForCompany` idempotency, execution history preservation on delete; permission matrix (`reports.view` vs `reports.export` vs `reports.schedules.manage` vs none); cross-company RLS isolation (404); audit hash chain verification.
