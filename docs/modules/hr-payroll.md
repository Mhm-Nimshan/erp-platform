# Module: HR - Payroll

Status: **implemented and unit-tested** (`apps/api/src/modules/payroll`; unit tests `payroll.logic.spec.ts`, e2e suite `test/payroll.e2e-spec.ts`).
Not yet built: PDF payslip rendering, bank transfer file export (SLIPS/ACH), automatic GL posting status callback from Finance back to `payroll_runs.posting_status`, UI.

## Purpose
Salary components, reusable salary structures, effective-dated employee compensation with automatic revision history, configurable effective-dated statutory rules (percentage employee/employer deductions and marginal progressive income tax brackets — zero hardcoded rates), monthly payroll run processing integrated with attendance overtime (I3) and approved unpaid leave, approval via the workflow engine or segregated direct approval, immutable frozen payslips on approval, outbox emission of `payroll.approved` for Finance GL posting (I4), payment status tracking, and employee self-service payslip access.

## Permissions
| Permission | Allows |
|---|---|
| `payroll.view` | View salary components, structures, employee salaries, statutory rules, payroll runs and payslips (within branch scope) |
| `payroll.process` | Create and edit salary components, structures, employee salaries, statutory rules; create, recalculate, submit and cancel draft payroll runs |
| `payroll.approve` | Directly approve draft payroll runs (self-approval refused). Workflow-routed runs are approved via `/workflows/inbox` by the assigned approver |
| `payroll.post` | Mark approved payroll runs as paid |
| `ess.access` | View your own approved or paid payslips via `/payroll/my-payslips` |

All permissions already existed in `permissions.catalogue.ts` (`HR Manager` carries `payroll.*`; `Finance Manager` carries `payroll.view`; `Employee` carries `ess.access`).

## Model
- `salary_components`: unique `(company_id, code)`, `kind` (`earning | deduction | employer_contribution`), `calc_type` (`fixed | percent_of_basic`), `default_value`, `is_taxable`, `is_statutory_base`, `is_active`, `version`.
- `salary_structures` & `salary_structure_lines`: unique `(company_id, code)`, unique `(structure_id, component_id)` with non-negative `amount`, `version`.
- `employee_salaries`: effective-dated compensation per employee (`structure_id`, `basic_salary`, `currency`, `effective_from`, optional `effective_to`, per-component `overrides` JSONB, `reason`, `version`).
- `statutory_rules`: data-driven effective-dated rules (`code`, `rule_type`: `percentage_employee | percentage_employer | progressive_tax`, `rate_percent` `NUMERIC(9,6)`, `brackets` JSONB `[{ min, max, ratePercent }]`, `base_type`: `gross | basic | statutory_base | taxable`, `effective_from`, optional `effective_to`, `is_demo_seed`, `is_active`, `version`). Zero statutory percentages or tax brackets are hardcoded anywhere in code.
- `payroll_runs`: `PRUN-0001` yearly sequence, `year`, `month`, `pay_date`, optional `branch_id`, `currency`, `status` (`draft | pending_approval | approved | paid | cancelled`), `posting_status` (`none | pending | posted | failed`), `posted_journal_id`, `workflow_instance_id`, totals (`total_gross`, `total_deductions`, `total_net`, `total_employer_contrib`), `approved_at`, `approved_by`, `version`.
- `payroll_items`: `PS-00001` yearly sequence, unique `(run_id, employee_id)`, `working_days`, `unpaid_leave_days`, `overtime_minutes`, `basic_salary`, `overtime_pay`, `bonus_pay`, `unpaid_leave_deduction`, `gross_pay`, `total_deductions`, `net_pay`, `employer_contrib`, itemized frozen `lines` JSONB. Protected by PostgreSQL trigger `payroll_items_frozen_upd` (`BEFORE UPDATE OR DELETE`), which raises `integrity_constraint_violation` once the parent `payroll_runs.status` is `approved` or `paid`.

