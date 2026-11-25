# Module: Projects, Tasks, Timesheets & Costing

Status: **implemented** (`apps/api/src/modules/projects`; unit tests `projects.logic.spec.ts`, e2e suite `test/projects.e2e-spec.ts`).
Not yet built: client invoicing / billing rate cards (this module tracks internal cost rates and billable hours only), resource capacity heatmaps, Gantt chart UI.

## Purpose
Project lifecycle and branch-scoped membership, milestones, tasks with finish-to-start DAG dependencies and comments, project budgets, effective-dated employee cost rates, weekly timesheets with workflow or direct approval, project expenses, an append-only cost ledger, and budget-vs-actual cost reporting. Integrates with the sequences, workflows, outbox, documents and audit platform services.

## Permissions
| Permission | Allows |
|---|---|
| `projects.view` | View all projects, milestones, tasks, comments, budget lines, expenses, cost ledger entries, cost reports and timesheets within the user's branch scope |
| `projects.manage` | Create/update projects, transition project status, manage members (including per-project cost rate overrides), manage milestones, set budgets, manage effective-dated cost rates, record/void project expenses, create/edit/cancel timesheets on behalf of employees in scope |
| `projects.tasks.manage` | Create/update tasks, transition task status, add/remove task dependencies |
| `projects.timesheets.submit` | Create, edit, submit and cancel own timesheets for projects where the employee is an active member |
| `projects.timesheets.approve` | Approve/reject submitted timesheets when no workflow definition is active (direct fallback), reverse approved timesheets, and view timesheets in branch scope |

Plain employees without `projects.view` or `projects.manage` can still call `GET /projects`, `GET /projects/:id`, `GET /projects/:id/members`, `GET /projects/:id/milestones`, `GET /projects/:id/tasks`, and `GET/POST /projects/:id/tasks/:taskId/comments` **only for projects where they are an active member or project manager**; all other projects return `404`. Sensitive cost rates (`ProjectMember.costRate`, `ProjectCostRate`, `TimeEntry.costRate`/`costAmount`) are never shown to plain members.

## Model
- `projects`: `PRJ-0001` numbers (`project` sequence), `status` (`planning | active | on_hold | completed | cancelled`), optional `start_date`/`end_date`, `manager_id`, `branch_id`, `is_billable`, `budget_hours`, `completed_at`, optimistic lock `version`.
- `project_members`: unique `(project_id, employee_id)`, `role` (`lead | member`), optional per-project `cost_rate` override (`NUMERIC(19,4)`, sensitive), `allocation_pct` (`> 0` and `<= 100`), `is_active`, `joined_on`, `version`.
- `project_milestones`: `name`, `due_date`, `status` (`pending | achieved`), `achieved_at` (DB CHECK enforces `(status = 'achieved') = (achieved_at IS NOT NULL)`), `version`.
- `project_tasks`: sequential `task_no` per project (allocated under a project row lock), `status` (`todo | in_progress | blocked | in_review | done | cancelled`), `priority` (`low | medium | high | urgent`), optional `milestone_id`, `assignee_id`, `estimate_hours`, `start_date`, `due_date`, `completed_at`, `version`.
- `project_task_dependencies`: finish-to-start edges (`task_id` depends on `depends_on_task_id`); self-edges refused by DB CHECK, transitive cycles refused by service under project row lock.
- `project_task_comments`: discussion thread per task (`author_id`, `body`).
- `project_budget_lines`: unique `(project_id, category)` across `labour | materials | travel | subcontract | other`; total project budget is their sum.
- `project_cost_rates`: effective-dated employee hourly cost rates (`UNIQUE (employee_id, effective_from)`, sensitive).
- `timesheets`: `TS-00001` numbers (`timesheet` sequence), `period_start`..`period_end` (max 31 days), `status` (`draft | submitted | approved | rejected | cancelled`), `total_hours`, `workflow_instance_id`, `submitted_at`, `decided_at`, `reversed_at`, `version`. Database `EXCLUDE USING gist` constraint (`timesheets_no_overlap`) prevents overlapping non-cancelled periods per employee.
- `time_entries`: `(timesheet_id, project_id, task_id?, work_date, hours, is_billable, description, cost_rate, cost_amount)`. Partial unique indexes prevent duplicate `(timesheet, project, task?, day)` rows. Trigger `time_entries_frozen_guard` makes entries immutable once the parent timesheet is approved or reversed.
- `project_expenses`: non-labour project expenses (`materials | travel | subcontract | other`), `status` (`recorded | voided`), `voided_at`, `void_reason`.
- `project_cost_entries`: **append-only** cost ledger (`REVOKE UPDATE, DELETE, TRUNCATE` from `erp_app` + `BEFORE UPDATE` trigger). Every `posting` (positive amount/hours) and `reversal` (negative amount/hours) references `(source_type, source_id)` with unique `(source_type, source_id, kind)` so no source is posted or reversed twice.

