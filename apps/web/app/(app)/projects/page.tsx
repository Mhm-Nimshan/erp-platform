'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { BudgetsCostsTab } from '@/components/projects/budgets-costs-tab';
import { ProjectsTab } from '@/components/projects/projects-tab';
import { TasksTab } from '@/components/projects/tasks-tab';
import { TimesheetsTab } from '@/components/projects/timesheets-tab';
import { PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';

const TABS: TabDef[] = [
  { id: 'projects', label: 'Projects' },
  { id: 'tasks', label: 'Tasks & Milestones' },
  { id: 'timesheets', label: 'Timesheets' },
  { id: 'budgets', label: 'Budgets, Cost Rates & Expenses' },
];

const PERMISSIONS = [
  'projects.view',
  'projects.manage',
  'projects.tasks.manage',
  'projects.timesheets.submit',
  'ess.access',
];

function ProjectsContent() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const rawTab = sp.get('tab') ?? 'projects';
  const activeTab = TABS.some((t) => t.id === rawTab) ? rawTab : 'projects';

  const setTab = (id: string) => {
    const next = new URLSearchParams(sp.toString());
    if (id === 'projects') next.delete('tab');
    else next.set('tab', id);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <>
      <PageHeader
        title="Projects & Timesheets"
        description="Deliver projects on time and budget with task tracking, weekly timesheets, cost rates, and expense ledgers."
      />
      <Tabs tabs={TABS} value={activeTab} onChange={setTab} label="Projects sections" />
      <div {...panelProps(activeTab)}>
        {activeTab === 'projects' ? <ProjectsTab /> : null}
        {activeTab === 'tasks' ? <TasksTab /> : null}
        {activeTab === 'timesheets' ? <TimesheetsTab /> : null}
        {activeTab === 'budgets' ? <BudgetsCostsTab /> : null}
      </div>
    </>
  );
}

export default function ProjectsPage() {
  return (
    <RequirePermission anyOf={PERMISSIONS}>
      <Suspense fallback={<PageSkeleton />}>
        <ProjectsContent />
      </Suspense>
    </RequirePermission>
  );
}