## Business rules
- **Exact decimal arithmetic** (`payroll.logic.ts`, pure `Prisma.Decimal` with `ROUND_HALF_UP`): every monetary value is stored as `NUMERIC(19,4)`, rounded to 2 decimal places for payslip lines and totals, and returned in the API as decimal strings (`"196520.00"`). Percentage rates are stored as `NUMERIC(9,6)` and formatted to 6 decimal places.
- **Component resolution**: `fixed` uses the line amount directly (or employee override when present); `percent_of_basic` multiplies `basicSalary` by the configured percentage divided by 100.
- **Overtime pay (Integration I3)**: reads `AttendanceService.monthlySummary(tx, employeeId, year, month)` inside the payroll transaction. Computes `hourlyRate = basicSalary / (workingDaysPerMonth * 8)` and `overtimePay = hourlyRate * (overtimeMinutes / 60) * overtimeRateMultiplier` using company settings `payroll.workingDaysPerMonth` (default `22`) and `payroll.overtimeRateMultiplier` (default `1.5`).
- **Unpaid leave deduction**: sums approved leave requests whose leave type has `isPaid = false` overlapping the payroll month (preserving half-day requests wholly inside the month, and counting working days excluding company weekends and holidays when a request spans a month boundary). Computes `min(basicSalary, round2(basicSalary * unpaidLeaveDays / workingDaysPerMonth))`.
- **Statutory bases & progressive tax**: bases after unpaid leave adjustment are `basic`, `statutory_base` (`effectiveBasic + statutoryBaseEarnings`), `gross` (`grossPay - unpaidLeaveDeduction`), and `taxable` (`effectiveBasic + taxableEarnings + overtimePay + bonusPay`). Progressive tax evaluates marginal slices across ascending, contiguous, non-overlapping brackets (`min === prev.max`, only the last bracket may have `max: null`).
- **Accounting identity**: every payslip and every payroll run preserves `grossPay = totalDeductions + netPay`, ensuring downstream balanced double-entry GL posting.
- **Effective-dated employee salary revisions**: creating a new `employee_salaries` record locks the employee row (`FOR UPDATE`), automatically closes any prior open-ended record (`effectiveTo = newFrom - 1 day`), and rejects any remaining overlap (`409 SALARY_OVERLAP`). **Sensitive salary amounts and overrides are never written into audit log snapshots.**
- **Effective-dated statutory rules**: active rules with the same `code` cannot have overlapping effective date ranges (`409 STATUTORY_RULE_OVERLAP`).
- **Payroll run lifecycle & immutability**:
  - One non-cancelled run per `(companyId, year, month, branchId)` (`409 PAYROLL_RUN_EXISTS`).
  - Draft runs may be recalculated (re-reading attendance, unpaid leave, and optional bonuses while preserving already allocated `PS-` payslip numbers) or cancelled.
  - Approval runs either through the workflow engine (`POST /payroll/runs/:id/submit`, `entityType: 'payroll_run'`) or direct approval (`POST /payroll/runs/:id/approve`, `payroll.approve`, strictly refusing self-approval with `403 SELF_APPROVAL` and refusing runs already in `pending_approval` with `409 WORKFLOW_APPROVAL_REQUIRED`).
  - Workflow rejection or cancellation returns a `pending_approval` run back to `draft`.
  - **On approval (atomic in one transaction)**: sets `status = 'approved'`, `approvedAt`, `approvedBy`, `postingStatus = 'pending'`, freezes `payroll_items` via DB trigger `payroll_items_frozen_upd`, audits the transition, and publishes `payroll.approved` to the outbox (Integration I4).
  - Approved runs may be marked paid (`POST /payroll/runs/:id/mark-paid`, `payroll.post`), publishing `payroll.paid`.
- **Self-service & scoping**: `GET /payroll/my-payslips` and `GET /payroll/my-payslips/:id` (`ess.access`) return only the caller's own payslips from `approved` or `paid` runs; drafts and other employees' payslips return `404`. HR users with `ctx.branchIds` are restricted to their assigned branches; other companies' data is invisible (`404`, empty lists) and enforced at the database layer via PostgreSQL RLS.

## Exported API for other modules
- `PayrollModule` imports `AttendanceModule`, `EmployeesModule`, and `LeaveModule`, registers the `payroll_run` workflow handler in `onModuleInit`, and exports `PayrollRunService`.

## Endpoints (`/api/v1/payroll`)
- Components: `GET /components`, `POST /components`, `GET /components/:id`, `PATCH /components/:id`
- Structures: `GET /structures`, `POST /structures`, `GET /structures/:id`, `PATCH /structures/:id`
- Employee salaries: `GET /employee-salaries`, `POST /employee-salaries`, `GET /employee-salaries/:id`, `PATCH /employee-salaries/:id`
- Statutory rules: `GET /statutory-rules`, `POST /statutory-rules`, `GET /statutory-rules/:id`, `PATCH /statutory-rules/:id`
- Payroll runs: `GET /runs`, `POST /runs`, `GET /runs/:id`, `POST /runs/:id/recalculate`, `POST /runs/:id/submit`, `POST /runs/:id/approve`, `POST /runs/:id/mark-paid`, `POST /runs/:id/cancel`
- Payslips: `GET /payslips`, `GET /payslips/:id`, `GET /my-payslips`, `GET /my-payslips/:id`

