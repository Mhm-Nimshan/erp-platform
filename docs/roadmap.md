# Roadmap (Phase 01)

Status: DRAFT. Effort figures are rough planning estimates for **one experienced full-stack developer working with Claude Code**, assuming the open decisions in scope.md take their defaults. They will be wrong by a wide margin until the first module is done, so re-baseline after Phase 04.

| Phase | Name | Output | Est. effort (dev-weeks) | Exit gate |
|---|---|---|---|---|
| 01 | Requirements | docs in this folder | 0.5 | You approve requirements/scope/roles/dependencies and answer D1-D11 |
| 02 | Architecture | architecture, DB design, ER diagram, API standards, security architecture | 1.5 | You approve; Prisma+RLS spike passes |
| 03 | Project init | monorepo, Docker Compose, Prisma, Swagger, CI, test harness | 1 | `docker compose up` brings everything healthy; CI green on empty modules |
| 04 | Core platform | auth, users, RBAC, companies/branches, audit, notifications, workflow, documents, settings, sequences, outbox | 6 | Cross-tenant and permission test suites pass |
| 05 | HRM | org, employees, attendance, leave, payroll (no posting), recruitment, performance, ESS | 8 | Leave→attendance integration passes |
| 06 | CRM | leads, customers, pipeline, activities, campaigns, support | 5 | Lead→customer conversion test |
| 07 | Inventory + procurement | products, warehouses, stock ledger, transfers, suppliers, req→PO→GRN, supplier invoices | 8 | Ledger reconciliation test; GRN→stock test |
| 08 | POS + sales | terminal, payments, shifts, receipts, offline sync, returns, quotes/orders/invoices | 9 | Concurrent checkout + offline duplicate tests |
| 09 | Finance | CoA, journals, GL, AR/AP, payments, bank rec, tax, statements, posting rules for I4/I8-I15 | 8 | TB balances after full scenario; period close works |
| 10 | Projects + analytics | projects, tasks, timesheets, dashboards, reports, exports, schedules | 5 | Dashboards match source data |
| 11 | Integration testing | cross-module E2E scenarios | 2 | All integration-map rows covered |
| 12 | Production prep | security test, perf test, backups, monitoring, CI/CD, release docs | 3 | Restore drill, pen-test checklist, load test results |
| | **Total** | | **~57 dev-weeks (~13 months solo)** | |

Parallel teams would compress calendar time but not the core-first sequencing.

## Milestones
- M1 (end Ph03): running skeleton, CI green.
- M2 (end Ph04): secure multi-tenant core. First deployable to staging.
- M3 (end Ph06): HR + CRM usable by a pilot company.
- M4 (end Ph08): retail operations (stock, purchasing, POS) usable by a pilot branch.
- M5 (end Ph09): books close with a balanced trial balance.
- M6 (end Ph12): release candidate.

## Phase mechanics
Each phase ends with the report the master prompt requires (what was built, files, DB changes, APIs, pages, test results, remaining work, next step). No phase starts with unresolved critical defects from the previous one.

## Release plan
Staging deploy after M2 and each later milestone; pilot company UAT at M3/M4; production only after Phase 12 gates are actually evidenced.

## Risk register
See [scope.md](scope.md) section 6; it will move to its own document in Phase 02.
