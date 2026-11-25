'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import * as React from 'react';
import { ActivitiesCampaignsTab } from '@/components/crm/activities-campaigns-tab';
import { CustomersTab } from '@/components/crm/customers-tab';
import { LeadsTab } from '@/components/crm/leads-tab';
import { OpportunitiesTab } from '@/components/crm/opportunities-tab';
import { SupportConfigTab } from '@/components/crm/support-config-tab';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';

const CRM_PERMISSIONS = [
  'crm.leads.view',
  'crm.customers.view',
  'crm.opportunities.view',
  'crm.support.view',
  'crm.campaigns.view',
  'crm.dashboard.view',
];

const CRM_TABS: TabDef[] = [
  { id: 'leads', label: 'Overview & Leads' },
  { id: 'customers', label: 'Customers' },
  { id: 'opportunities', label: 'Pipeline & Opportunities' },
  { id: 'activities', label: 'Activities & Campaigns' },
  { id: 'support', label: 'Support Tickets & Config' },
];

function CrmWorkspace() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const rawTab = sp.get('tab') ?? 'leads';
  const activeTab = CRM_TABS.some((t) => t.id === rawTab) ? rawTab : 'leads';

  const setTab = React.useCallback(
    (id: string) => {
      const next = new URLSearchParams(sp.toString());
      if (id === 'leads') next.delete('tab');
      else next.set('tab', id);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, sp],
  );

  return (
    <>
      <PageHeader
        title="CRM"
        description="Manage leads, customers, sales pipelines, activities, campaigns, and support tickets."
      />
      <Tabs tabs={CRM_TABS} value={activeTab} onChange={setTab} label="CRM sections" />
      <div {...panelProps(activeTab)}>
        {activeTab === 'leads' ? <LeadsTab /> : null}
        {activeTab === 'customers' ? <CustomersTab /> : null}
        {activeTab === 'opportunities' ? <OpportunitiesTab /> : null}
        {activeTab === 'activities' ? <ActivitiesCampaignsTab /> : null}
        {activeTab === 'support' ? <SupportConfigTab /> : null}
      </div>
    </>
  );
}

export default function CrmPage() {
  return (
    <RequirePermission anyOf={CRM_PERMISSIONS}>
      <Suspense fallback={<PageSkeleton />}>
        <CrmWorkspace />
      </Suspense>
    </RequirePermission>
  );
}
