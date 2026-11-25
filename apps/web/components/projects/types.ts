'use client';

import { useQuery } from '@tanstack/react-query';
import { listOf } from '@/lib/api';
import type { EmployeeBrief } from '@/lib/types';

export const PROJECT_STATUSES = ['planning', 'active', 'on_hold', 'completed', 'cancelled'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_TRANSITIONS: Record<ProjectStatus, readonly ProjectStatus[]> = {
  planning: ['active', 'on_hold', 'cancelled'],
  active: ['on_hold', 'completed', 'cancelled'],
  on_hold: ['active', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const MEMBER_ROLES = ['lead', 'member'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const MILESTONE_STATUSES = ['pending', 'achieved'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'in_review', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const BUDGET_CATEGORIES = ['labour', 'materials', 'travel', 'subcontract', 'other'] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const EXPENSE_CATEGORIES = ['materials', 'travel', 'subcontract', 'other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const TIMESHEET_STATUSES = ['draft', 'submitted', 'approved', 'rejected', 'cancelled'] as const;
export type TimesheetStatus = (typeof TIMESHEET_STATUSES)[number];

export interface EmployeeSummary {
  id: string;
  employeeNo: string;
  fullName: string;
}

export interface ProjectProgress {
  totalTasks: number;
  activeTasks: number;
  doneTasks: number;
  cancelledTasks: number;
  progressPct: string;
}

export interface Project {
  id: string;
  projectNo: string;
  name: string;
  description: string | null;
  clientName: string | null;
  status: ProjectStatus;
  startDate: string | null;
  endDate: string | null;
  manager: EmployeeSummary | null;
  branch: { id: string; code: string; name: string } | null;
  isBillable: boolean;
  budgetHours: string | null;
  completedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail extends Project {
  progress: ProjectProgress;
  activeMembers: number;
  milestones: number;
}

export interface ProjectMember {
  id: string;
  projectId: string;
  employee: EmployeeSummary | null;
  role: MemberRole;
  allocationPct: string;
  isActive: boolean;
  joinedOn: string | null;
  version: number;
  costRate?: string | null;
}

export interface ProjectMilestone {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  dueDate: string | null;
  status: MilestoneStatus;
  achievedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTask {
  id: string;
  projectId: string;
  taskNo: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  milestone: { id: string; name: string; dueDate: string | null; status: MilestoneStatus } | null;
  assignee: EmployeeSummary | null;
  estimateHours: string | null;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskComment {
  id: string;
  taskId: string;
  authorId: string;
  body: string;
  createdAt: string;
}

export interface TimeEntry {
  id: string;
  project: { id: string; projectNo: string; name: string };
  task: { id: string; taskNo: string; title: string } | null;
  workDate: string | null;
  hours: string;
  isBillable: boolean;
  description: string | null;
  costRate?: string | null;
  costAmount?: string | null;
}

export interface Timesheet {
  id: string;
  timesheetNo: string;
  status: TimesheetStatus;
  employee: EmployeeSummary | null;
  periodStart: string | null;
  periodEnd: string | null;
  totalHours: string;
  workflowInstanceId: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  reversedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  entries: TimeEntry[];
}

export interface BudgetLinesResponse {
  projectId: string;
  totalBudget: string;
  lines: { id: string; category: BudgetCategory; amount: string; updatedAt: string }[];
}

export interface ProjectExpense {
  id: string;
  projectId: string;
  category: ExpenseCategory;
  expenseDate: string | null;
  description: string;
  amount: string;
  reference: string | null;
  status: 'recorded' | 'voided';
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
}

export interface ProjectCostRate {
  id: string;
  employee: EmployeeSummary | null;
  hourlyRate: string;
  effectiveFrom: string | null;
  createdAt: string;
}

export interface ProjectCostReport {
  project: {
    id: string;
    projectNo: string;
    name: string;
    status: ProjectStatus;
    isBillable: boolean;
  };
  budget: {
    total: string;
    actual: string;
    labourCost: string;
    expenseCost: string;
    variance: string;
    burnPct: string | null;
    byCategory: {
      category: BudgetCategory;
      budget: string;
      actual: string;
      variance: string;
      burnPct: string | null;
    }[];
  };
  hours: {
    budgetHours: string | null;
    loggedHours: string;
    billableHours: string;
    nonBillableHours: string;
    variance: string | null;
    burnPct: string | null;
  };
  progress: ProjectProgress;
}

export function useProjectsLookup(enabled = true) {
  return useQuery({
    queryKey: ['projects', 'lookup', 'projects'],
    enabled,
    queryFn: async () => (await listOf<Project>('/projects', { pageSize: 100, sort: 'name' })).items,
  });
}

export function useEmployeesLookup(enabled = true) {
  return useQuery({
    queryKey: ['projects', 'lookup', 'employees'],
    enabled,
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 100, status: 'active', sort: 'firstName' })).items,
  });
}
