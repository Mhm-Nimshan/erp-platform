import {
  Award, BadgeDollarSign, Banknote, BarChart3, Boxes, Building2, CalendarCheck, CalendarDays, CalendarRange, CheckSquare, Clock, Factory, FileClock,
  GitBranch, Handshake, KeyRound, LayoutDashboard, Landmark, Network, Palmtree, Settings, ShieldCheck, ShoppingCart, SlidersHorizontal,
  Bell, UserCog, UserPlus, UserRound, Users, Briefcase, Layers, Medal, Store, type LucideIcon,
} from 'lucide-react';

export interface NavSubItem {
  href: string;
  label: string;
  keywords?: string[];
}

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Visible when the user holds ANY of these. Empty or missing means every signed-in user. */
  anyOf?: string[];
  keywords?: string[];
  subItems?: NavSubItem[];
}
export interface NavGroup {
  title: string;
  items: NavItem[];
}
export interface PlaceholderItem {
  label: string;
  icon: LucideIcon;
}

export const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Overview',
    items: [{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, keywords: ['home', 'kpi', 'summary'] }],
  },
  {
    title: 'Commercial',
    items: [
      {
        href: '/sales-pos',
        label: 'Sales & POS',
        icon: Store,
        anyOf: ['sales.view', 'sales.quotes.manage', 'sales.orders.manage', 'sales.invoices.manage', 'pos.sales.create', 'pos.shifts.manage', 'pos.config.manage'],
        keywords: ['point of sale', 'invoices', 'quotations', 'orders', 'receipts', 'receivables'],
        subItems: [
          { href: '/sales-pos', label: 'POS Terminal', keywords: ['checkout', 'register', 'cashier'] },
          { href: '/sales-pos?tab=pos-ops', label: 'POS Shifts & Refunds', keywords: ['shift', 'refund'] },
          { href: '/sales-pos?tab=orders', label: 'Quotations & Sales Orders', keywords: ['quote', 'so'] },
          { href: '/sales-pos?tab=billing', label: 'Deliveries & Sales Invoices', keywords: ['invoice', 'credit note'] },
          { href: '/sales-pos?tab=payments', label: 'Customer Receipts & Payments', keywords: ['receipt', 'ar payment'] },
          { href: '/sales-pos?tab=ar-ageing', label: 'AR Ageing Report', keywords: ['receivables', 'overdue'] },
        ],
      },
      {
        href: '/crm',
        label: 'CRM & Customers',
        icon: Handshake,
        anyOf: ['crm.leads.view', 'crm.customers.view', 'crm.opportunities.view', 'crm.support.view', 'crm.campaigns.view', 'crm.dashboard.view'],
        keywords: ['customers', 'leads', 'opportunities', 'pipeline', 'support tickets'],
      },
    ],
  },
  {
    title: 'Operations',
    items: [
      {
        href: '/purchasing',
        label: 'Purchasing',
        icon: ShoppingCart,
        anyOf: ['procurement.view', 'procurement.suppliers.manage', 'procurement.requisitions.create', 'procurement.po.manage', 'procurement.grn.manage', 'procurement.invoices.manage'],
        keywords: ['procurement', 'suppliers', 'vendors', 'po', 'grn', 'ap'],
        subItems: [
          { href: '/purchasing', label: 'Suppliers & Vendors', keywords: ['vendor'] },
          { href: '/purchasing?tab=requisitions', label: 'Requisitions & RFQs', keywords: ['pr', 'rfq'] },
          { href: '/purchasing?tab=purchase-orders', label: 'Purchase Orders', keywords: ['po'] },
          { href: '/purchasing?tab=grn-invoices', label: 'GRNs & Supplier Invoices', keywords: ['grn', 'bill'] },
          { href: '/purchasing?tab=payments', label: 'Supplier Payments', keywords: ['ap payment', 'vendor payment'] },
          { href: '/purchasing?tab=ap-ageing', label: 'AP Ageing Report', keywords: ['payables', 'overdue'] },
        ],
      },
      {
        href: '/inventory',
        label: 'Inventory & Warehouse',
        icon: Boxes,
        anyOf: ['inventory.view', 'inventory.products.manage', 'inventory.warehouses.manage', 'inventory.transfer', 'inventory.adjust'],
        keywords: ['stock', 'products', 'sku', 'warehouse', 'valuation'],
        subItems: [
          { href: '/inventory', label: 'Stock & Valuation', keywords: ['balance'] },
          { href: '/inventory?tab=catalog', label: 'Products & Catalog', keywords: ['items', 'sku'] },
          { href: '/inventory?tab=warehouses', label: 'Warehouses & Reorder', keywords: ['locations'] },
          { href: '/inventory?tab=transfers', label: 'Stock Transfers & Adjustments', keywords: ['move'] },
        ],
      },
      {
        href: '/manufacturing',
        label: 'Manufacturing',
        icon: Factory,
        anyOf: [
          'manufacturing.view',
          'manufacturing.bom.manage',
          'manufacturing.orders.create',
          'manufacturing.orders.manage',
          'manufacturing.materials.manage',
          'manufacturing.settings.manage',
        ],
        keywords: ['production', 'bom', 'work orders', 'costing', 'fifo', 'timber', 'furniture'],
        subItems: [
          { href: '/manufacturing?tab=planning', label: 'Planning & Schedule', keywords: ['kanban', 'gantt', 'branch order'] },
          { href: '/manufacturing', label: 'Work Orders & Production', keywords: ['wo'] },
          { href: '/manufacturing?tab=shopfloor', label: 'Shop Floor & Teams', keywords: ['qr', 'assignments', 'stages'] },
          { href: '/manufacturing?tab=qc', label: 'QC, Rework & Finished Goods', keywords: ['quality', 'dispatch'] },
          { href: '/manufacturing?tab=incentives', label: 'Targets & Incentives', keywords: ['slabs', 'daily earnings', 'payroll'] },
          { href: '/manufacturing?tab=boms', label: 'Bills of Materials (BOM)', keywords: ['recipe'] },
          { href: '/manufacturing?tab=materials', label: 'Materials & FIFO', keywords: ['timber', 'consolidation', 'conversion'] },
          { href: '/manufacturing?tab=transfers', label: 'Branch Transfers', keywords: ['finished goods'] },
          { href: '/manufacturing?tab=costing', label: 'Costing & Margin Analysis', keywords: ['margin'] },
          { href: '/manufacturing?tab=reports', label: 'Manufacturing Reports', keywords: ['excel', 'xlsx', 'analytics'] },
          { href: '/manufacturing?tab=settings', label: 'Manufacturing Settings', keywords: ['departments', 'stages', 'workflow'] },
        ],
      },
      {
        href: '/projects',
        label: 'Projects',
        icon: BadgeDollarSign,
        anyOf: ['projects.view', 'projects.manage', 'projects.tasks.manage', 'projects.timesheets.submit', 'ess.access'],
        keywords: ['tasks', 'timesheets', 'budgets'],
      },
    ],
  },
  {
    title: 'Finance & Analytics',
    items: [
      {
        href: '/finance',
        label: 'Finance & Accounting',
        icon: Landmark,
        anyOf: ['accounting.accounts.manage', 'accounting.journals.create', 'accounting.journals.post', 'accounting.invoices.manage', 'accounting.payments.manage', 'accounting.bank.manage', 'accounting.config.manage', 'accounting.reports.view'],
        keywords: ['gl', 'ledger', 'journals', 'trial balance', 'p&l', 'balance sheet', 'tax'],
        subItems: [
          { href: '/finance', label: 'Chart of Accounts & Fiscal', keywords: ['coa', 'gl'] },
          { href: '/finance?tab=journals', label: 'Journals & Posting Rules', keywords: ['journal entry'] },
          { href: '/finance?tab=subledger', label: 'AR/AP & Payments', keywords: ['subledger'] },
          { href: '/finance?tab=bank-tax', label: 'Bank Reconciliation & Tax', keywords: ['vat', 'reconcile'] },
          { href: '/finance?tab=statements', label: 'Financial Statements', keywords: ['trial balance', 'profit loss', 'balance sheet', 'cash flow'] },
        ],
      },
      {
        href: '/banking',
        label: 'Banking & Cheques',
        icon: Building2,
        anyOf: ['accounting.bank.manage'],
        keywords: ['cheques', 'pdc', 'cash deposits', 'card settlements', 'bank accounts'],
        subItems: [
          { href: '/banking', label: 'Company Bank Accounts', keywords: ['slips', 'cefts'] },
          { href: '/banking?tab=cash-deposits', label: 'Cash Deposits', keywords: ['cash'] },
          { href: '/banking?tab=cheque-deposits', label: 'Cheque Deposits (In)', keywords: ['received cheques', 'pdc'] },
          { href: '/banking?tab=cheque-payments', label: 'Cheque Payments (Out)', keywords: ['issued cheques', 'cheque books'] },
          { href: '/banking?tab=cards', label: 'Card Payments', keywords: ['pos cards'] },
          { href: '/banking?tab=ledger', label: 'Bank Transfers & Ledger', keywords: ['transfer'] },
        ],
      },
      {
        href: '/reports',
        label: 'Reports & Analytics',
        icon: BarChart3,
        anyOf: ['reports.view', 'reports.export', 'reports.schedules.manage'],
        keywords: ['kpi', 'analytics', 'csv', 'export', 'schedules'],
      },
    ],
  },
  {
    title: 'Human Resources',
    items: [
      { href: '/employees', label: 'Employees', icon: UserRound, anyOf: ['employees.view'], keywords: ['staff', 'directory', 'hr'] },
      { href: '/profile', label: 'My profile', icon: UserCog, anyOf: ['ess.access'], keywords: ['ess', 'self service'] },
      { href: '/attendance', label: 'Attendance', icon: Clock, anyOf: ['ess.access', 'attendance.view', 'attendance.manage'], keywords: ['shifts', 'check-in'] },
      { href: '/payroll', label: 'Payroll', icon: Banknote, anyOf: ['payroll.view', 'payroll.process', 'ess.access'], keywords: ['salary', 'payslip', 'epf', 'etf'] },
      { href: '/recruitment', label: 'Recruitment', icon: UserPlus, anyOf: ['recruitment.view', 'recruitment.manage', 'recruitment.interview'], keywords: ['hiring', 'candidates', 'vacancies'] },
      { href: '/performance', label: 'Performance', icon: Award, anyOf: ['performance.view', 'performance.manage', 'performance.participate', 'training.view', 'training.manage'], keywords: ['appraisals', 'goals', 'training'] },
      { href: '/leave', label: 'My leave', icon: Palmtree, anyOf: ['leave.apply'], keywords: ['time off', 'vacation'] },
      { href: '/leave/approvals', label: 'Approvals', icon: CheckSquare, keywords: ['inbox', 'pending'] },
      { href: '/leave/requests', label: 'Leave requests', icon: CalendarCheck, anyOf: ['leave.view'] },
      { href: '/leave/calendar', label: 'Team calendar', icon: CalendarRange, anyOf: ['leave.view'] },
      { href: '/leave/types', label: 'Leave types', icon: Layers },
      { href: '/leave/holidays', label: 'Holidays', icon: CalendarDays },
      { href: '/leave/adjustments', label: 'Leave adjustments', icon: SlidersHorizontal, anyOf: ['leave.manage'] },
    ],
  },
  {
    title: 'Organization',
    items: [
      { href: '/company', label: 'Company', icon: Building2, keywords: ['profile', 'currency', 'logo'] },
      { href: '/branches', label: 'Branches', icon: GitBranch, anyOf: ['branches.manage'], keywords: ['locations', 'outlets'] },
      { href: '/organization/departments', label: 'Departments', icon: Network, anyOf: ['employees.view'] },
      { href: '/organization/teams', label: 'Teams', icon: Users, anyOf: ['employees.view'] },
      { href: '/organization/designations', label: 'Designations', icon: Briefcase, anyOf: ['employees.view'] },
      { href: '/organization/job-grades', label: 'Job grades', icon: Medal, anyOf: ['employees.view'] },
    ],
  },
  {
    title: 'System & Security',
    items: [
      { href: '/users', label: 'Users', icon: Users, anyOf: ['users.view'], keywords: ['accounts', 'access'] },
      { href: '/roles', label: 'Roles & permissions', icon: KeyRound, anyOf: ['roles.view'], keywords: ['rbac', 'security'] },
      { href: '/audit', label: 'Audit log', icon: ShieldCheck, anyOf: ['audit.view'], keywords: ['history', 'compliance'] },
      { href: '/settings', label: 'Settings', icon: Settings, anyOf: ['settings.manage'], keywords: ['config', 'sequences', 'templates'] },
      { href: '/workflows', label: 'Workflows', icon: FileClock, anyOf: ['workflows.manage'], keywords: ['approval chains'] },
      { href: '/workflows/delegations', label: 'Delegations', icon: Handshake },
      { href: '/notifications', label: 'Notifications', icon: Bell, keywords: ['alerts', 'inbox'] },
    ],
  },
];

