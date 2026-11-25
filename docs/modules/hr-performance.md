# Module: HR - Performance & Training

Status: **implemented and tested** (`apps/api/src/modules/performance`; tests `test/performance.e2e-spec.ts` and `performance.logic.spec.ts`).
Not yet built: a scheduled job calling `PerfAppraisalsService.sendDueRemindersForCompany`, calibration session exports / 9-box grids, LMS course catalogue & enrolment workflows, UI.

## Purpose
Company rating scale, competencies and KPIs catalogues, scoped performance review cycles (`draft -> open -> closed`), employee goals with a race-proof 100% weight cap, a strict 6-state appraisal lifecycle with stage-and-role visibility gating and append-only transition history, 360-degree peer feedback with threshold-gated anonymisation, cycle summary reports, and employee training records with certificate attachments. Built on the employees, sequences, settings, notifications, outbox, documents and audit modules.

## Permissions
| Permission | Allows |
|---|---|
| `performance.participate` | Read the rating scale, active competencies/KPIs and open/closed cycles; manage own and direct reports' goals; save/submit own self assessment and acknowledge own finalised appraisal; save/submit manager assessments for direct reports; request and respond to 360 feedback |
| `performance.view` | View all competencies, KPIs, cycles, goals, appraisals (subject to stage visibility), named and threshold-met anonymous feedback, and cycle reports within branch scope |
| `performance.manage` | Configure the rating scale (until a cycle is opened), manage competencies, KPIs and cycles, open/close cycles, manage any in-scope employee's goals, perform manager assessments, calibrate and finalise appraisals (never one's own), and trigger due-date reminders |
| `training.view` | View all training records and attached certificates within branch scope |
| `training.manage` | Create and edit HR-managed (or self-reported) training records within branch scope, and upload/delete training certificates |
| `ess.access` | View own training records, self-report training (`source: 'self'`), and edit own self-reported training records |

All keys are registered in `permissions.catalogue.ts` and seeded into `HR Manager`, `HR Officer` and `Employee` role templates.

## Model
- `performance_rating_levels`: per-company 1..N rating scale (`3 <= N <= 10`, contiguous values, unique labels). Auto-seeded with a 5-level default on first read.
- `performance_competencies` & `performance_kpis`: versioned catalogues (`code` unique per company, `is_active` toggle; KPI `target_type`: `higher_better | lower_better | target`).
- `performance_cycles` & `performance_cycle_competencies`: review cycles (`draft | open | closed`), period dates, optional `self_due_date` and `manager_due_date`, `goals_share` (percent of overall score from goals; default 70), JSONB `scope` (`departmentIds`, `branchIds`, `employmentTypes`, `employeeIds`), and weighted competencies (total weight `<= 100`).
- `performance_goals`: employee goals per cycle (`weight`, optional `target_value` `Decimal(19,4)`, `due_date`, `progress_percent`, `status`: `not_started | in_progress | achieved | missed | cancelled`, optional `kpi_id`).
- `performance_appraisals`: one per `(cycle, employee)` with sequential `APR-00001` numbers, 6-state lifecycle (`draft -> self_submitted -> manager_submitted -> calibrated -> finalized -> acknowledged`), `Decimal(6,2)` scores (`self_score`, `manager_score`, `calibrated_score`, `final_score`), `final_rating_value`/`final_rating_label`, timestamps, reminder timestamps, and `version`. Protected by a PostgreSQL trigger (`performance_appraisal_final_guard`) preventing any change to scores/outcome once finalised.
- `performance_appraisal_ratings`: per-goal or per-competency ratings (`rater_role`: `self | manager`, DB CHECK enforcing XOR between `goal_id` and `competency_id`, partial unique indexes). `weight` is 0 while in draft and stamped with active weight on submission.
- `performance_appraisal_history`: **append-only** transition log (`seq` serial, `from_status`, `to_status`, `actor_user_id`, `note`). Protected by `BEFORE UPDATE` trigger and `REVOKE UPDATE, DELETE, TRUNCATE` from `erp_app`.
- `performance_feedback`: 360-degree requests (`cycle`, `subject`, `reviewer`, `is_anonymous`, `status`: `requested | submitted | declined`, `rating`, `strengths`, `improvements`). DB CHECK forbids self-review (`subject_employee_id <> reviewer_employee_id`) and enforces non-empty response on `submitted`.
- `training_records`: `TRN-00001` numbered records (`course`, `provider`, `start_date`, `end_date`, `status`: `planned | in_progress | completed | cancelled`, `hours`, `source`: `hr | self`). DB CHECK enforces `end_date >= start_date` and `status = 'completed' => end_date IS NOT NULL`.

