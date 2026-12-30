/**
 * Permission catalogue and default role templates (docs/user-roles.md). Keys are `module.resource.action`.
 * Roles are data: these templates seed the system roles (company_id NULL) and can be copied/edited per company.
 */
export const PERMISSIONS = {
  // core
  'users.view': 'View users',
  'users.create': 'Create users',
  'users.update': 'Update users',
  'users.deactivate': 'Deactivate users',
  'roles.view': 'View roles',
  'roles.manage': 'Create and edit roles and assignments',
  'branches.manage': 'Manage branches',
  'companies.manage': 'Manage company settings',
  'audit.view': 'View audit logs',
  'workflows.manage': 'Configure approval workflows and cancel any request',
  'workflows.view': 'View all approval requests',
  'settings.manage': 'Manage system settings, templates and number sequences',
  'documents.view': 'View general documents',
  'documents.upload': 'Upload general documents',
  'documents.delete': 'Delete general documents',
  'platform.companies.manage': 'Platform: create and manage companies',
  'platform.access.manage': 'Platform: edit system roles and customise the permissions of individual users',
  // hr
  'organization.manage': 'Manage departments, teams, designations and job grades',
  'employees.view': 'View employees',
  'employees.sensitive.view': 'View national IDs and other sensitive employee data',
  'employees.terminate': 'Terminate or resign employees',
  'employees.create': 'Create employees',
  'employees.update': 'Update employees',
  'employees.delete': 'Delete employees',
  'employees.approve': 'Approve employee changes',
  'attendance.view': 'View attendance',
  'attendance.manage': 'Manage attendance',
  'attendance.approve': 'Approve attendance corrections',
  'leave.view': 'View leave',
  'leave.apply': 'Apply for leave',
  'leave.approve': 'Approve leave',
  'leave.manage': 'Manage leave types and entitlements',
  'payroll.view': 'View payroll',
  'payroll.process': 'Process payroll',
  'payroll.approve': 'Approve payroll',
  'payroll.post': 'Post payroll to accounting',
  'recruitment.manage': 'Manage recruitment',
  // --- recruitment ---
  'recruitment.view': 'View vacancies, candidates, applications and recruitment reports',
  'recruitment.interview': 'Take part in interviews and submit interview feedback',
  // --- end recruitment ---
  'performance.view': 'View performance',
  'performance.manage': 'Manage performance reviews',
  'ess.access': 'Employee self-service',
  // --- performance ---
  'performance.participate': 'Take part in performance reviews: own goals, self assessment, feedback and direct-report assessments',
  'training.view': 'View all training records and certificates',
  'training.manage': 'Manage training records for any employee',
  // --- end performance ---
  // crm
  'crm.leads.view': 'View leads',
  'crm.leads.create': 'Create leads',
  'crm.leads.update': 'Update leads',
  'crm.leads.convert': 'Convert leads',
  'crm.customers.view': 'View customers',
  'crm.customers.create': 'Create customers',
  'crm.customers.update': 'Update customers',
  'crm.opportunities.manage': 'Manage opportunities',
  'crm.campaigns.manage': 'Manage campaigns',
  'crm.support.manage': 'Manage support tickets',
  // --- crm (additional) ---
  'crm.records.view_all': 'See every lead, opportunity and ticket, not only own or assigned ones',
  'crm.config.manage': 'Manage lead sources, scoring rules, customer categories and pipelines',
  'crm.customers.archive': 'Archive and restore customers',
  'crm.opportunities.view': 'View opportunities and pipeline reports',
  'crm.activities.manage': 'Log and manage activities and tasks',
  'crm.campaigns.view': 'View campaigns and their performance',
  'crm.support.view': 'View support tickets',
  'crm.dashboard.view': 'View the CRM summary dashboard',
  // sales / pos
  'sales.view': 'View quotations, sales orders, deliveries and sales invoices',
  'sales.quotes.manage': 'Manage quotations',
  'sales.quotes.approve': 'Approve quotations',
  'sales.orders.manage': 'Manage sales orders',
  'sales.invoices.manage': 'Manage sales invoices, credit notes and commissions',
  'pos.config.manage': 'Manage POS registers and receipt templates',
  'pos.sales.create': 'Create POS sales',
  'pos.discounts.override': 'Override POS discount limits',
  'pos.refunds.request': 'Request POS refunds',
  'pos.refunds.approve': 'Approve POS refunds',
  'pos.shifts.manage': 'Open and close own shifts',
  'pos.shifts.reconcile': 'Reconcile shifts',
  // inventory
  'inventory.view': 'View inventory',
  'inventory.products.manage': 'Manage products',
  'inventory.adjust': 'Create stock adjustments',
  'inventory.adjust.approve': 'Approve stock adjustments',
  'inventory.transfer': 'Transfer stock',
  // --- inventory ---
  'inventory.warehouses.manage': 'Manage warehouses and locations',
  // --- manufacturing ---
  'manufacturing.view': 'View bills of materials, work orders, costs and production transfers',
  'manufacturing.bom.manage': 'Create and manage bills of materials, cost items and margins',
  'manufacturing.bom.approve': 'Approve bill of materials versions for production',
  'manufacturing.orders.create': 'Submit branch manufacturing orders to the factory',
  'manufacturing.orders.manage': 'Create, release, complete work orders and transfer finished goods across warehouses and branches',
  'manufacturing.orders.approve': 'Approve or reject branch manufacturing orders',
  'manufacturing.schedule.manage': 'Schedule production orders, manage factory capacity, split/batch orders',
  'manufacturing.materials.manage': 'Configure material groups, conversion rules, physical conversions and FIFO store issuing',
  'manufacturing.assignments.manage': 'Manage production teams and assign employees to orders and stages',
  'manufacturing.shopfloor.execute': 'Execute production stages, log output, report shortages, wastage and defects',
  'manufacturing.qc.inspect': 'Perform quality control inspections and approve or reject finished items',
  'manufacturing.rework.manage': 'Create and manage rework orders and track defect responsibility',
  'manufacturing.targets.manage': 'Configure employee production targets, set-equivalents and progressive incentive slabs',
  'manufacturing.incentives.approve': 'Review, adjust and approve employee production incentives for payroll',
  'manufacturing.costing.view': 'View estimated vs actual manufacturing costing reports',
  'manufacturing.reports.view': 'View manufacturing and production analytics reports',
  'manufacturing.reports.export': 'Export manufacturing reports to Excel, PDF and CSV',
  'manufacturing.transfers.manage': 'Manage factory-to-branch finished goods transfers and customer dispatches',
  'manufacturing.settings.manage': 'Configure manufacturing departments, stages, workflow templates, statuses and custom fields',
  // procurement
  'procurement.view': 'View suppliers, requisitions, RFQs, POs, GRNs and supplier invoices',
  'procurement.suppliers.manage': 'Manage suppliers',
  'procurement.requisitions.create': 'Create purchase requisitions',
  'procurement.requisitions.approve': 'Approve purchase requisitions',
  'procurement.po.manage': 'Manage purchase orders',
  'procurement.po.approve': 'Approve purchase orders',
  'procurement.grn.manage': 'Receive goods',
  'procurement.invoices.manage': 'Manage supplier invoices and purchase returns',
  // accounting
  'accounting.accounts.manage': 'Manage chart of accounts',
  'accounting.journals.create': 'Create journals',
  'accounting.journals.post': 'Post journals',
  'accounting.journals.reverse': 'Reverse journals',
  'accounting.invoices.manage': 'Manage invoices',
  'accounting.payments.manage': 'Manage payments',
  'accounting.periods.close': 'Close financial periods',
  'accounting.reports.view': 'View financial reports',
  // --- finance ---
  'accounting.bank.manage': 'Manage bank accounts, deposits, cheques, card payments and reconciliations',
  'accounting.config.manage': 'Manage fiscal years, tax codes and posting rules',
  // projects
  'projects.view': 'View all projects in scope (members always see their own)',
  'projects.manage': 'Manage projects',
  'projects.tasks.manage': 'Manage tasks',
  'projects.timesheets.submit': 'Submit timesheets',
  'projects.timesheets.approve': 'Approve timesheets',
  // reports
  'reports.view': 'View reports',
  'reports.export': 'Export reports',
  'reports.schedules.manage': 'Manage scheduled reports',
} as const satisfies Record<string, string>;

