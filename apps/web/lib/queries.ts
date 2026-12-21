'use client';

import { useQuery } from '@tanstack/react-query';
import { api, listOf } from '@/lib/api';
import type { Branch, Department, Designation, EmployeeBrief, JobGrade, LeaveType, Team } from '@/lib/types';

/** Lookup lists for dropdowns (first 100 active rows; the API caps pageSize at 100). */
const LOOKUP = { pageSize: 100, isActive: 'true' } as const;
const LOOKUP_STALE_MS = 5 * 60_000;

export const useDepartments = (enabled = true) =>
  useQuery({ queryKey: ['lookup', 'departments'], enabled, staleTime: LOOKUP_STALE_MS, queryFn: async () => (await listOf<Department>('/departments', { ...LOOKUP, sort: 'name' })).items });
export const useTeams = (departmentId?: string) =>
  useQuery({ queryKey: ['lookup', 'teams', departmentId ?? ''], staleTime: LOOKUP_STALE_MS, queryFn: async () => (await listOf<Team>('/teams', { ...LOOKUP, departmentId, sort: 'name' })).items });
export const useDesignations = () =>
  useQuery({ queryKey: ['lookup', 'designations'], staleTime: LOOKUP_STALE_MS, queryFn: async () => (await listOf<Designation>('/designations', { ...LOOKUP, sort: 'name' })).items });
export const useJobGrades = () =>
  useQuery({ queryKey: ['lookup', 'job-grades'], staleTime: LOOKUP_STALE_MS, queryFn: async () => (await listOf<JobGrade>('/job-grades', { ...LOOKUP, sort: 'level' })).items });
/** Branch listing needs branches.manage; users without it get an empty list and the forms degrade gracefully. */
export const useBranches = (enabled = true) =>
  useQuery({ queryKey: ['lookup', 'branches'], enabled, staleTime: LOOKUP_STALE_MS, queryFn: async () => (await listOf<Branch>('/branches', { pageSize: 100, isActive: 'true' })).items });

/**
 * Branch choices for people without branch management access: the API has no lookup endpoint for them, so we offer
 * the branches that employees they can see already belong to.
 */
export const useBranchChoices = (canManage: boolean) => {
  const managed = useBranches(canManage);
  const seen = useQuery({
    queryKey: ['lookup', 'branches-from-employees'],
    enabled: !canManage,
    queryFn: async () => {
      const { items } = await listOf<EmployeeBrief>('/employees', { pageSize: 100, sort: 'employeeNo' });
      const map = new Map<string, { id: string; name: string }>();
      for (const e of items) map.set(e.branch.id, { id: e.branch.id, name: e.branch.name });
      return [...map.values()];
    },
  });
  return canManage ? { data: managed.data?.map((b) => ({ id: b.id, name: b.name })) } : { data: seen.data };
};
export const useLeaveTypes = () =>
  useQuery({ queryKey: ['lookup', 'leave-types'], staleTime: LOOKUP_STALE_MS, queryFn: async () => (await api.get<LeaveType[]>('/leave-types')).data });
export const useEmployeeSearch = (q: string, enabled = true) =>
  useQuery({
    queryKey: ['lookup', 'employees', q],
    enabled,
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 20, q: q || undefined, status: 'active', sort: 'firstName' })).items,
  });

/** Every mutation that changes these must invalidate the lookups. */
export const LOOKUP_KEY = ['lookup'] as const;