## Business rules
- **Project lifecycle**: `planning -> active | on_hold | cancelled`; `active -> on_hold | completed | cancelled`; `on_hold -> active | cancelled`. `completed` and `cancelled` are terminal and non-editable.
- **Task DAG & progress** (`projects.logic.ts`): dependency additions acquire a `FOR UPDATE` lock on the parent project and run DFS reachability to refuse any cycle (`DEPENDENCY_CYCLE` 422). Moving a task to `in_progress`, `in_review`, or `done` requires all predecessor tasks to be `done` (`PREDECESSOR_INCOMPLETE` 422). Project progress excludes `cancelled` tasks from the denominator.
- **Timesheet validation**: every entry date must fall within `[periodStart, periodEnd]`, every project must be `active`, the employee must be an active member of each project (`NOT_PROJECT_MEMBER` 422), and combined hours per calendar day cannot exceed `24.00` (`DAILY_HOURS_EXCEEDED` 422).
- **Timesheet approval & costing**:
  - Submitting a timesheet checks `WorkflowsService.hasActiveDefinition(tx, companyId, 'timesheet')`. If active, it submits to the workflow engine and blocks direct approval (`WORKFLOW_MANAGED` 409). If no workflow is configured, an approver with `projects.timesheets.approve` can approve/reject directly (self-approval refused with `SELF_APPROVAL` 403).
  - On approval (inside the approval transaction): resolves each entry's hourly cost rate (`ProjectMember.costRate` override > latest `ProjectCostRate` where `effectiveFrom <= workDate` > `0`), freezes `cost_rate` and `cost_amount` onto `time_entries` *before* transitioning the timesheet to `approved` (honouring `time_entries_frozen_guard`), writes append-only `project_cost_entries` (`category='labour'`, `kind='posting'`), publishes `timesheet.approved` (Integration I16), and writes an audit row.
  - Reversing an approved timesheet (`POST /timesheets/:id/reverse`) sets `status='cancelled'` and `reversed_at`, appends negated `reversal` rows to `project_cost_entries`, publishes `timesheet.reversed`, and frees the date range in `timesheets_no_overlap` for a replacement timesheet.
- **Project expenses**: recording an expense atomically inserts a `project_cost_entries` posting; voiding it sets `status='voided'` and atomically appends a negated `reversal` row.
- **Cost report**: aggregates `project_budget_lines` against the exact `Prisma.Decimal` sum of `project_cost_entries` (postings + reversals), computing per-category and overall actuals, variance (`budget - actual`), burn percentage (`actual / budget * 100`), planned vs logged/billable/non-billable hours, and task progress.
- **Audit & sensitivity**: every mutation records an audit entry in the same transaction; sensitive cost rate values are omitted from audit payloads.

## Exported API for other modules
- `ProjectsService.getProjectInTx(tx, companyId, projectId)` — tenant-scoped project lookup inside a caller's transaction.
- `TimesheetsService.approvedHoursSummary(tx, companyId, employeeId, from, to)` — approved, non-reversed hours (total, billable, non-billable) and total labour cost for downstream payroll/billing consumers.
- `ProjectsModule` exports `ProjectsService` and `TimesheetsService`; registers workflow handlers (`timesheet`, `project_expense`) and document policies (`project`, `project_expense`).

## Endpoints (`/api/v1`)
- Cost rates (`/projects/cost-rates`): `GET`, `POST`, `DELETE /:rateId`
- Projects (`/projects`): `GET`, `POST`, `GET /:id`, `PATCH /:id`, `POST /:id/status`
- Members (`/projects/:id/members`): `GET`, `POST`, `PATCH /:memberId`, `DELETE /:memberId`
- Milestones (`/projects/:id/milestones`): `GET`, `POST`, `PATCH /:milestoneId`, `DELETE /:milestoneId`
- Tasks (`/projects/:id/tasks`): `GET`, `POST`, `GET /:taskId`, `PATCH /:taskId`, `POST /:taskId/status`
- Dependencies (`/projects/:id/tasks/:taskId/dependencies`): `GET`, `POST`, `DELETE /:dependsOnTaskId`
- Comments (`/projects/:id/tasks/:taskId/comments`): `GET`, `POST`
- Costing (`/projects/:id/...`): `GET/PUT budget-lines`, `DELETE budget-lines/:category`, `GET/POST expenses`, `POST expenses/:expenseId/void`, `GET cost-entries`, `GET cost-report`
- Timesheets (`/timesheets`): `GET`, `POST`, `GET /:id`, `PATCH /:id`, `POST /:id/submit`, `POST /:id/approve`, `POST /:id/reject`, `POST /:id/cancel`, `POST /:id/reverse`

