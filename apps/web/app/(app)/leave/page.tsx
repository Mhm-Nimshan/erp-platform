'use client';

import { useQuery } from '@tanstack/react-query';
import { Suspense } from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { ApplyForm } from '@/components/leave/apply-form';
import { RequestsTable, useLeaveRequests } from '@/components/leave/requests-table';
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { ErrorState } from '@/components/ui/states';
import { Select } from '@/components/ui/input';
import { ApiError, api } from '@/lib/api';
import type { LeaveBalances } from '@/lib/types';
import { useUrlTable } from '@/lib/use-table-query';
import { formatDecimal } from '@/lib/utils';

function MyLeave() {
  const t = useUrlTable(['year'] as const, { sort: '-startDate' });
  const year = Number(t.filters.year) || new Date().getFullYear();
  const balances = useQuery({
    queryKey: ['leave', 'balances', year],
    queryFn: async () => (await api.get<LeaveBalances>('/leave/balances', { year })).data,
  });
  const employeeId = balances.data?.employeeId;
  const requests = useLeaveRequests({ page: t.query.page, pageSize: t.query.pageSize, sort: t.query.sort, employeeId }, !!employeeId);
  const noRecord = balances.error instanceof ApiError && balances.error.code === 'NO_EMPLOYEE_RECORD';
  const years = [year - 1, year, year + 1];

  return (
    <>
      <PageHeader
        title="My leave"
        description="Your balances, a new request and your history."
        actions={
          <Select aria-label="Balance year" className="w-28" value={year} onChange={(e) => t.setFilter('year', e.target.value)}>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Select>
        }
      />
      {noRecord ? (
        <Card><CardContent><p className="text-sm">Your login is not linked to an employee record, so leave cannot be requested for you. Ask HR to link it.</p></CardContent></Card>
      ) : (
        <div className="space-y-5">
          <section aria-label="Balances">
            {balances.isPending ? <Skeleton className="h-28 w-full" /> : null}
            {balances.isError ? <ErrorState error={balances.error} onRetry={() => void balances.refetch()} /> : null}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {balances.data?.balances.map((b) => (
                <Card key={b.leaveTypeId}>
                  <CardContent>
                    <p className="text-sm font-medium">{b.name}</p>
                    {b.limited ? (
                      <>
                        <p className="mt-1 text-3xl font-semibold tabular-nums">{formatDecimal(b.available)}<span className="ml-1 text-sm font-normal text-muted-foreground">days available</span></p>
                        <p className="mt-1 text-xs text-muted-foreground">Entitled {formatDecimal(b.entitled)} | Used {formatDecimal(b.used)} | Pending {formatDecimal(b.pending)}</p>
                      </>
                    ) : (
                      <p className="mt-1 text-sm text-muted-foreground">No limit. Used {formatDecimal(b.used)} day(s) in {year}.</p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
          <ApplyForm />
          <Card>
            <CardHeader><CardTitle>My requests</CardTitle></CardHeader>
            <RequestsTable query={t.query} onQueryChange={t.setQuery} result={requests} canCancel={() => true} />
          </Card>
        </div>
      )}
    </>
  );
}

export default function MyLeavePage() {
  return (
    <RequirePermission anyOf={['leave.apply']}>
      <Suspense>
        <MyLeave />
      </Suspense>
    </RequirePermission>
  );
}
