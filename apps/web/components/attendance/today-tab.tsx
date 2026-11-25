'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, LogIn, LogOut } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton, StatusBadge } from '@/components/ui/card';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, api } from '@/lib/api';
import { formatDate, humanize } from '@/lib/utils';
import { formatMinutes, formatTimeOnly, type MyTodayResponse } from './types';

export function TodayAttendanceTab() {
  const qc = useQueryClient();
  const toast = useToast();

  const todayQuery = useQuery({
    queryKey: ['attendance', 'me', 'today'],
    queryFn: async () => (await api.get<MyTodayResponse>('/attendance/me/today')).data,
  });

  const checkIn = useMutation({
    mutationFn: async () => (await api.post<MyTodayResponse>('/attendance/check-in')).data,
    onSuccess: async () => {
      toast.success('Checked in successfully');
      await qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (e) => toast.error(e),
  });

  const checkOut = useMutation({
    mutationFn: async () => (await api.post<MyTodayResponse>('/attendance/check-out')).data,
    onSuccess: async () => {
      toast.success('Checked out successfully');
      await qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (e) => toast.error(e),
  });

  if (todayQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-36 w-full" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    );
  }

  if (todayQuery.error instanceof ApiError && todayQuery.error.code === 'NO_EMPLOYEE_RECORD') {
    return (
      <Card>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Your login is not linked to an employee record, so self-service check-in and check-out are unavailable. Ask HR to link your account, or use the Records and Shifts tabs if you manage team attendance.
          </p>
        </CardContent>
      </Card>
    );
  }

  if (todayQuery.isError) {
    return <ErrorState error={todayQuery.error} onRetry={() => void todayQuery.refetch()} />;
  }

  const data = todayQuery.data;
  const rec = data.record;
  const isCheckedIn = data.state === 'checked_in';
  const busy = checkIn.isPending || checkOut.isPending;

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Clock className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="text-lg font-semibold">{formatDate(data.date)}</h2>
              <Badge tone={isCheckedIn ? 'success' : data.state === 'checked_out' ? 'info' : 'neutral'}>
                {humanize(data.state)}
              </Badge>
              <Badge tone="neutral">{humanize(data.dayKind)} day</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {data.shift
                ? `Assigned shift: ${data.shift.name} (${data.shift.startTime} - ${data.shift.endTime})`
                : 'No shift assigned for today'}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              className="h-11 px-6 text-base"
              disabled={isCheckedIn || busy}
              loading={checkIn.isPending}
              onClick={() => checkIn.mutate()}
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              Check In
            </Button>
            <Button
              variant="secondary"
              className="h-11 px-6 text-base"
              disabled={!isCheckedIn || busy}
              loading={checkOut.isPending}
              onClick={() => checkOut.mutate()}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Check Out
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Today&apos;s Status</p>
            <div className="mt-2">
              {rec ? <StatusBadge status={rec.status} /> : <Badge>Not recorded</Badge>}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              In: {formatTimeOnly(rec?.firstIn)} | Out: {formatTimeOnly(rec?.lastOut)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Worked Time</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMinutes(rec?.workedMinutes ?? 0)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Net worked duration</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Late / Early Leave</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {formatMinutes(rec?.lateMinutes ?? 0)}
              <span className="ml-1.5 text-sm font-normal text-muted-foreground">/ {formatMinutes(rec?.earlyLeaveMinutes ?? 0)}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">Late arrival / early departure</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Overtime</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMinutes(rec?.overtimeMinutes ?? 0)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Recorded overtime today</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Today&apos;s Punches</CardTitle>
          <CardDescription>All check-ins and check-outs recorded for {formatDate(data.date)}.</CardDescription>
        </CardHeader>
        {data.punches.length === 0 ? (
          <EmptyState title="No punches yet today" description="Use the Check In button above when you start your workday." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] border-collapse text-sm">
              <caption className="sr-only">Today&apos;s attendance punches</caption>
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th scope="col" className="px-4 py-2 font-medium">Time</th>
                  <th scope="col" className="px-4 py-2 font-medium">Direction</th>
                  <th scope="col" className="px-4 py-2 font-medium">Source</th>
                  <th scope="col" className="px-4 py-2 font-medium">Note</th>
                </tr>
              </thead>
              <tbody>
                {data.punches.map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5 font-medium tabular-nums">{formatTimeOnly(p.punchedAt)}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={p.direction === 'in' ? 'success' : 'info'}>{p.direction === 'in' ? 'Check In' : 'Check Out'}</Badge>
                    </td>
                    <td className="px-4 py-2.5">{humanize(p.source)}</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{p.reason ?? p.deviceId ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