## Business rules
- **Rating scale immutability**: editable until any cycle enters `open` or `closed`, after which changes are refused (`SCALE_IN_USE`, 409) so historical scores never shift meaning.
- **Cycle opening and closing**: opening locks the cycle row (`FOR UPDATE`), seeds the default scale if absent, resolves all live (`active | suspended`) employees matching `scope` (intersected with branch scope if branch-limited), and atomically creates one `PerfAppraisal` (`APR-00001`) + initial `draft` `PerfAppraisalHistory` row per employee. Closing refuses if unfinalized appraisals remain (`UNFINALIZED_APPRAISALS`, 409) unless `force: true` is passed.
- **Race-proof goal weight cap**: every goal creation or weight update acquires a row lock on the employee (`lockEmployee` -> `SELECT ... FROM employees WHERE id = ... FOR UPDATE`) and checks `weightsFit` with exact `Prisma.Decimal` arithmetic so active (non-cancelled) goal weights in a cycle can never exceed 100%, even under concurrent requests.
- **Scoring (`performance.logic.ts`, pure and unit tested)**: `overallScore = goalsShare% * weightedMean(goals) + (100 - goalsShare)% * weightedMean(competencies)` rounded half-up to 2 decimal places (`Prisma.Decimal`). If either group has no weighted items, 100% of the weight goes to the other group. Finalisation maps `finalScore` to the nearest scale level (half-up, clamped) via `nearestLevel`.
- **Strict visibility gating (`visibility()`)**:
  - The employee (`isOwn`) always takes precedence over every other role (even an HR Manager viewing their own appraisal): they see their own self assessment always, and see manager ratings/comment/score, calibration, and final outcome **only** once `finalized`. Calibration/manager notes in `/history` are also suppressed before finalisation.
  - The direct manager (resolved via `EmployeesService.directReportIds`) sees their own manager draft always, and sees the self assessment once `self_submitted`.
  - HR sees the self assessment once `self_submitted` and the manager assessment once `manager_submitted`.
  - Nobody may perform manager assessment, calibration, or finalisation on their own appraisal (403).
- **Calibration and finalisation**: calibration may confirm the manager score (omit `score`) or override it within the company's scale (`SCORE_OUT_OF_RANGE`, 422); overriding requires a non-empty `note` (`CALIBRATION_NOTE_REQUIRED`, 422). Finalisation locks the outcome, sends `performance.appraisal_finalized` to the employee, and publishes the `performance.appraisal_finalized` outbox event in the same transaction.
- **360-degree feedback anonymity**: self-feedback is refused (`SELF_FEEDBACK_NOT_ALLOWED`, 422). Anonymous responses are completely suppressed from `GET /performance/feedback` until a `(cycle, subject)` pair has at least `performance.anonymousMinResponses` (default 3) submitted anonymous responses. Once visible, row IDs, reviewer identities, and timestamps are stripped and rows are sorted deterministically by `anonymousOrderKey` so order leaks nothing. Direct `GET /performance/feedback/:id` returns 404 for anonymous rows to everyone except the reviewer. Audit rows for anonymous submissions omit response content and row ID.
- **Due reminders**: `sendDueRemindersForCompany(companyId)` checks open cycles whose `selfDueDate` or `managerDueDate` is within `performance.reminderLeadDays` (default 3) of today in the company time zone, sends `performance.self_assessment_due` / `performance.manager_assessment_due` notifications, and stamps `selfRemindedAt` / `managerRemindedAt` to enforce `performance.reminderIntervalDays` (default 3).
- **Training & certificates**: HR creates `source: 'hr'` records; employees self-report `source: 'self'` records (employees cannot edit `source: 'hr'` records). Certificates attach via the platform documents module (`ownerType: 'training_record'`, registered in `PerformanceModule.onModuleInit`).

## Exported API for other modules
- `PerfAppraisalsService.sendDueRemindersForCompany(companyId)` — for a nightly scheduled job (opens its own tenant transaction; also exposed to HR via `POST /performance/reminders/send`).
- `PerformanceModule` exports `PerfAppraisalsService`, `PerfCyclesService`, `TrainingService` and imports `EmployeesModule`.

## Endpoints (`/api/v1/performance` and `/api/v1/training`)
- Rating scale: `GET rating-scale`, `PUT rating-scale`.
- Catalogue: `GET/POST competencies`, `GET/PATCH competencies/:id`; `GET/POST kpis`, `GET/PATCH kpis/:id`.
- Cycles: `GET/POST cycles`, `GET/PATCH cycles/:id`, `POST cycles/:id/open`, `POST cycles/:id/close`.
- Goals: `GET/POST goals`, `GET/PATCH goals/:id`, `POST goals/:id/progress`, `POST goals/:id/cancel`.
- Appraisals: `GET appraisals`, `GET appraisals/:id`, `GET appraisals/:id/history`, `PUT appraisals/:id/self`, `POST appraisals/:id/submit-self`, `PUT appraisals/:id/manager`, `POST appraisals/:id/submit-manager`, `POST appraisals/:id/calibrate`, `POST appraisals/:id/finalize`, `POST appraisals/:id/acknowledge`.
- Reminders & Reports: `POST reminders/send`, `GET reports/cycle?cycleId=...`.
- 360 Feedback: `POST feedback/requests`, `GET feedback/assigned`, `GET feedback`, `GET feedback/:id`, `POST feedback/:id/submit`, `POST feedback/:id/decline`.
- Training (`/api/v1/training`): `GET /`, `POST /`, `GET /:id`, `PATCH /:id` (certificates via `/api/v1/documents` with `ownerType=training_record`).
Lists paginate on the server with allow-listed sort fields (unknown sort = 400).

