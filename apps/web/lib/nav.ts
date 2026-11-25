import {
  BadgeDollarSign, Banknote, Boxes, Building2, CalendarCheck, CalendarDays, CalendarRange, CheckSquare, Clock, FileClock,
  GitBranch, Handshake, KeyRound, LayoutDashboard, Landmark, Network, Palmtree, Settings, ShieldCheck, ShoppingCart, SlidersHorizontal,
  Bell, UserCog, UserRound, Users, Briefcase, Layers, Medal, Store, Wallet, type LucideIcon,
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

/** Modules that are planned but not built yet. They are shown, clearly marked, and never link anywhere. */
export const UNAVAILABLE: PlaceholderItem[] = [
  { label: 'Attendance', icon: Clock },
  { label: 'Payroll', icon: Banknote },
  { label: 'CRM', icon: Handshake },
  { label: 'Sales & POS', icon: Store },
  { label: 'Purchasing', icon: ShoppingCart },
  { label: 'Inventory', icon: Boxes },
  { label: 'Finance', icon: Landmark },
  { label: 'Projects', icon: BadgeDollarSign },
  { label: 'Reports', icon: Wallet },
];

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
};