## Tables
`projects`, `project_members`, `project_milestones`, `project_tasks`, `project_task_dependencies`, `project_task_comments`, `project_budget_lines`, `project_cost_rates`, `timesheets`, `time_entries`, `project_expenses`, `project_cost_entries` (all tenant-isolated via RLS; migration `00000000000015_projects`).
Sequences: `project` (`PRJ-0001`), `timesheet` (`TS-00001`).

## Events (outbox)
- Published: `timesheet.approved` (Integration I16 — includes `timesheetId`, `timesheetNo`, `employeeId`, `periodStart`, `periodEnd`, `totalHours`, `totalCost`, and per-project breakdown `byProject`), `timesheet.reversed`.

## Error codes
`INVALID_STATE` (409), `VERSION_MISMATCH` (409), `MEMBER_EXISTS` (409), `BRANCH_NOT_FOUND` (422), `EMPLOYEE_NOT_FOUND` (422), `EMPLOYEE_INACTIVE` (422), `NO_EMPLOYEE_RECORD` (404), `MILESTONE_NOT_FOUND` (422), `TASK_NOT_FOUND` (404/422), `TASK_CANCELLED` (422), `DEPENDENCY_CYCLE` (422), `DUPLICATE_DEPENDENCY` (409), `PREDECESSOR_INCOMPLETE` (422), `COST_RATE_EXISTS` (409), `INVALID_PERIOD` (422), `ENTRY_OUTSIDE_PERIOD` (422), `DUPLICATE_ENTRY` (409), `DAILY_HOURS_EXCEEDED` (422), `PROJECT_NOT_FOUND` (422), `PROJECT_NOT_ACTIVE` (422), `NOT_PROJECT_MEMBER` (422), `TIMESHEET_OVERLAP` (409), `EMPTY_TIMESHEET` (422), `WORKFLOW_MANAGED` (409), `SELF_APPROVAL` (403).

## Known limits
- Billing rates and client invoice generation from billable time entries are not built; this module tracks internal labour cost rates and flags billable vs non-billable hours for future invoicing integration.
- `project_expenses` posts directly on creation (`recorded`) and reverses on `void` (matching the database CHECK constraint `status IN ('recorded', 'voided')`); a multi-stage draft/submitted expense approval workflow is not modelled on the expense table itself (the registered `project_expense` workflow handler supports external workflow attachment by voiding on rejection/cancellation).
- If an employee has neither a project member rate override nor a `ProjectCostRate` on or before a time entry's `work_date`, approval resolves the cost rate to `0.0000` so hours are still captured in the cost ledger without blocking approval.
- Task subtasks/hierarchies and recurring tasks are not modelled.
- No scheduled reminder job for missing weekly timesheets is registered yet.

## Acceptance
- Unit tests (`projects.logic.spec.ts`): strict calendar date parsing, project status transition rules, DAG cycle detection (self, direct, transitive, diamond), progress percentage excluding cancelled tasks, week boundaries across year edges and custom start days, exact Decimal timesheet hour sums & 24h daily cap, effective-dated rate resolution with member override, line cost precision, budget-vs-actual variance & burn percentage with reversals and over-budget cases.
- E2E tests (`test/projects.e2e-spec.ts`): project CRUD & sequences, optimistic locking, lifecycle enforcement, member visibility & sensitive costRate masking, milestones/tasks/DAG cycle rejection/finish-to-start/comments, effective-dated cost rates & budget lines, expense posting & void reversal, timesheet validation & overlap exclusion, direct and workflow approval -> frozen time entries trigger + append-only `project_cost_entries` + `timesheet.approved` outbox event (I16), timesheet reversal, exact Decimal cost report, append-only DB enforcement on `project_cost_entries`, branch scoping, cross-company isolation, and audit chain verification.
