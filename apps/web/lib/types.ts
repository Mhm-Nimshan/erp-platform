/** Response shapes of the existing API (see docs/modules/*.md and apps/api controllers). */

export interface Company {
  id: string;
  name: string;
}
export interface Profile {
  user: { id: string; email: string; fullName: string; mfaEnabled: boolean };
  companies: Company[];
  activeCompanyId: string;
  permissions: string[];
  /** null / empty means unrestricted by branch; otherwise the branches the user may work in. */
  branchIds: string[] | null;
}

export interface Ref {
  id: string;
  code?: string;
  name: string;
}
export interface EmployeeBrief {
  id: string;
  employeeNo: string;
  firstName: string;
  lastName: string;
  fullName: string;
  workEmail: string | null;
  phone: string | null;
  status: 'active' | 'suspended' | 'resigned' | 'terminated';
  employmentType: string;
  hireDate: string;
  department: Ref;
  team: Ref | null;
  designation: Ref;
  branch: Ref;
  manager: { id: string; employeeNo: string; fullName: string } | null;
}
export interface Address {
  type: 'permanent' | 'current';
  line1: string;
  line2: string | null;
  city: string;
  district: string | null;
  postalCode: string | null;
  country: string | null;
}
export interface EmergencyContact {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  email: string | null;
}
export interface EmployeeDetail extends EmployeeBrief {
  preferredName: string | null;
  dateOfBirth: string;
  gender: string | null;
  maritalStatus: string | null;
  nationalIdMasked: string | null;
  nationalId?: string;
  personalEmail: string | null;
  confirmationDate: string | null;
  terminationDate: string | null;
  terminationReason: string | null;
  hasLogin: boolean;
  version: number;
  createdAt: string;
  addresses: Address[];
  emergencyContacts: EmergencyContact[];
}
export interface HistoryEntry {
  effectiveDate: string;
  changeType: string;
  before: unknown;
  after: unknown;
  changedBy: string | null;
  recordedAt: string;
}
export interface JobGrade {
  id: string;
  code: string;
  name: string;
  level: number;
  isActive: boolean;
  version: number;
}
export interface Designation {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  version: number;
  jobGrade: { id: string; code: string; level: number } | null;
}
export interface Department {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  headEmployeeId: string | null;
  isActive: boolean;
  version: number;
}
export interface DepartmentNode extends Department {
  children: DepartmentNode[];
}
export interface Team {
  id: string;
  departmentId: string;
  name: string;
  leadEmployeeId: string | null;
  isActive: boolean;
  version: number;
}
export interface Branch {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface CompanyDetail {
  id: string;
  name: string;
  baseCurrency: string;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}
export interface UserRow {
  id: string;
  email: string;
  fullName: string;
  status: string;
  mfaEnabled: boolean;
  version: number;
  createdAt: string;
  roles: { assignmentId: string; roleId: string; roleName: string; branchId: string | null }[];
  /** Number of individual permission exceptions in this company. */
  customPermissions: number;
}
export interface UserPermissions {
  userId: string;
  version: number;
  rolePermissionKeys: string[];
  grant: string[];
  deny: string[];
}
export interface Role {
  id: string;
  name: string;
  isSystem: boolean;
  isCustomized: boolean;
  isLocked: boolean;
  companyId: string | null;
  permissionKeys: string[];
}
export interface Permission {
  key: string;
  description: string;
}

export interface LeaveType {
  id: string;
  code: string;
  name: string;
  isPaid: boolean;
  annualDays: string;
  accrualMethod: 'upfront' | 'monthly';
  carryForwardMax: string;
  allowHalfDay: boolean;
  maxConsecutiveDays: number | null;
  requiresApproval: boolean;
  isActive: boolean;
  version: number;
}
export interface Holiday {
  id: string;
  date: string;
  name: string;
  kind: 'public' | 'company';
}
export interface LeaveBalance {
  leaveTypeId: string;
  code: string;
  name: string;
  limited: boolean;
  entitled: string;
  used: string;
  pending: string;
  balance: string | null;
  available: string | null;
}
export interface LeaveBalances {
  employeeId: string;
  year: number;
  balances: LeaveBalance[];
}
export interface LeaveRequest {
  id: string;
  requestNo: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  employee: { id: string; employeeNo: string; fullName: string };
  leaveType: { id: string; code: string; name: string };
  startDate: string;
  endDate: string;
  halfDay: 'morning' | 'afternoon' | null;
  days: string;
  reason: string | null;
  workflowInstanceId: string | null;
  decidedAt: string | null;
  cancelledAt: string | null;
  version: number;
  createdAt: string;
}
export interface CalendarEntry {
  requestNo: string;
  employee: { id: string; fullName: string };
  leaveType: string;
  startDate: string;
  endDate: string;
  halfDay: string | null;
  days: string;
}

export interface WorkflowStep {
  order: number;
  name: string;
  approverType: 'user' | 'role' | 'manager';
  approverId: string | null;
  condition: unknown;
  slaHours: number | null;
  escalateToUserId: string | null;
  allowSelfApproval: boolean;
}
export interface WorkflowDefinition {
  id: string;
  entityType: string;
  name: string;
  version: number;
  isActive: boolean;
  createdAt: string;
  steps: WorkflowStep[];
}
export interface WorkflowBrief {
  id: string;
  entityType: string;
  entityId: string;
  label: string;
  requesterId: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  round: number;
  definition: { id: string; name: string; version: number };
  currentStep: { order: number; name: string } | null;
  context: unknown;
  submittedAt: string;
  completedAt: string | null;
  version: number;
}
export interface InboxItem extends WorkflowBrief {
  taskId: string;
  since: string;
  source: string;
}
export interface Delegation {
  id: string;
  toUserId: string;
  validFrom: string;
  validTo: string;
}

export interface AuditEntry {
  id: string;
  seq: number;
  userId: string | null;
  module: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  correlationId: string | null;
  hash: string;
  createdAt: string;
}
export interface Setting {
  key: string;
  value: unknown;
  default: unknown;
  customized: boolean;
  description: string;
}
export interface SequenceRow {
  key: string;
  description: string;
  prefix: string;
  padding: number;
  resetPeriod: 'never' | 'yearly';
  customized: boolean;
  issued: number;
  next: string;
}
export interface NotificationTemplate {
  type: string;
  customized: boolean;
  title: string;
  body: string;
  emailSubject: string | null;
}
export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  data: unknown;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}
export interface NotificationPreferences {
  knownTypes: string[];
  preferences: { type: string; channel: 'in_app' | 'email'; enabled: boolean }[];
}
export interface DocumentRow {
  id: string;
  ownerType: string;
  ownerId: string;
  filename: string;
  mime: string;
  size: number;
  sha256: string;
  uploadedBy: string | null;
  createdAt: string;
}
