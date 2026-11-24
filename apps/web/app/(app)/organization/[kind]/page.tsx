'use client';

import { useQuery } from '@tanstack/react-query';
import { notFound, useParams } from 'next/navigation';
import { z } from 'zod';
import { CrudPage, activeBadge, editButton, type CrudConfig } from '@/components/org/crud';
import { RequirePermission } from '@/components/layout/page';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { useDepartments, useJobGrades } from '@/lib/queries';
import type { Department, DepartmentNode, Designation, JobGrade, Team } from '@/lib/types';

const CODE = z.string().regex(/^[A-Z0-9_-]{1,20}$/, 'Use 1-20 upper-case letters, digits, "-" or "_"');
const blank = <T,>(v: T | null | undefined) => (v === null || v === undefined ? '' : String(v));

const departmentConfig: CrudConfig<Department> = {
  title: 'Departments', singular: 'Department', path: '/departments', queryKey: 'departments', sort: 'name',
  description: 'The organisation structure. Departments can nest up to 10 levels; a department cannot be deactivated while it still has active employees.',
  schema: z.object({ code: CODE.or(z.literal('')), name: z.string().trim().min(1, 'Name is required').max(100), parentId: z.string(), headEmployeeId: z.string() }) as never,
  fields: () => [
    { name: 'code', label: 'Code', type: 'text', required: true, createOnly: true, hint: 'Upper-case letters, digits, - or _. Cannot be changed later.' },
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'parentId', label: 'Parent department', type: 'select', emptyLabel: 'None (top level)' },
    { name: 'headEmployeeId', label: 'Department head', type: 'employee' },
  ],
  defaults: (r) => ({ code: '', name: r?.name ?? '', parentId: blank(r?.parentId), headEmployeeId: blank(r?.headEmployeeId) }),
  toBody: (v, row) => (row
    ? { name: v.name, parentId: v.parentId || null, headEmployeeId: v.headEmployeeId || null }
    : { code: v.code, name: v.name, ...(v.parentId ? { parentId: v.parentId } : {}), ...(v.headEmployeeId ? { headEmployeeId: v.headEmployeeId } : {}) }),
  columns: (onEdit, canManage) => [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'name', header: 'Name', sortKey: 'name', cell: (r) => r.name },
    { key: 'active', header: 'Status', cell: (r) => activeBadge(r.isActive) },
    ...(canManage ? [{ key: 'edit', header: '', cell: (r: Department) => editButton(r, r.name, onEdit), className: 'w-12' }] : []),
  ],
};

const teamConfig: CrudConfig<Team> = {
  title: 'Teams', singular: 'Team', path: '/teams', queryKey: 'teams', sort: 'name',
  description: 'Teams belong to a department. An employee\'s team must be in their department.',
  schema: z.object({ departmentId: z.string().min(1, 'Choose a department'), name: z.string().trim().min(1, 'Name is required').max(100), leadEmployeeId: z.string() }) as never,
  fields: () => [
    { name: 'departmentId', label: 'Department', type: 'select', required: true, createOnly: true, emptyLabel: 'Select a department' },
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'leadEmployeeId', label: 'Team lead', type: 'employee' },
  ],
  defaults: (r) => ({ departmentId: r?.departmentId ?? '', name: r?.name ?? '', leadEmployeeId: blank(r?.leadEmployeeId) }),
  toBody: (v, row) => (row
    ? { name: v.name, leadEmployeeId: v.leadEmployeeId || null }
    : { departmentId: v.departmentId, name: v.name, ...(v.leadEmployeeId ? { leadEmployeeId: v.leadEmployeeId } : {}) }),
  columns: (onEdit, canManage) => [
    { key: 'name', header: 'Name', sortKey: 'name', cell: (r) => r.name },
    { key: 'active', header: 'Status', cell: (r) => activeBadge(r.isActive) },
    ...(canManage ? [{ key: 'edit', header: '', cell: (r: Team) => editButton(r, r.name, onEdit), className: 'w-12' }] : []),
  ],
};

const designationConfig: CrudConfig<Designation> = {
  title: 'Designations', singular: 'Designation', path: '/designations', queryKey: 'designations', sort: 'name',
  description: 'Job titles, optionally linked to a job grade.',
  schema: z.object({ code: CODE.or(z.literal('')), name: z.string().trim().min(1, 'Name is required').max(100), jobGradeId: z.string() }) as never,
  fields: () => [
    { name: 'code', label: 'Code', type: 'text', required: true, createOnly: true },
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'jobGradeId', label: 'Job grade', type: 'select', emptyLabel: 'None' },
  ],
  defaults: (r) => ({ code: '', name: r?.name ?? '', jobGradeId: r?.jobGrade?.id ?? '' }),
  toBody: (v, row) => (row ? { name: v.name, jobGradeId: v.jobGradeId || null } : { code: v.code, name: v.name, ...(v.jobGradeId ? { jobGradeId: v.jobGradeId } : {}) }),
  columns: (onEdit, canManage) => [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'name', header: 'Name', sortKey: 'name', cell: (r) => r.name },
    { key: 'grade', header: 'Grade', cell: (r) => (r.jobGrade ? `${r.jobGrade.code} (level ${r.jobGrade.level})` : '-') },
    { key: 'active', header: 'Status', cell: (r) => activeBadge(r.isActive) },
    ...(canManage ? [{ key: 'edit', header: '', cell: (r: Designation) => editButton(r, r.name, onEdit), className: 'w-12' }] : []),
  ],
};

