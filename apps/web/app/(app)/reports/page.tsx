'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { ExecutiveDashboardTab } from '@/components/reports/executive-dashboard-tab';
import { ReportRunnerTab } from '@/components/reports/report-runner-tab';
import { SchedulesHistoryTab } from '@/components/reports/schedules-history-tab';
import { PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';

const REPORTS_PERMISSIONS = ['reports.view', 'reports.export', 'reports.schedules.manage'];

const TABS: TabDef[] = [
  { id: 'executive', label: 'Executive Dashboard' },
  { id: 'runner', label: 'Report Runner & Export' },
  { id: 'schedules', label: 'Scheduled Reports & History' },
];

const VALID_TABS = new Set(TABS.map((t) => t.id));

function ReportsContent() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const rawTab = sp.get('tab') ?? 'executive';
  const tab = VALID_TABS.has(rawTab) ? rawTab : 'executive';

  const setTab = (next: string) => {
    const params = new URLSearchParams(sp.toString());
    if (next === 'executive') params.delete('tab');
    else params.set('tab', next);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <>
      <PageHeader
        title="Reports & Analytics"
        description="Cross-module executive KPIs, live tabular reporting across all ERP domains, CSV/JSON exports, and scheduled report delivery."
      />
      <Tabs label="Reporting sections" tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'executive' ? (
        <div {...panelProps('executive')}>
          <ExecutiveDashboardTab />
        </div>
      ) : null}
      {tab === 'runner' ? (
        <div {...panelProps('runner')}>
          <ReportRunnerTab />
        </div>
      ) : null}
      {tab === 'schedules' ? (
        <div {...panelProps('schedules')}>
          <SchedulesHistoryTab />
        </div>
      ) : null}
    </>
  );
}

export default function ReportsPage() {
  return (
    <RequirePermission anyOf={REPORTS_PERMISSIONS}>
      <React.Suspense fallback={<PageSkeleton />}>
        <ReportsContent />
      </React.Suspense>
    </RequirePermission>
  );
}
