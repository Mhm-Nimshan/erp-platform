'use client';

import { Suspense } from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { RequestsTable, useLeaveRequests } from '@/components/leave/requests-table';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { useLeaveTypes } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { useUrlTable } from '@/lib/use-table-query';
import { humanize } from '@/lib/utils';

function HrRequests() {
  const { can } = useSession();
  const t = useUrlTable(['status', 'leaveTypeId', 'from', 'to'] as const, { sort: '-startDate' });
  const types = useLeaveTypes();
  const result = useLeaveRequests(t.apiParams);
  return (
    <Card>
      <div className="flex flex-col gap-2 border-b border-border p-3 lg:flex-row lg:items-end">
        <Select aria-label="Filter by status" className="lg:w-36" value={t.filters.status} onChange={(e) => t.setFilter('status', e.target.value)}>
          <option value="">All statuses</option>
          {['pending', 'approved', 'rejected', 'cancelled'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
        </Select>
        <Select aria-label="Filter by leave type" className="lg:w-44" value={t.filters.leaveTypeId} onChange={(e) => t.setFilter('leaveTypeId', e.target.value)}>
          <option value="">All leave types</option>
          {types.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
        <label className="flex items-center gap-1.5 text-sm">From <Input type="date" className="w-40" value={t.filters.from} onChange={(e) => t.setFilter('from', e.target.value)} /></label>
        <label className="flex items-center gap-1.5 text-sm">To <Input type="date" className="w-40" value={t.filters.to} onChange={(e) => t.setFilter('to', e.target.value)} /></label>
      </div>
      <RequestsTable query={t.query} onQueryChange={t.setQuery} result={result} showEmployee canCancel={() => can('leave.manage')} />
    </Card>
  );
}

export default function LeaveRequestsPage() {
  return (
    <RequirePermission anyOf={['leave.view']}>
      <PageHeader title="Leave requests" description="Everyone's requests within your branch scope. HR with leave management access can cancel on behalf of an employee." />
      <Suspense>
        <HrRequests />
      </Suspense>
    </RequirePermission>
  );
}