const gradeConfig: CrudConfig<JobGrade> = {
  title: 'Job grades', singular: 'Job grade', path: '/job-grades', queryKey: 'job-grades', sort: 'level',
  description: 'Seniority levels used by designations. A higher level number means a more senior grade.',
  schema: z.object({
    code: CODE.or(z.literal('')), name: z.string().trim().min(1, 'Name is required').max(80),
    level: z.string().regex(/^\d+$/, 'Enter a whole number').refine((v) => Number(v) >= 1 && Number(v) <= 99, 'Level must be 1-99'),
  }) as never,
  fields: () => [
    { name: 'code', label: 'Code', type: 'text', required: true, createOnly: true },
    { name: 'name', label: 'Name', type: 'text', required: true },
    { name: 'level', label: 'Level (1-99)', type: 'number', required: true },
  ],
  defaults: (r) => ({ code: '', name: r?.name ?? '', level: blank(r?.level) }),
  toBody: (v, row) => (row ? { name: v.name, level: Number(v.level) } : { code: v.code, name: v.name, level: Number(v.level) }),
  columns: (onEdit, canManage) => [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'name', header: 'Name', sortKey: 'name', cell: (r) => r.name },
    { key: 'level', header: 'Level', sortKey: 'level', cell: (r) => r.level },
    { key: 'active', header: 'Status', cell: (r) => activeBadge(r.isActive) },
    ...(canManage ? [{ key: 'edit', header: '', cell: (r: JobGrade) => editButton(r, r.name, onEdit), className: 'w-12' }] : []),
  ],
};

function Tree({ nodes }: { nodes: DepartmentNode[] }) {
  return (
    <ul className="ml-4 space-y-1 border-l border-border pl-3 first:ml-0 first:border-0 first:pl-0">
      {nodes.map((n) => (
        <li key={n.id}>
          <span className="text-sm"><span className="font-mono text-xs text-muted-foreground">{n.code}</span> {n.name}</span>
          {n.children.length > 0 ? <Tree nodes={n.children} /> : null}
        </li>
      ))}
    </ul>
  );
}

function DepartmentTree() {
  const q = useQuery({ queryKey: ['departments', 'tree'], queryFn: async () => (await api.get<DepartmentNode[]>('/departments/tree')).data });
  return (
    <Card className="mb-4">
      <CardHeader><CardTitle>Structure</CardTitle></CardHeader>
      <CardContent>
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
        {q.data?.length === 0 ? <p className="text-sm text-muted-foreground">No departments yet.</p> : null}
        {q.data ? <Tree nodes={q.data} /> : null}
      </CardContent>
    </Card>
  );
}

/** Option lists are injected here so the config objects stay static. */
function useWithOptions<T extends { id: string; version: number; isActive: boolean }>(config: CrudConfig<T>, kind: string): CrudConfig<T> {
  const departments = useDepartments();
  const grades = useJobGrades();
  const deptOptions = (departments.data ?? []).map((d) => ({ value: d.id, label: d.name }));
  const gradeOptions = (grades.data ?? []).map((g) => ({ value: g.id, label: `${g.name} (level ${g.level})` }));
  return {
    ...config,
    fields: (ctx) => config.fields(ctx).map((f) => {
      if (f.name === 'parentId') return { ...f, options: deptOptions.filter((o) => o.value !== (ctx.editing as { id?: string } | null)?.id) };
      if (f.name === 'departmentId' && kind === 'teams') return { ...f, options: deptOptions };
      if (f.name === 'jobGradeId') return { ...f, options: gradeOptions };
      return f;
    }),
  };
}

export default function OrganizationPage() {
  const { kind } = useParams<{ kind: string }>();
  const dep = useWithOptions(departmentConfig, 'departments');
  const team = useWithOptions(teamConfig, 'teams');
  const des = useWithOptions(designationConfig, 'designations');
  const grade = useWithOptions(gradeConfig, 'job-grades');
  return (
    <RequirePermission anyOf={['employees.view']}>
      {kind === 'departments' ? <CrudPage config={dep} extra={<DepartmentTree />} /> : null}
      {kind === 'teams' ? <CrudPage config={team} /> : null}
      {kind === 'designations' ? <CrudPage config={des} /> : null}
      {kind === 'job-grades' ? <CrudPage config={grade} /> : null}
      {!['departments', 'teams', 'designations', 'job-grades'].includes(kind) ? notFound() : null}
    </RequirePermission>
  );
}