All list endpoints paginate server-side (`PageQueryDto`) with allow-listed `sort` fields (unknown sort returns `400`).

## Tables
`salary_components`, `salary_structures`, `salary_structure_lines`, `employee_salaries`, `statutory_rules`, `payroll_runs`, `payroll_items` (all tenant tables with PostgreSQL RLS; migration `00000000000016_payroll`).
Sequence keys: `payroll_run` (`PRUN-0001`, yearly), `payslip` (`PS-00001`, yearly).
Company settings: `payroll.workingDaysPerMonth` (default `22`), `payroll.overtimeRateMultiplier` (default `1.5`).

## Events (outbox)
Published:
- `payroll.approved` (Integration I4, consumed by Finance `PostingService`): `{ runId, runNo, year, month, payDate, branchId, totalGross, totalDeductions, totalNet, totalEmployerContrib, currency }`
- `payroll.paid`: `{ runId, runNo, year, month, payDate, totalNet, currency, paymentReference }`

## Error codes
`DUPLICATE_CODE` (409), `DUPLICATE_COMPONENT` (422), `COMPONENT_NOT_FOUND` (422), `COMPONENT_INACTIVE` (422), `STRUCTURE_NOT_FOUND` (422), `STRUCTURE_INACTIVE` (422), `INVALID_DATE_RANGE` (422), `SALARY_OVERLAP` (409), `INVALID_STATUTORY_RULE` (422), `INVALID_TAX_BRACKETS` (422), `STATUTORY_RULE_OVERLAP` (409), `PAYROLL_RUN_EXISTS` (409), `NO_ELIGIBLE_EMPLOYEES` (422), `DUPLICATE_BONUS` (422), `INVALID_BONUS_EMPLOYEE` (422), `RUN_NOT_DRAFT` (409), `NO_WORKFLOW` (422), `WORKFLOW_APPROVAL_REQUIRED` (409), `SELF_APPROVAL` (403), `INVALID_STATE` (409), `NO_EMPLOYEE_RECORD` (404), `VERSION_MISMATCH` (409).

## Known limits
- Standard daily working hours for overtime hourly-rate derivation are fixed at 8 hours/day (`DEFAULT_HOURS_PER_DAY`); per-shift daily hours are not pulled into the overtime divisor.
- One currency per payroll run: employees whose effective salary uses a different currency than the run's currency are excluded from that run (create a separate run per currency if needed).
- A company-wide run (`branchId = null`) and a branch-specific run for the same `(year, month)` are not mutually blocked by the uniqueness check on `(year, month, branchId)`; operators should consistently run either company-wide or per-branch.
- `payroll_runs.posting_status` transitions to `pending` on approval when `payroll.approved` is published to the outbox; Finance's `PostingService` creates the journal entry asynchronously and does not currently write back `posted_journal_id` or `posting_status = 'posted'` onto `payroll_runs`.
- Unpaid leave requests spanning a month boundary ignore half-day markers on boundary days (full working-day overlap count is used).
- No PDF payslip generator, bank transfer file export, loan/advance amortization schedules, or mid-month salary proration for hires/terminations yet.

## Acceptance
- Unit tests (`src/modules/payroll/payroll.logic.spec.ts`): calendar date parsing/overlap, fixed & `percent_of_basic` component resolution, overtime calculation, unpaid leave deduction & capping, progressive tax bracket validation & marginal tax computation, end-to-end payslip computation with overrides, EPF/ETF/APIT rules, unpaid leave base adjustments, and accounting identity `gross = deductions + net`.
- E2E suite (`test/payroll.e2e-spec.ts`): auth/permissions (401/403), sort allow-list (400), component & structure CRUD + optimistic locking, effective-dated salary revisions with auto-close & overlap rejection, audit log exclusion of sensitive salary amounts, effective-dated statutory rules (EPF employee/employer, ETF, progressive PAYE/APIT) + overlap & bracket validation, payroll run processing with attendance overtime (I3) & unpaid leave & bonuses, draft recalculation preserving payslip numbers, self-approval refusal & direct approval, DB trigger `payroll_items_frozen_upd` blocking direct UPDATE/DELETE on approved payslips, `payroll.approved` outbox event payload (I4), workflow submission/approval/rejection & cancellation, mark-paid flow, self-service `my-payslips` isolation, branch scoping, cross-company isolation + PostgreSQL RLS, and audit hash chain integrity (`verifyChain`).
