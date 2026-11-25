'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import * as React from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader } from '@/components/layout/page';
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { api, apiRequest, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { CalendarEntry, InboxItem } from '@/lib/types';
import { humanize, todayIso } from '@/lib/utils';

const EMPLOYMENT_TYPES = ['permanent', 'contract', 'probation', 'intern', 'part_time'] as const;

async function total(path: string, query: Record<string, string | number>): Promise<number> {
  const r = await apiRequest<unknown[], PageMeta>(path, { query: { ...query, pageSize: 1 } });
  return r.meta?.total ?? 0;
}

function Stat({ label, value, href, loading, error }: { label: string; value?: number; href?: string; loading: boolean; error?: boolean }) {
  const body = (
    <Card className="h-full transition-colors hover:bg-muted/40">
      <CardContent>
        <p className="text-sm text-muted-foreground">{label}</p>
        {loading ? <Skeleton className="mt-2 h-8 w-16" /> : <p className="mt-1 text-3xl font-semibold tabular-nums">{error ? '-' : value}</p>}
      </CardContent>
    </Card>
  );
  return href ? <Link href={href} className="rounded-lg">{body}</Link> : body;
}

export default function DashboardPage() {
  const { can, profile } = useSession();
  const today = todayIso();
  const year = new Date().getFullYear();
  const hr = can('employees.view');
  const leaveView = can('leave.view');

  const inbox = useQuery({ queryKey: ['dash', 'inbox'], queryFn: async () => (await api.get<InboxItem[]>('/workflows/inbox')).data });
  const unread = useQuery({ queryKey: ['notifications', 'unread'], queryFn: async () => (await api.get<{ unread: number }>('/notifications/unread-count')).data.unread });
  const myPending = useQuery({
    queryKey: ['dash', 'my-pending'],
    enabled: can('leave.apply'),
    queryFn: async () => {
      // "Mine" is expressed through the caller's own employee id, which the balances endpoint reveals.
      const own = (await api.get<{ employeeId: string }>('/leave/balances')).data.employeeId;
      return total('/leave/requests', { status: 'pending', employeeId: own });
    },
  });
  const activeEmployees = useQuery({ queryKey: ['dash', 'employees-active'], enabled: hr, queryFn: () => total('/employees', { status: 'active' }) });
  const pendingLeave = useQuery({ queryKey: ['dash', 'leave-pending'], enabled: leaveView, queryFn: () => total('/leave/requests', { status: 'pending' }) });
  const onLeave = useQuery({
    queryKey: ['dash', 'on-leave', today],
    enabled: leaveView,
    queryFn: async () => (await api.get<CalendarEntry[]>('/leave/calendar', { from: today, to: today })).data.length,
  });
  const holidays = useQuery({
    queryKey: ['dash', 'holidays', year],
    queryFn: async () => (await api.get<{ id: string; date: string; name: string }[]>('/holidays', { year })).data.filter((h) => h.date >= today).slice(0, 3),
  });
  const byType = useQueries({
    queries: EMPLOYMENT_TYPES.map((t) => ({
      queryKey: ['dash', 'employees-type', t],
      enabled: hr,
      queryFn: () => total('/employees', { status: 'active', employmentType: t }),
    })),
  });
  const chart = EMPLOYMENT_TYPES.map((t, i) => ({ name: humanize(t), count: byType[i]?.data ?? 0 }));

  return (
    <>
      <PageHeader title={`Welcome, ${profile.user.fullName.split(' ')[0]}`} description="A live view of what needs your attention." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Awaiting my approval" value={inbox.data?.length} href="/leave/approvals" loading={inbox.isPending} error={inbox.isError} />
        <Stat label="Unread notifications" value={unread.data} href="/notifications" loading={unread.isPending} error={unread.isError} />
        {can('leave.apply') ? <Stat label="My pending leave requests" value={myPending.data} href="/leave" loading={myPending.isPending} error={myPending.isError} /> : null}
        {hr ? <Stat label="Active employees" value={activeEmployees.data} href="/employees?status=active" loading={activeEmployees.isPending} error={activeEmployees.isError} /> : null}
        {leaveView ? <Stat label="Leave requests pending" value={pendingLeave.data} href="/leave/requests?status=pending" loading={pendingLeave.isPending} error={pendingLeave.isError} /> : null}
        {leaveView ? <Stat label="On leave today" value={onLeave.data} href="/leave/calendar" loading={onLeave.isPending} error={onLeave.isError} /> : null}
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        {hr ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Active employees by employment type</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-64 w-full" role="img" aria-label={`Bar chart of active employees by employment type: ${chart.map((c) => `${c.name} ${c.count}`).join(', ')}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ left: -16, right: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
                    <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--foreground)' }} cursor={{ fill: 'var(--muted)' }} />
                    <Bar dataKey="count" name="Employees" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        ) : null}
        <Card className={hr ? '' : 'lg:col-span-3'}>
          <CardHeader>
            <CardTitle>Upcoming holidays</CardTitle>
          </CardHeader>
          <CardContent>
            {holidays.isPending ? <Skeleton className="h-16 w-full" /> : null}
            {holidays.data?.length === 0 ? <p className="text-sm text-muted-foreground">No more holidays recorded for {year}.</p> : null}
            <ul className="space-y-2 text-sm">
              {holidays.data?.map((h) => (
                <li key={h.id} className="flex justify-between gap-2">
                  <span>{h.name}</span>
                  <span className="text-muted-foreground">{h.date}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
