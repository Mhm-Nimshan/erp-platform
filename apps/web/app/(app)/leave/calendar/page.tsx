'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { monthRange } from '@/lib/leave';
import type { CalendarEntry, Holiday, Setting } from '@/lib/types';
import { cn, humanize } from '@/lib/utils';

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

function Calendar() {
  const now = new Date();
  const [ym, setYm] = React.useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const { from, to } = monthRange(ym.y, ym.m);
  const entries = useQuery({ queryKey: ['leave', 'calendar', from, to], queryFn: async () => (await api.get<CalendarEntry[]>('/leave/calendar', { from, to })).data });
  const holidays = useQuery({ queryKey: ['holidays', ym.y], queryFn: async () => (await api.get<Holiday[]>('/holidays', { year: ym.y })).data });
  const settings = useQuery({ queryKey: ['settings'], queryFn: async () => (await api.get<Setting[]>('/settings')).data });
  const weekStart = (settings.data?.find((s) => s.key === 'regional.weekStartsOn')?.value as string | undefined) ?? 'monday';
  const startIdx = Math.max(0, WEEKDAYS.indexOf(weekStart));
  const header = [...WEEKDAYS.slice(startIdx), ...WEEKDAYS.slice(0, startIdx)];

  const first = new Date(Date.UTC(ym.y, ym.m - 1, 1));
  const daysInMonth = new Date(Date.UTC(ym.y, ym.m, 0)).getUTCDate();
  const firstName = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][first.getUTCDay()]!;
  const lead = header.indexOf(firstName);
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);

  const iso = (d: number) => `${ym.y}-${String(ym.m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const move = (delta: number) => setYm((c) => { const d = new Date(Date.UTC(c.y, c.m - 1 + delta, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 }; });
  const monthLabel = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  return (
    <Card>
      <div className="flex items-center justify-between border-b border-border p-3">
        <Button variant="secondary" size="icon" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
        <h2 className="text-base font-semibold" aria-live="polite">{monthLabel}</h2>
        <Button variant="secondary" size="icon" aria-label="Next month" onClick={() => move(1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
      {entries.isError ? <ErrorState error={entries.error} onRetry={() => void entries.refetch()} /> : (
        <div className="overflow-x-auto">
          <div className="grid min-w-[44rem] grid-cols-7 text-xs" role="grid" aria-label={`Approved leave, ${monthLabel}`}>
            {header.map((h) => <div key={h} role="columnheader" className="border-b border-border px-2 py-1.5 font-medium uppercase text-muted-foreground">{h.slice(0, 3)}</div>)}
            {cells.map((d, i) => {
              const date = d ? iso(d) : '';
              const holiday = holidays.data?.find((h) => h.date === date);
              const on = d ? (entries.data ?? []).filter((e) => e.startDate <= date && e.endDate >= date) : [];
              return (
                <div key={i} role="gridcell" className={cn('min-h-24 border-b border-r border-border p-1.5', !d && 'bg-muted/40', holiday && 'bg-warning/10')}>
                  {d ? <span className="font-medium">{d}</span> : null}
                  {holiday ? <p className="truncate text-warning" title={holiday.name}>{holiday.name}</p> : null}
                  <ul className="mt-0.5 space-y-0.5">
                    {on.slice(0, 4).map((e) => <li key={e.requestNo + date} className="truncate rounded bg-accent px-1 text-accent-foreground" title={`${e.employee.fullName}: ${e.leaveType}${e.halfDay ? ` (${humanize(e.halfDay)})` : ''}`}>{e.employee.fullName}</li>)}
                    {on.length > 4 ? <li className="text-muted-foreground">+{on.length - 4} more</li> : null}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}

export default function CalendarPage() {
  return (
    <RequirePermission anyOf={['leave.view']}>
      <PageHeader title="Team calendar" description="Approved leave and holidays for the month." />
      <Calendar />
    </RequirePermission>
  );
}
