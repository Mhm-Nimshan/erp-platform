'use client';

import { useQuery } from '@tanstack/react-query';
import { api, listOf } from '@/lib/api';
import type { Branch, Department, Designation, EmployeeBrief, JobGrade, LeaveType, Team } from '@/lib/types';

/** Lookup lists for dropdowns (first 100 active rows; the API caps pageSize at 100). */
const LOOKUP = { pageSize: 100, isActive: 'true' } as const;

export const useDepartments = (enabled = true) =>
  useQuery({ queryKey: ['lookup', 'departments'], enabled, queryFn: async () => (await listOf<Department>('/departments', { ...LOOKUP, sort: 'name' })).items });
export const useTeams = (departmentId?: string) =>
  useQuery({ queryKey: ['lookup', 'teams', departmentId ?? ''], queryFn: async () => (await listOf<Team>('/teams', { ...LOOKUP, departmentId, sort: 'name' })).items });
export const useDesignations = () =>
  useQuery({ queryKey: ['lookup', 'designations'], queryFn: async () => (await listOf<Designation>('/designations', { ...LOOKUP, sort: 'name' })).items });
export const useJobGrades = () =>
  useQuery({ queryKey: ['lookup', 'job-grades'], queryFn: async () => (await listOf<JobGrade>('/job-grades', { ...LOOKUP, sort: 'level' })).items });
/** Branch listing needs branches.manage; users without it get an empty list and the forms degrade gracefully. */
export const useBranches = (enabled = true) =>
  useQuery({ queryKey: ['lookup', 'branches'], enabled, queryFn: async () => (await listOf<Branch>('/branches', { pageSize: 100, isActive: 'true' })).items });
export const useLeaveTypes = () =>
  useQuery({ queryKey: ['lookup', 'leave-types'], queryFn: async () => (await api.get<LeaveType[]>('/leave-types')).data });
export const useEmployeeSearch = (q: string, enabled = true) =>
  useQuery({
    queryKey: ['lookup', 'employees', q],
    enabled,
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 20, q: q || undefined, status: 'active', sort: 'firstName' })).items,
  });

/** Every mutation that changes these must invalidate the lookups. */
export const LOOKUP_KEY = ['lookup'] as const;