/** All planned ERP modules are now implemented and linked above. */
export const UNAVAILABLE: PlaceholderItem[] = [];

export function visibleGroups(can: (p: string) => boolean): NavGroup[] {
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.anyOf || i.anyOf.length === 0 || i.anyOf.some(can)),
  })).filter((g) => g.items.length > 0);
}

/** Labels for breadcrumb segments. */
export const SEGMENT_LABELS: Record<string, string> = {
  dashboard: 'Dashboard', employees: 'Employees', new: 'New', edit: 'Edit', organization: 'Organization', departments: 'Departments', teams: 'Teams',
  designations: 'Designations', 'job-grades': 'Job grades', branches: 'Branches', company: 'Company', leave: 'Leave', approvals: 'Approvals',
  requests: 'Requests', calendar: 'Team calendar', types: 'Leave types', holidays: 'Holidays', adjustments: 'Adjustments', users: 'Users',
  roles: 'Roles & permissions', audit: 'Audit log', settings: 'Settings', workflows: 'Workflows', delegations: 'Delegations',
  notifications: 'Notifications', profile: 'My profile',
  attendance: 'Attendance', payroll: 'Payroll', recruitment: 'Recruitment', performance: 'Performance',
  crm: 'CRM & Customers', 'sales-pos': 'Sales & POS', purchasing: 'Purchasing', inventory: 'Inventory', manufacturing: 'Manufacturing',
  finance: 'Finance & Accounting', banking: 'Banking & Cheques', projects: 'Projects', reports: 'Reports & Analytics',
};
