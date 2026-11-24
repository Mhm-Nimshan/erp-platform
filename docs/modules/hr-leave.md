# Module: HR - Leave management

Status: **implemented and tested** (`apps/api/src/modules/leave`; tests `test/leave.e2e-spec.ts` and `leave.calendar.spec.ts`).
Not yet built: attendance (leave does not yet mark attendance days; it publishes `leave.approved`/`leave.cancelled` events for that), payroll deductions for unpaid leave, UI.

## Purpose
Leave types and entitlements, an auditable balance, requests with approval by the employee's line manager, and a holiday calendar. First module built on the approval engine, the outbox and the settings service.

## Permissions
| Permission | Allows |
|---|---|
| `leave.apply` | Apply for your own leave |
| `leave.view` | See everyone's requests, balances and the team calendar (within branch scope) |
| `leave.manage` | Manage leave types and holidays, file or record leave for others (including past dates), cancel started leave, adjust balances, run accruals and year-end rollover |
Approvers need no leave permission: they act on tasks the workflow engine assigns them (`/workflows/inbox`).

## Model
- **Balances are never stored.** `leave_ledger` is append-only (database trigger and revoked grants). Balance = sum of entries per employee, leave type and year. Entry types: `accrual`, `carry_forward`, `adjustment`, `usage` (negative), `reversal`, `expiry`. A request is deducted once and reversed at most once (unique indexes).
- `entitled` = accruals + carry-forward + adjustments + expiry; `used` = usage net of reversals; `pending` = days on pending requests; `available` = balance − pending. Unlimited types (annual days 0, e.g. unpaid) show no balance.
- `leave_requests`: statuses `pending`, `approved`, `rejected`, `cancelled`; `days` is fixed when the request is made.

## Business rules
- **Days charged** = working days only: weekends (company setting `leave.weekendDays`, default Saturday-Sunday) and holidays are free. A half-day request (single day, morning/afternoon) costs 0.5. A range with no working days is refused. Later holiday changes never re-price existing requests.
- A request must fall within one calendar year, cannot start before the hire date, and (for employees) cannot start in the past; HR may record past leave. Types can forbid half days and cap consecutive days.
- **No overlap**: an application check gives a clean error, and a PostgreSQL exclusion constraint (`leave_requests_no_overlap`) makes it race-proof. Two simultaneous identical requests: exactly one succeeds.
- **No oversubscription**: balance checks run under a per-employee row lock and count pending requests, so simultaneous requests cannot exceed the balance. The balance is checked again at approval time inside the approval transaction; if it shrank meanwhile the approval fails and the request stays pending.
- **Approval** goes through the workflow engine (`entityType: leave_request`) using the new **"manager" approver**: the line manager of the employee the request is for (also when HR files on their behalf). If there is no active manager the submission fails with `NO_APPROVER` and nothing is saved (the request number is not consumed). A type with `requiresApproval = false` is approved immediately. If no workflow is configured, requests that need approval are refused with `NO_WORKFLOW`.
- **Cancelling**: a pending request is cancelled through its approval; an approved one (not yet started, or by HR) gets a reversal ledger entry. History is kept: usage then reversal.
- **Entitlements**: granted automatically when an employee is created (outbox event `employee.created`, handler `leave.entitlements`); upfront types are pro-rated by months from the hire month, rounded to 0.5 days; monthly types accrue one twelfth per month, computed cumulatively so rounding never drifts. A daily job (and `POST /leave/entitlements/accrue`) catches everyone up; it is idempotent. Leavers stop accruing.
- **Year-end rollover** (`POST /leave/entitlements/rollover`): expires what remains and carries forward up to each type's limit, once (unique period key), refused while requests for that year are still pending or if the year has not ended.
- **Adjustments** are new ledger entries with a mandatory reason; the balance may not go below zero.

## Endpoints (`/api/v1`)
`GET/POST /leave-types`, `PATCH /leave-types/:id`; `GET/POST /holidays`, `DELETE /holidays/:id`; `GET /leave/balances`; `POST/GET /leave/requests`, `GET /leave/requests/:id`, `POST /leave/requests/:id/cancel`; `GET /leave/calendar`; `POST /leave/adjustments`; `POST /leave/entitlements/accrue`, `POST /leave/entitlements/rollover`. Approvals: `GET /workflows/inbox`, `POST /workflows/instances/:id/act`.

## Tables
`leave_types`, `holidays`, `leave_requests`, `leave_ledger` (tenant tables with row-level security; migration `00000000000008_leave_management`, which also needs the `btree_gist` extension for the exclusion constraint and adds the `manager` approver type to workflow steps).

## Events (outbox)
Published: `leave.approved`, `leave.cancelled` (for attendance and payroll later). Consumed: `employee.created`.

## Error codes
`INSUFFICIENT_BALANCE`, `NEGATIVE_BALANCE`, `OVERLAP` (409), `NO_WORKING_DAYS`, `INVALID_RANGE`, `SPANS_YEARS`, `PAST_DATE`, `BEFORE_HIRE`, `HALF_DAY_RANGE`, `HALF_DAY_NOT_ALLOWED`, `TOO_LONG`, `NO_APPROVER`, `NO_WORKFLOW`, `ALREADY_STARTED`, `EMPLOYEE_INACTIVE`, `YEAR_NOT_ENDED`, `HAS_PENDING`.

## Known limits
- Requests cannot span two calendar years (file one per year).
- Half-day requests count as overlapping the whole day (no morning + afternoon pair).
- Only the "manager" approver is provided for leave by default; multi-level, delegated and escalated leave approvals work through ordinary workflow definitions, but no default definition is seeded: an administrator must create one.
- Leave does not yet mark attendance, and unpaid leave does not yet reach payroll (events are published for both).
- Statutory leave entitlements (e.g. minimum annual leave under Sri Lankan law) are not hardcoded: entitlements are configuration and must be verified before production use.
- Maternity and other long-leave rules, medical-certificate requirements and leave encashment are not modelled.

## Acceptance (verified by 33 e2e tests and 9 unit tests)
Type and holiday management; automatic and pro-rated entitlements, idempotent accrual; manager approval and rejection; working-day counting with holidays and configurable weekends; half days; limits and date rules; simultaneous-request races (balance and overlap); approval-time re-check; approval-free types; missing approver and missing workflow rollback; filing on behalf; cancellation and reversal; adjustments; rollover; ledger append-only; balance equals ledger sum; visibility and company isolation; audit chain integrity.