## Tables
`performance_rating_levels`, `performance_competencies`, `performance_kpis`, `performance_cycles`, `performance_cycle_competencies`, `performance_appraisals`, `performance_appraisal_ratings`, `performance_appraisal_history`, `performance_goals`, `performance_feedback`, `training_records` (all tenant tables with row-level security; migration `00000000000012_performance`).
Sequence keys: `appraisal` (`APR-00001`), `training_record` (`TRN-00001`).
Settings: `performance.reminderLeadDays` (3), `performance.reminderIntervalDays` (3), `performance.anonymousMinResponses` (3).
Notification templates: `performance.self_assessment_due`, `performance.manager_assessment_due`, `performance.appraisal_finalized`, `performance.feedback_requested`.

## Events (outbox)
Published: `performance.appraisal_finalized` (payload: `appraisalId`, `appraisalNo`, `cycleId`, `cycleName`, `employeeId`, `finalScore`, `finalRatingValue`, `finalRatingLabel`).

## Error codes
`INVALID_RATING_SCALE`, `SCALE_IN_USE` (409), `DUPLICATE_CODE` (409), `DUPLICATE_CYCLE_NAME` (409), `DUPLICATE_COMPETENCY`, `COMPETENCY_NOT_FOUND`, `KPI_NOT_FOUND`, `INVALID_PERIOD`, `INVALID_DUE_DATES`, `NO_ELIGIBLE_EMPLOYEES`, `UNFINALIZED_APPRAISALS` (409), `CYCLE_CLOSED` (409), `APPRAISAL_LOCKED` (409), `WEIGHT_LIMIT_EXCEEDED`, `INVALID_RATING`, `GOAL_NOT_IN_APPRAISAL`, `COMPETENCY_NOT_IN_APPRAISAL`, `NOTHING_TO_RATE`, `INCOMPLETE_RATINGS`, `SCORE_OUT_OF_RANGE`, `CALIBRATION_NOTE_REQUIRED`, `SELF_FEEDBACK_NOT_ALLOWED`, `REVIEWER_NOT_FOUND`, `DUPLICATE_FEEDBACK_REQUEST` (409), `END_DATE_REQUIRED`, `EMPLOYEE_INACTIVE`, `NO_EMPLOYEE_RECORD` (404), `INVALID_STATE` (409), `VERSION_MISMATCH` (409).

## Known limits
- The rating scale is company-wide and freezes permanently once the first cycle is opened; per-cycle custom scales are not modelled.
- Appraisal state transitions are strictly forward-only (`draft -> self_submitted -> manager_submitted -> calibrated -> finalized -> acknowledged`); there is no "reopen" or "send back" transition once submitted or finalised.
- New employees hired after a cycle has been opened are not automatically added to the open cycle.
- Anonymous 360 feedback threshold (`performance.anonymousMinResponses`) is checked per `(cycle, subject)` pair across all anonymous responses; reviewer relationship categories (peer vs upward vs cross-functional) are not broken down separately.
- `sendDueRemindersForCompany` is exposed as a service method and HR endpoint (`POST /performance/reminders/send`), but no cron/scheduler invokes it automatically yet.
- Training records track individual completions and attached certificates; course catalogues, session capacities, training budgets, and approval workflows for external training requests are not built.

## Acceptance
Verified by unit tests (`performance.logic.spec.ts`) and e2e tests (`test/performance.e2e-spec.ts`):
- Rating scale auto-seeding, validation, customisation, and lock once a cycle opens; competency & KPI CRUD, duplicate codes, optimistic locking, sort allow-lists.
- Cycle creation, competency weight validation, editing draft cycles, scoped opening creating `APR-00001` appraisals + initial history, closing refusal on unfinalized appraisals and `force: true` override.
- Goals weight cap (`<= 100%`), KPI linkage, progress updates, cancellation freeing weight, and 5 simultaneous requests proving `lockEmployee` prevents concurrent weight-cap breaches.
- Full 6-state appraisal lifecycle, Decimal scoring (`selfScore`, `managerScore`, `calibratedScore`, `finalScore`, `nearestLevel`), strict `visibility()` enforcement at every stage (including hiding calibration notes and preventing HR from reviewing themselves), PostgreSQL `performance_appraisal_final_guard` trigger, append-only `performance_appraisal_history` trigger & `erp_app` revoke, `performance.appraisal_finalized` notification and outbox event, and due-reminder dispatch respecting interval throttling.
- 360 feedback self-review refusal, notifications, reviewer-only submission/decline, anonymous suppression below `performance.anonymousMinResponses`, identity/timestamp/ID stripping, and deterministic `anonymousOrderKey` ordering.
- Training records (`TRN-00001`, HR vs self-reported permissions, `completed` end-date rule, optimistic locking) and `training_record` certificate uploads via `DocumentPolicyRegistry`.
- Cycle report metrics, branch scoping, cross-company isolation, and cryptographic audit chain verification (`AuditService.verifyChain`).
