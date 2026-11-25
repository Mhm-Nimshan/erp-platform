'use client';

import * as React from 'react';
import { Suspense } from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { AppraisalsTab } from '@/components/performance/appraisals-tab';
import { CatalogTrainingTab } from '@/components/performance/catalog-training-tab';
import { CyclesTab } from '@/components/performance/cycles-tab';
import { GoalsFeedbackTab } from '@/components/performance/goals-feedback-tab';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';
import { useSession } from '@/lib/session';

function PerformanceWorkspace() {
  const { canAny } = useSession();
  const canPerf = canAny('performance.view', 'performance.manage', 'performance.participate');

  const tabs = React.useMemo<TabDef[]>(() => {
    const list: TabDef[] = [];
    if (canPerf) {
      list.push({ id: 'cycles', label: 'Review Cycles & Reports' });
      list.push({ id: 'appraisals', label: 'Appraisals' });
      list.push({ id: 'goals-feedback', label: 'Goals & 360 Feedback' });
    }
    list.push({ id: 'catalog-training', label: 'Catalog & Training' });
    return list;
  }, [canPerf]);

  const [activeTab, setActiveTab] = React.useState<string>(() => tabs[0]?.id ?? 'catalog-training');
  const currentTab = tabs.some((t) => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? 'catalog-training');

  return (
    <>
      <PageHeader
        title="Performance & Training"
        description="Review cycles, structured appraisals, employee goals, 360° feedback, competency & KPI catalogs, and training records."
      />
      <Tabs tabs={tabs} value={currentTab} onChange={setActiveTab} label="Performance sections" />
      <div {...panelProps(currentTab)}>
        {currentTab === 'cycles' ? <CyclesTab /> : null}
        {currentTab === 'appraisals' ? <AppraisalsTab /> : null}
        {currentTab === 'goals-feedback' ? <GoalsFeedbackTab /> : null}
        {currentTab === 'catalog-training' ? <CatalogTrainingTab /> : null}
      </div>
    </>
  );
}

export default function PerformancePage() {
  return (
    <RequirePermission anyOf={['performance.view', 'performance.manage', 'performance.participate', 'training.view', 'training.manage']}>
      <Suspense>
        <PerformanceWorkspace />
      </Suspense>
    </RequirePermission>
  );
}
