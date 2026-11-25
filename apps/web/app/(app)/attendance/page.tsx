'use client';

import * as React from 'react';
import { Suspense } from 'react';
import { CorrectionsAttendanceTab } from '@/components/attendance/corrections-tab';
import { RecordsAttendanceTab } from '@/components/attendance/records-tab';
import { ShiftsAttendanceTab } from '@/components/attendance/shifts-tab';
import { TodayAttendanceTab } from '@/components/attendance/today-tab';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';
import { useSession } from '@/lib/session';

function AttendanceWorkspace() {
  const { can } = useSession();
  const canEss = can('ess.access');
  const canView = can('attendance.view');

  const tabs = React.useMemo<TabDef[]>(() => {
    const list: TabDef[] = [];
    if (canEss) list.push({ id: 'today', label: 'My Attendance & Check-in/out' });
    list.push({ id: 'records', label: 'Records & Daily Summary' });
    if (canView) list.push({ id: 'shifts', label: 'Shifts & Assignments' });
    list.push({ id: 'corrections', label: 'Corrections & Missing' });
    return list;
  }, [canEss, canView]);

  const [activeTab, setActiveTab] = React.useState<string>(() => tabs[0]?.id ?? 'records');
  const currentTab = tabs.some((t) => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? 'records');

  return (
    <>
      <PageHeader
        title="Attendance"
        description="Daily check-in and check-out, attendance records, shift schedules, and correction requests."
      />
      <Tabs tabs={tabs} value={currentTab} onChange={setActiveTab} label="Attendance sections" />
      <div {...panelProps(currentTab)}>
        {currentTab === 'today' ? <TodayAttendanceTab /> : null}
        {currentTab === 'records' ? <RecordsAttendanceTab /> : null}
        {currentTab === 'shifts' ? <ShiftsAttendanceTab /> : null}
        {currentTab === 'corrections' ? <CorrectionsAttendanceTab /> : null}
      </div>
    </>
  );
}

export default function AttendancePage() {
  return (
    <RequirePermission anyOf={['ess.access', 'attendance.view', 'attendance.manage']}>
      <Suspense>
        <AttendanceWorkspace />
      </Suspense>
    </RequirePermission>
  );
}
