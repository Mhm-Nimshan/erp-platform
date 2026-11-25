'use client';

import * as React from 'react';
import { Suspense } from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { MyPayslipsTab } from '@/components/payroll/my-payslips-tab';
import { PayrollRunsTab } from '@/components/payroll/runs-tab';
import { SalariesTab } from '@/components/payroll/salaries-tab';
import { StatutoryRulesTab } from '@/components/payroll/statutory-tab';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';
import { useSession } from '@/lib/session';

function PayrollWorkspace() {
  const { can } = useSession();
  const canViewPayroll = can('payroll.view');
  const canEss = can('ess.access');

  const tabs = React.useMemo<TabDef[]>(() => {
    const list: TabDef[] = [];
    if (canViewPayroll) list.push({ id: 'runs', label: 'Payroll Runs' });
    if (canEss) list.push({ id: 'my-payslips', label: 'My Payslips' });
    if (canViewPayroll) {
      list.push({ id: 'salaries', label: 'Salaries & Structures' });
      list.push({ id: 'statutory', label: 'Statutory Rules' });
    }
    return list;
  }, [canViewPayroll, canEss]);

  const [activeTab, setActiveTab] = React.useState<string>(() => tabs[0]?.id ?? 'my-payslips');
  const currentTab = tabs.some((t) => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? 'my-payslips');

  return (
    <>
      <PageHeader
        title="Payroll"
        description="Monthly payroll runs, employee payslips, salary structures, and effective-dated statutory rules."
      />
      <Tabs tabs={tabs} value={currentTab} onChange={setActiveTab} label="Payroll sections" />
      <div {...panelProps(currentTab)}>
        {currentTab === 'runs' ? <PayrollRunsTab /> : null}
        {currentTab === 'my-payslips' ? <MyPayslipsTab /> : null}
        {currentTab === 'salaries' ? <SalariesTab /> : null}
        {currentTab === 'statutory' ? <StatutoryRulesTab /> : null}
      </div>
    </>
  );
}

export default function PayrollPage() {
  return (
    <RequirePermission anyOf={['payroll.view', 'payroll.process', 'payroll.approve', 'payroll.post', 'ess.access']}>
      <Suspense>
        <PayrollWorkspace />
      </Suspense>
    </RequirePermission>
  );
}
