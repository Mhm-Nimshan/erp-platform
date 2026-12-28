'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { DataTable, type Column } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { apiRequest, type PageMeta } from '@/lib/api';
import { useBranches, useDepartments, useDesignations } from '@/lib/queries';
import { useSession } from '@/lib/session';
import type { EmployeeBrief } from '@/lib/types';
import { useUrlTable } from '@/lib/use-table-query';
import { formatDate, humanize } from '@/lib/utils';
import { EMPLOYMENT_TYPES } from '@/components/employees/employee-form';

const FILTERS = ['status', 'employmentType', 'departmentId', 'designationId', 'branchId'] as const;

function EmployeesList() {
  const { can } = useSession();
  const t = useUrlTable(FILTERS, { sort: 'employeeNo' });
  const departments = useDepartments();
  const designations = useDesignations();
  const branches = useBranches(can('branches.manage'));
  const list = useQuery({
    queryKey: ['employees', t.apiParams],
    queryFn: () => apiRequest<EmployeeBrief[], PageMeta>('/employees', { query: t.apiParams as Record<string, string | number> }),
    placeholderData: (prev) => prev,
  });

  const columns: Column<EmployeeBrief>[] = [
    { key: 'no', header: 'No.', sortKey: 'employeeNo', cell: (e) => <span className="font-mono text-xs">{e.employeeNo}</span> },
    { key: 'name', header: 'Name', sortKey: 'firstName', cell: (e) => <Link className="font-medium text-primary hover:underline" href={`/employees/${e.id}`}>{e.fullName}</Link> },
    { key: 'dept', header: 'Department', cell: (e) => e.department.name },
    { key: 'desig', header: 'Designation', cell: (e) => e.designation.name },
    { key: 'branch', header: 'Branch', cell: (e) => e.branch.name },
    { key: 'type', header: 'Type', cell: (e) => humanize(e.employmentType) },
    { key: 'hire', header: 'Hired', sortKey: 'hireDate', cell: (e) => formatDate(e.hireDate) },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (e) => <StatusBadge status={e.status} /> },
  ];

  return (
    <Card>
      <div className="flex flex-col gap-2 border-b border-border p-3 lg:flex-row lg:flex-wrap lg:items-center">
        <SearchBox value={t.q} onChange={t.setQ} label="Search employees" placeholder="Search name, number or email" />
        <Select aria-label="Filter by status" className="lg:w-36" value={t.filters.status} onChange={(e) => t.setFilter('status', e.target.value)}>
          <option value="">All statuses</option>
          {['active', 'suspended', 'resigned', 'terminated'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </Select>
        <Select aria-label="Filter by employment type" className="lg:w-40" value={t.filters.employmentType} onChange={(e) => t.setFilter('employmentType', e.target.value)}>
          <option value="">All types</option>
          {EMPLOYMENT_TYPES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </Select>
        <Select aria-label="Filter by department" className="lg:w-44" value={t.filters.departmentId} onChange={(e) => t.setFilter('departmentId', e.target.value)}>
          <option value="">All departments</option>
          {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
        <Select aria-label="Filter by designation" className="lg:w-44" value={t.filters.designationId} onChange={(e) => t.setFilter('designationId', e.target.value)}>
          <option value="">All designations</option>
          {designations.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
        {can('branches.manage') ? (
          <Select aria-label="Filter by branch" className="lg:w-40" value={t.filters.branchId} onChange={(e) => t.setFilter('branchId', e.target.value)}>
            <option value="">All branches</option>
            {branches.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        ) : null}
      </div>
      <DataTable
        caption="Employees"
        columns={columns}
        rows={list.data?.data}
        meta={list.data?.meta}
        query={t.query}
        onQueryChange={t.setQuery}
        loading={list.isFetching}
        error={list.error}
        onRetry={() => void list.refetch()}
        rowKey={(e) => e.id}
        exportFilename="employees"
        emptyTitle="No employees match"
        emptyDescription="Try clearing a filter or searching for something else."
      />
    </Card>
  );
}

export default function EmployeesPage() {
  const { can } = useSession();
  return (
    <RequirePermission anyOf={['employees.view']}>
      <PageHeader
        title="Employees"
        description="Everyone on the payroll of the active company."
        actions={can('employees.create') ? <Link href="/employees/new" className={buttonVariants()}><Plus className="h-4 w-4" aria-hidden="true" /> New employee</Link> : null}
      />
      <Suspense>
        <EmployeesList />
      </Suspense>
    </RequirePermission>
  );
}
