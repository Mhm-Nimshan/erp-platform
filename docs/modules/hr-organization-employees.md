# Module: HR - Organization and Employees

Status: **implemented and tested** (`apps/api/src/modules/organization`, `.../employees`; tests `test/hr.e2e-spec.ts`).
Not yet built in HRM: attendance, leave, payroll, recruitment, performance, ESS beyond the profile, and all UI.

## Purpose
The organisational structure and the employee master record: who works where, who reports to whom, and the history of
every change. It is the foundation that leave, attendance, payroll and projects build on.

## Roles and permissions
| Permission | Allows |
|---|---|
| `employees.view` | View employees, org chart, history; read departments, teams, designations, job grades |
| `employees.create` / `employees.update` | Create and edit employees, addresses, emergency contacts, employee documents |
| `employees.terminate` | Record resignation or termination |
| `employees.sensitive.view` | See full national IDs; change a national ID |
| `organization.manage` | Create and edit departments, teams, designations, job grades |
| `ess.access` | Employee self-service on one's own record |
Seeded: HR Manager (all of the above), HR Officer (view/create/update; no sensitive data, no termination, no structure changes), Company Admin (all). Branch-restricted assignments limit every employee operation to those branches.

## Business rules
- Employee numbers come from the `employee` sequence (`EMP-00001`), allocated in the creating transaction: gapless, unique under concurrency, and a failed creation does not consume a number.
- National ID is stored **encrypted** (AES-256-GCM); an HMAC blind index enforces uniqueness per company regardless of formatting (`1990-1234 5678` = `199012345678`). It is masked (`********5678`) unless the caller has `employees.sensitive.view`, never appears in the audit trail, and is never returned by self-service.
- Work email unique per company (case-insensitive). Date of birth must precede the hire date; confirmation date cannot precede hire.
- All referenced department, team, designation, branch, manager and linked login must belong to the same company and be active (lookups run under row-level security, so other companies' rows are invisible). A team must belong to the employee's department; moving department clears the team.
- **Reporting hierarchy has no loops**: an employee cannot be their own manager or manage anyone above them (checked transitively, depth-limited). Departments are likewise loop-free and at most 10 levels deep.
- **Employment history is append-only** (database trigger, revoked grants): hire, transfer (department/team/branch), promotion (designation), manager change, type change, status change, termination, each with before/after and effective date.
- **Leaving**: requires `employees.terminate`; date between hire date and today (company time zone); reason required. Active direct reports must be reassigned in the same request (`reassignReportsTo`, loop-checked). Department-head and team-lead roles held by the leaver are cleared. The linked login's access to this company is removed and its sessions revoked immediately (other companies untouched). Leavers can no longer be edited.
- Departments, teams, designations can only be deactivated when no active employees (and for departments, no active sub-departments or teams) remain.
- Optimistic locking: every update carries the `version` last read; stale writes get 409 `VERSION_MISMATCH`.
- Self-service may change only phone, personal email, preferred name, own addresses and emergency contacts. Everything else is rejected (unknown fields are 400).

## Endpoints (`/api/v1`)
Organization: `GET/POST /job-grades`, `PATCH /job-grades/:id`; same for `/designations`, `/departments` (+ `GET /departments/tree`), `/teams`.
Employees: `GET/POST /employees`, `GET /employees/org-chart`, `GET/PATCH /employees/:id`, `GET /employees/:id/history`, `POST /employees/:id/terminate`, `PUT /employees/:id/addresses`, `DELETE /employees/:id/addresses/:type`, `POST /employees/:id/emergency-contacts`, `DELETE /employees/:id/emergency-contacts/:contactId`.
Self-service: `GET/PATCH /me/employee`, `PUT /me/employee/addresses`, `POST/DELETE /me/employee/emergency-contacts[/:id]`.
Documents: `ownerType=employee` on `/documents` (view needs `employees.view`; upload/delete need `employees.update`; the employee must exist in the company).
List endpoints support `page`, `pageSize` (max 100), `sort`, `q`, and filters (`departmentId`, `teamId`, `designationId`, `branchId`, `managerId`, `status`, `employmentType`).

## Tables
`job_grades`, `designations`, `departments`, `teams`, `employees`, `employee_addresses`, `employee_emergency_contacts`, `employment_history` (all tenant tables with row-level security; migration `00000000000007_hr_organization_employees`). CHECK constraints guard status, type, gender, own-manager, termination dates and email casing.

## Events
Published through the outbox, in the same transaction: `employee.created`, `employee.terminated` (payload: ids, number, user, branch/department or termination date). Consumers (leave entitlements, payroll, user invites) will subscribe in later slices.

## Error scenarios (stable codes)
`VALIDATION_ERROR`, `VERSION_MISMATCH` (409), `DUPLICATE_NATIONAL_ID` / `DUPLICATE_WORK_EMAIL` (409), `MANAGER_CYCLE`, `DEPARTMENT_CYCLE`, `TEAM_MISMATCH`, `HAS_DIRECT_REPORTS`, `EMPLOYEE_INACTIVE`, `IN_USE`, `USER_ALREADY_LINKED`, `NO_EMPLOYEE_RECORD` (404), `TOO_MANY_CONTACTS` (all 422 unless noted).

## Known limits
- No future-dated termination (resignation with notice period) yet: it belongs with leave/payroll offboarding.
- No re-hire flow; a returning person is a new record (history linking is a later decision).
- Same-company integrity relies on services + RLS, not composite foreign keys.
- The org chart loads up to 5,000 live employees in one query; larger companies need lazy loading.
- Minimum working age, probation length and similar statutory rules are not enforced (they must be configurable and legally verified).
- Encryption key rotation is manual (re-encrypt stored values); the `v1.` ciphertext prefix reserves room for key ids.

## Acceptance (verified by `test/hr.e2e-spec.ts`, 29 tests)
Structure CRUD and loop prevention; employee creation with numbering, encryption, history, audit and outbox; validation and referential checks; uniqueness; branch scoping; org chart; update history and optimistic locking; reporting-loop prevention; sensitive-field permission; termination safeguards and access revocation; self-service limits; employee documents; cross-company isolation; audit chain integrity.