export type PermissionKey = keyof typeof PERMISSIONS;
export const ALL_PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

const except = (...prefixes: string[]): PermissionKey[] =>
  ALL_PERMISSION_KEYS.filter((k) => !prefixes.some((p) => k.startsWith(p)));
const withPrefix = (...prefixes: string[]): PermissionKey[] =>
  ALL_PERMISSION_KEYS.filter((k) => prefixes.some((p) => k.startsWith(p)));

export const SUPER_ADMIN_ROLE = 'Super Admin';

/** Default system roles. `*` entries expand to every permission. */
export const ROLE_TEMPLATES: Record<string, PermissionKey[]> = {
  [SUPER_ADMIN_ROLE]: [...ALL_PERMISSION_KEYS],
  'Company Admin': except('platform.'),
  'HR Manager': [
    ...withPrefix('employees.', 'attendance.', 'leave.', 'payroll.', 'recruitment.', 'performance.', 'training.'),
    'organization.manage', 'documents.view', 'documents.upload', 'users.view', 'ess.access', 'reports.view', 'reports.export',
  ],
  'HR Officer': [
    'employees.view', 'employees.create', 'employees.update', 'attendance.view', 'attendance.manage',
    'leave.view', 'leave.manage', 'recruitment.manage', 'recruitment.view', 'recruitment.interview',
    'performance.view', 'performance.participate', 'training.view', 'training.manage', 'ess.access', 'reports.view',
    'manufacturing.view', 'manufacturing.incentives.approve', 'manufacturing.reports.view',
  ],
  'Finance Manager': [
    ...withPrefix('accounting.'), 'payroll.view', 'crm.customers.view', 'inventory.view',
    'manufacturing.view', 'manufacturing.costing.view', 'manufacturing.reports.view', 'manufacturing.reports.export',
    'ess.access', 'reports.view', 'reports.export',
  ],
  Accountant: [
    'accounting.accounts.manage', 'accounting.journals.create', 'accounting.journals.post',
    'accounting.invoices.manage', 'accounting.payments.manage', 'accounting.bank.manage', 'accounting.reports.view',
    'manufacturing.view', 'manufacturing.costing.view', 'manufacturing.reports.view',
    'ess.access', 'reports.view',
  ],
  'Sales Manager': [
    ...withPrefix('crm.', 'sales.', 'pos.'), 'inventory.view',
    'manufacturing.view', 'manufacturing.orders.create', 'manufacturing.reports.view',
    'ess.access', 'reports.view', 'reports.export',
  ],
  'Sales Representative': [
    'crm.leads.view', 'crm.leads.create', 'crm.leads.update', 'crm.leads.convert', 'crm.customers.view',
    'crm.customers.create', 'crm.opportunities.manage', 'sales.quotes.manage', 'sales.orders.manage',
    'inventory.view', 'manufacturing.view', 'manufacturing.orders.create', 'ess.access',
    // --- crm ---
    'crm.opportunities.view', 'crm.activities.manage', 'crm.support.view', 'crm.support.manage', 'crm.campaigns.view', 'crm.dashboard.view',
  ],
  'Branch Manager': [
    ...withPrefix('crm.', 'sales.', 'pos.'), 'inventory.view', 'inventory.transfer',
    'manufacturing.view', 'manufacturing.orders.create', 'manufacturing.transfers.manage', 'manufacturing.reports.view',
    'employees.view', 'attendance.view', 'leave.approve', 'ess.access', 'reports.view', 'reports.export',
  ],
  'Factory Manager': [
    ...withPrefix('manufacturing.'), 'inventory.view', 'inventory.transfer', 'employees.view', 'attendance.view',
    'documents.view', 'documents.upload', 'ess.access', 'reports.view', 'reports.export',
  ],
  'Production Manager': [
    'manufacturing.view', 'manufacturing.bom.manage', 'manufacturing.orders.create', 'manufacturing.orders.manage',
    'manufacturing.orders.approve', 'manufacturing.schedule.manage', 'manufacturing.assignments.manage',
    'manufacturing.shopfloor.execute', 'manufacturing.rework.manage', 'manufacturing.costing.view',
    'manufacturing.reports.view', 'manufacturing.reports.export', 'manufacturing.transfers.manage',
    'inventory.view', 'employees.view', 'documents.view', 'documents.upload', 'ess.access', 'reports.view',
  ],
  'Department Supervisor': [
    'manufacturing.view', 'manufacturing.assignments.manage', 'manufacturing.shopfloor.execute',
    'manufacturing.rework.manage', 'manufacturing.reports.view',
    'inventory.view', 'employees.view', 'ess.access',
  ],
  Storekeeper: [
    'inventory.view', 'inventory.transfer', 'inventory.adjust', 'procurement.grn.manage',
    'manufacturing.view', 'manufacturing.materials.manage', 'manufacturing.transfers.manage', 'ess.access',
  ],
  'Quality Inspector': [
    'manufacturing.view', 'manufacturing.qc.inspect', 'manufacturing.rework.manage', 'manufacturing.reports.view',
    'documents.view', 'documents.upload', 'ess.access',
  ],
  Cashier: [
    'pos.sales.create', 'pos.refunds.request', 'pos.shifts.manage', 'crm.customers.view',
    'crm.customers.create', 'inventory.view', 'ess.access',
  ],
  'Inventory Manager': [
    ...withPrefix('inventory.', 'manufacturing.'), 'procurement.grn.manage', 'ess.access', 'reports.view',
  ],
  'Warehouse Officer': [
    'inventory.view', 'inventory.transfer', 'inventory.adjust', 'manufacturing.view', 'manufacturing.orders.manage',
    'manufacturing.materials.manage', 'manufacturing.transfers.manage', 'procurement.grn.manage', 'ess.access',
  ],
  'Procurement Manager': [
    ...withPrefix('procurement.'), 'inventory.view', 'manufacturing.view', 'ess.access', 'reports.view',
  ],
  'Project Manager': [
    ...withPrefix('projects.'), 'employees.view', 'ess.access', 'reports.view',
  ],
  Employee: [
    'ess.access', 'leave.apply', 'projects.timesheets.submit', 'recruitment.interview', 'performance.participate',
    'manufacturing.view', 'manufacturing.shopfloor.execute',
  ],
};
