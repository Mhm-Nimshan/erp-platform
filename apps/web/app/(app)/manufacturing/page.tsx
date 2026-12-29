'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { BomsTab } from '@/components/manufacturing/boms-tab';
import { CostingReportTab } from '@/components/manufacturing/costing-report-tab';
import { IncentivesTab } from '@/components/manufacturing/incentives-tab';
import { MaterialsTab } from '@/components/manufacturing/materials-tab';
import { PlanningTab } from '@/components/manufacturing/planning-tab';
import { QcReworkTab } from '@/components/manufacturing/qc-rework-tab';
import { MfgReportsTab } from '@/components/manufacturing/reports-tab';
import { MfgSettingsTab } from '@/components/manufacturing/settings-tab';
import { ShopfloorTab } from '@/components/manufacturing/shopfloor-tab';
import { TransfersTab } from '@/components/manufacturing/transfers-tab';
import { MANUFACTURING_PERMISSIONS } from '@/components/manufacturing/types';
import { WorkOrdersTab } from '@/components/manufacturing/work-orders-tab';
import { PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';

const TABS: TabDef[] = [
  { id: 'planning', label: 'Planning & Schedule' },
  { id: 'work-orders', label: 'Work Orders' },
  { id: 'shopfloor', label: 'Shop Floor & Teams' },
  { id: 'qc', label: 'QC, Rework & FG' },
  { id: 'incentives', label: 'Targets & Incentives' },
  { id: 'boms', label: 'BOMs' },
  { id: 'materials', label: 'Materials & FIFO' },
  { id: 'transfers', label: 'Transfers' },
  { id: 'costing', label: 'Costing' },
  { id: 'reports', label: 'Reports' },
  { id: 'settings', label: 'Settings' },
];

function ManufacturingContent() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const rawTab = sp.get('tab') ?? 'work-orders';
  const activeTab = TABS.some((t) => t.id === rawTab) ? rawTab : 'work-orders';

  const setTab = (id: string) => {
    const next = new URLSearchParams(sp.toString());
    if (id === 'work-orders') next.delete('tab');
    else next.set('tab', id);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <>
      <PageHeader
        title="Manufacturing & Production"
        description="Manage Bills of Materials, production work orders, manufacturing costs and profit margins, and inter-branch finished goods transfers."
      />
      <Tabs tabs={TABS} value={activeTab} onChange={setTab} label="Manufacturing sections" />
      <div {...panelProps(activeTab)}>
        {activeTab === 'planning' ? <PlanningTab /> : null}
        {activeTab === 'work-orders' ? <WorkOrdersTab /> : null}
        {activeTab === 'shopfloor' ? <ShopfloorTab /> : null}
        {activeTab === 'qc' ? <QcReworkTab /> : null}
        {activeTab === 'incentives' ? <IncentivesTab /> : null}
        {activeTab === 'boms' ? <BomsTab /> : null}
        {activeTab === 'materials' ? <MaterialsTab /> : null}
        {activeTab === 'transfers' ? <TransfersTab /> : null}
        {activeTab === 'costing' ? <CostingReportTab /> : null}
        {activeTab === 'reports' ? <MfgReportsTab /> : null}
        {activeTab === 'settings' ? <MfgSettingsTab /> : null}
      </div>
    </>
  );
}

export default function ManufacturingPage() {
  return (
    <RequirePermission anyOf={[...MANUFACTURING_PERMISSIONS]}>
      <Suspense fallback={<PageSkeleton />}>
        <ManufacturingContent />
      </Suspense>
    </RequirePermission>
  );
}
