import {
  Award, BadgeDollarSign, Banknote, BarChart3, Boxes, Building2, CalendarCheck, CalendarDays, CalendarRange, CheckSquare, Clock, Factory, FileClock,
  GitBranch, Handshake, KeyRound, LayoutDashboard, Landmark, Network, Palmtree, Settings, ShieldCheck, ShoppingCart, SlidersHorizontal,
  Bell, UserCog, UserPlus, UserRound, Users, Briefcase, Layers, Medal, Store, type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Visible when the user holds ANY of these. Empty or missing means every signed-in user. */
  anyOf?: string[];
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
  { title: 'Dashboard', items: [{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }] },
  {
    title: 'Organization',
    items: [
      { href: '/company', label: 'Company', icon: Building2 },
      { href: '/branches', label: 'Branches', icon: GitBranch, anyOf: ['branches.manage'] },
      { href: '/organization/departments', label: 'Departments', icon: Network, anyOf: ['employees.view'] },
      { href: '/organization/teams', label: 'Teams', icon: Users, anyOf: ['employees.view'] },
      { href: '/organization/designations', label: 'Designations', icon: Briefcase, anyOf: ['employees.view'] },
      { href: '/organization/job-grades', label: 'Job grades', icon: Medal, anyOf: ['employees.view'] },
    ],
  },
  {
    title: 'Human resources',
    items: [
      { href: '/employees', label: 'Employees', icon: UserRound, anyOf: ['employees.view'] },
      { href: '/profile', label: 'My profile', icon: UserCog, anyOf: ['ess.access'] },
      { href: '/attendance', label: 'Attendance', icon: Clock, anyOf: ['ess.access', 'attendance.view', 'attendance.manage'] },
      { href: '/payroll', label: 'Payroll', icon: Banknote, anyOf: ['payroll.view', 'payroll.process', 'ess.access'] },
      { href: '/recruitment', label: 'Recruitment', icon: UserPlus, anyOf: ['recruitment.view', 'recruitment.manage', 'recruitment.interview'] },
      { href: '/performance', label: 'Performance', icon: Award, anyOf: ['performance.view', 'performance.manage', 'performance.participate', 'training.view', 'training.manage'] },
      { href: '/leave', label: 'My leave', icon: Palmtree, anyOf: ['leave.apply'] },
      { href: '/leave/approvals', label: 'Approvals', icon: CheckSquare },
      { href: '/leave/requests', label: 'Leave requests', icon: CalendarCheck, anyOf: ['leave.view'] },
      { href: '/leave/calendar', label: 'Team calendar', icon: CalendarRange, anyOf: ['leave.view'] },
      { href: '/leave/types', label: 'Leave types', icon: Layers },
      { href: '/leave/holidays', label: 'Holidays', icon: CalendarDays },
      { href: '/leave/adjustments', label: 'Leave adjustments', icon: SlidersHorizontal, anyOf: ['leave.manage'] },
    ],
  },
  {
    title: 'Commercial',
    items: [
      { href: '/crm', label: 'CRM', icon: Handshake, anyOf: ['crm.leads.view', 'crm.customers.view', 'crm.opportunities.view', 'crm.support.view', 'crm.campaigns.view', 'crm.dashboard.view'] },
      { href: '/sales-pos', label: 'Sales & POS', icon: Store, anyOf: ['sales.view', 'sales.quotes.manage', 'sales.orders.manage', 'sales.invoices.manage', 'pos.sales.create', 'pos.shifts.manage', 'pos.config.manage'] },
    ],
  },
  {
    title: 'Operations',
    items: [
      { href: '/purchasing', label: 'Purchasing', icon: ShoppingCart, anyOf: ['procurement.view', 'procurement.suppliers.manage', 'procurement.requisitions.create', 'procurement.po.manage', 'procurement.grn.manage', 'procurement.invoices.manage'] },
      { href: '/inventory', label: 'Inventory', icon: Boxes, anyOf: ['inventory.view', 'inventory.products.manage', 'inventory.warehouses.manage', 'inventory.transfer', 'inventory.adjust'] },
      { href: '/manufacturing', label: 'Manufacturing', icon: Factory, anyOf: ['manufacturing.view', 'manufacturing.bom.manage', 'manufacturing.orders.manage'] },
      { href: '/projects', label: 'Projects', icon: BadgeDollarSign, anyOf: ['projects.view', 'projects.manage', 'projects.tasks.manage', 'projects.timesheets.submit', 'ess.access'] },
    ],
  },
  {
    title: 'Finance & analytics',
    items: [
      { href: '/finance', label: 'Finance', icon: Landmark, anyOf: ['accounting.accounts.manage', 'accounting.journals.create', 'accounting.journals.post', 'accounting.invoices.manage', 'accounting.payments.manage', 'accounting.bank.manage', 'accounting.config.manage', 'accounting.reports.view'] },
      { href: '/banking', label: 'Banking', icon: Building2, anyOf: ['accounting.bank.manage'] },
      { href: '/reports', label: 'Reports', icon: BarChart3, anyOf: ['reports.view', 'reports.export', 'reports.schedules.manage'] },
    ],
  },
  {
    title: 'System',
    items: [
      { href: '/users', label: 'Users', icon: Users, anyOf: ['users.view'] },
      { href: '/roles', label: 'Roles & permissions', icon: KeyRound, anyOf: ['roles.view'] },
      { href: '/audit', label: 'Audit log', icon: ShieldCheck, anyOf: ['audit.view'] },
      { href: '/settings', label: 'Settings', icon: Settings, anyOf: ['settings.manage'] },
      { href: '/workflows', label: 'Workflows', icon: FileClock, anyOf: ['workflows.manage'] },
      { href: '/workflows/delegations', label: 'Delegations', icon: Handshake },
      { href: '/notifications', label: 'Notifications', icon: Bell },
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
  crm: 'CRM', 'sales-pos': 'Sales & POS', purchasing: 'Purchasing', inventory: 'Inventory', manufacturing: 'Manufacturing',
  finance: 'Finance', banking: 'Banking', projects: 'Projects', reports: 'Reports',
};
