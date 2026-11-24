# User roles and permissions (Phase 01)

Status: DRAFT. Permission keys follow `module.resource.action`. Roles are per-company data and editable; the table shows the **seeded defaults**. Scope: C = company-wide, B = assigned branches, S = self only.

## 1. Permission catalogue (initial)
- core: `users.view|create|update|deactivate`, `roles.view|manage`, `companies.manage`, `branches.manage`, `audit.view`, `workflows.manage`, `settings.manage`
- hr: `employees.view|create|update|delete|approve`, `attendance.view|manage|approve`, `leave.view|apply|approve|manage`, `payroll.view|process|approve|post`, `recruitment.manage`, `performance.view|manage`, `ess.access`
- crm: `crm.leads.view|create|update|convert`, `crm.customers.view|create|update`, `crm.opportunities.manage`, `crm.campaigns.manage`, `crm.support.manage`
- sales/pos: `sales.quotes.manage|approve`, `sales.orders.manage`, `pos.sales.create`, `pos.discounts.override`, `pos.refunds.request|approve`, `pos.shifts.manage|reconcile`
- inventory: `inventory.products.manage`, `inventory.view`, `inventory.adjust`, `inventory.adjust.approve`, `inventory.transfer`
- procurement: `procurement.suppliers.manage`, `procurement.requisitions.create|approve`, `procurement.po.manage|approve`, `procurement.grn.manage`
- accounting: `accounting.accounts.manage`, `accounting.journals.create|post|reverse`, `accounting.invoices.manage`, `accounting.payments.manage`, `accounting.periods.close`, `accounting.reports.view`
- projects: `projects.manage`, `projects.tasks.manage`, `projects.timesheets.submit|approve`
- reports: `reports.view`, `reports.export`

## 2. Default role matrix
Legend: ● full, ○ view only, ◐ limited (see note), — none.

| Role | Core admin | HR | CRM | Sales/POS | Inventory | Procurement | Finance | Projects | Reports | Scope |
|---|---|---|---|---|---|---|---|---|---|---|
| Super Admin (platform) | ● all companies | ● | ● | ● | ● | ● | ● | ● | ● | Platform |
| Company Admin | ● | ● | ● | ● | ● | ● | ● | ● | ● | C |
| HR Manager | ○ users | ● incl. payroll approve | — | — | — | — | ○ payroll journals | ○ | HR | C |
| HR Officer | — | ◐ no payroll approve, no salary edit | — | — | — | — | — | — | HR | C/B |
| Finance Manager | — | ○ payroll | ○ | ○ | ○ valuation | ○ | ● incl. period close | ○ | Finance | C |
| Accountant | — | — | — | ○ | ○ | ○ | ◐ create/post journals, no period close | — | Finance | C |
| Sales Manager | — | — | ● | ● incl. discount and refund approve | ○ | — | ○ AR | — | Sales | C/B |
| Sales Representative | — | — | ◐ own leads/opps | ◐ quotes, orders | ○ | — | — | — | own | B/S |
| Cashier | — | ESS | ◐ view/create customer | ◐ POS sales, refund request, own shift | ○ | — | — | — | own shift | B |
| Inventory Manager | — | — | — | ○ | ● incl. adjust approve | ○ | ○ valuation | — | Inventory | C |
| Warehouse Officer | — | — | — | — | ◐ receive, transfer, count | ◐ GRN | — | — | stock | B |
| Procurement Manager | — | — | — | — | ○ | ● incl. PO approve | ○ AP | — | Procurement | C |
| Project Manager | — | ○ | — | — | — | — | ○ project costs | ● | Projects | C/B |
| Employee | — | ESS only | — | — | — | — | — | ◐ own tasks/timesheets | — | S |

Notes:
- Every authenticated user also gets `ess.access` (self scope) when linked to an employee record.
- Super Admin is a platform operator role stored outside company roles; its actions across companies are always audited and it cannot read payroll amounts unless explicitly granted.
- Segregation of duties enforced in code: creator of a payment/PO/journal/adjustment cannot also approve it (configurable per workflow, default on).
- Custom roles may combine any permissions; the permission check is always on the server (`@RequirePermissions()` guard) and returns 403.

## 3. Scope resolution
A `user_role_assignments` row = (user, role, company, branch or NULL for all branches). Effective permissions on a request = union of assignments for the active company. The active company is selected by the user but validated against their assignments; branch filters apply to branch-owned data.
