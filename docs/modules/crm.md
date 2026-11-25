# Module: CRM

Status: **implemented and tested** (`apps/api/src/modules/crm`; tests `test/crm*.e2e-spec.ts` and `crm.logic.spec.ts`).
Not yet built: email campaign dispatch integration, web UI screens.

## Purpose
Lead capture, scoring and duplicate detection, lead-to-customer (+ opportunity) conversion, shared customer master (used by Sales and POS), configurable sales pipelines and weighted forecasting, activities and unified entity timeline, campaigns and attribution, support tickets with SLA tracking, and a CRM dashboard summary.

## Permissions
| Permission | Allows |
|---|---|
| `crm.leads.view` | View leads, duplicates, lead history, lead sources, scoring rules |
| `crm.leads.create` | Create leads |
| `crm.leads.update` | Update leads and change lead status |
| `crm.leads.convert` | Convert a qualified lead into a customer and optional opportunity |
| `crm.customers.view` | View customers, customer timeline, customer categories, customer documents |
| `crm.customers.create` | Create customers |
| `crm.customers.update` | Update customers, statuses, addresses, contacts, and upload/delete customer documents |
| `crm.customers.archive` | Archive and restore customers |
| `crm.opportunities.view` | View opportunities, pipelines, stage history, pipeline report, forecast |
| `crm.opportunities.manage` | Create/update opportunities, move stages, win/lose |
| `crm.activities.manage` | View, log, update, complete, delete activities and tasks |
| `crm.campaigns.view` | View campaigns, members, performance |
| `crm.campaigns.manage` | Create/update campaigns, change status, manage members and responses |
| `crm.support.view` | View support tickets, ticket history and comments |
| `crm.support.manage` | Create/update tickets, change status, add comments |
| `crm.config.manage` | Manage lead sources, customer categories, scoring rules, pipelines/stages, rescore leads |
| `crm.records.view_all` | View all company records (otherwise limited to owned/assigned/created records within branch scope) |
| `crm.dashboard.view` | View CRM dashboard summary |

## Model
All tables are tenant-scoped with row-level security (`00000000000010_crm`):
- `crm_lead_sources`, `crm_scoring_rules`, `crm_customer_categories`: company configuration tables.
- `crm_leads`, `crm_lead_history` (append-only): leads with auto-generated `lead_no`, normalized email/phone/name keys for duplicate detection, configurable scoring, and immutable history.
- `crm_customers`, `crm_customer_contacts`, `crm_customer_addresses`: single shared customer master (`individual` or `business`), auto-generated `customer_no`, credit limit (`NUMERIC(19,4)`), soft archive, contacts (with primary contact flag), and typed addresses.
- `crm_pipelines`, `crm_pipeline_stages`, `crm_opportunities`, `crm_opportunity_stage_history` (append-only): configurable multi-stage pipelines with win/loss tracking and stage transition history.
- `crm_activities`: calls, emails, meetings, notes, tasks with polymorphic entity links (`lead`, `customer`, `opportunity`, `ticket`), due dates, and scheduled task reminders.
- `crm_campaigns`, `crm_campaign_members`: campaign audiences, lead/customer membership, responses, and attribution metrics.
- `crm_tickets`, `crm_ticket_comments`, `crm_ticket_history` (append-only): support tickets with priority-based SLA due times, status workflow, comments, and immutable audit history.

## Business rules
- **Visibility**: users without `crm.records.view_all` only see leads, opportunities, activities, and tickets they own, are assigned to, or created. Branch-restricted users see company-wide (`branch_id IS NULL`) records plus their assigned branches.
- **Duplicate detection**: normalizes email, last 9 digits of phone, and normalized `name|company` key; behavior controlled by `crm.leadDuplicateCheck`.
- **Lead scoring**: deterministic evaluation of active company scoring rules (`crm.logic.ts`), clamped to `0..1000`.
- **Lead conversion**: atomic transaction creating a `crm_customers` record (or linking an existing one), optional `crm_opportunities` record, updating lead status to `converted`, writing immutable history, audit, and publishing `lead.converted` (and `customer.created` if created).
- **Documents**: customer documents registered via `DocumentPolicyRegistry` under owner type `customer`.
- **Reminders**: `ActivitiesService` exposes a scheduled reminder job wired in `QueuesModule`/`SchedulerService`.

## Exported API for other modules
- `CustomersService`: shared customer master contract for Sales and POS.
- `ActivitiesService`: exposes task reminder dispatch for the scheduler.

## Endpoints (`/api/v1/crm`)
- Config & Dashboard: `lead-sources`, `customer-categories`, `scoring-rules`, `pipelines` (+ stages & reorder), `GET dashboard`.
- Leads: `GET/POST leads`, `GET leads/duplicates`, `POST leads/rescore`, `GET/PATCH leads/:id`, `GET leads/:id/history`, `POST leads/:id/status`, `POST leads/:id/convert`.
- Customers: `GET/POST customers`, `GET/PATCH customers/:id`, `GET customers/:id/timeline`, `POST customers/:id/status|archive|restore`, addresses (`PUT/DELETE`), contacts (`POST/PATCH/DELETE`, `POST .../primary`).
- Opportunities: `GET/POST opportunities`, `GET opportunities/report|forecast`, `GET/PATCH opportunities/:id`, `GET opportunities/:id/history`, `POST opportunities/:id/move-stage|win|lose`.
- Activities & Timeline: `GET/POST activities`, `GET activities/my-tasks`, `GET/PATCH/DELETE activities/:id`, `POST activities/:id/complete`, `GET timeline`.
- Campaigns: `GET/POST campaigns`, `GET/PATCH campaigns/:id`, `GET campaigns/:id/performance|members`, `POST campaigns/:id/status|members`, `POST campaigns/:id/members/:memberId/response`, `DELETE campaigns/:id/members/:memberId`.
- Support: `GET/POST tickets`, `GET/PATCH tickets/:id`, `GET tickets/:id/history|comments`, `POST tickets/:id/status|comments`.

## Events (outbox)
Published: `customer.created`, `lead.converted`.

## Settings
`crm.leadDuplicateCheck`, `crm.ticketSlaHours`.

## Known limits
- Email campaign sending is not integrated with an external bulk-email provider; campaigns track membership, responses, and lead/opportunity attribution only.
- Ticket SLA uses calendar hours rather than business-hour calendars.
- Web UI screens for CRM are not yet built.

## Acceptance
Covered by unit tests (`crm.logic.spec.ts`) and 4 end-to-end suites (`crm.e2e-spec.ts`, `crm-customers.e2e-spec.ts`, `crm-pipeline.e2e-spec.ts`, `crm-support.e2e-spec.ts`) verifying CRUD, scoring, duplicate detection, lead conversion, customer contacts/addresses/documents, pipelines, forecasting, activities/timeline, campaigns, support tickets/SLAs, permissions, branch scoping, cross-company isolation, and audit chain integrity.
