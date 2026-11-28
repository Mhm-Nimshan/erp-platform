'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import * as React from 'react';
import { AgeingReportPanel } from '@/components/finance/ageing-report-panel';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { BillingTab } from '@/components/sales-pos/billing-tab';
import { PosOpsTab } from '@/components/sales-pos/pos-ops-tab';
import { PosTerminalTab } from '@/components/sales-pos/pos-terminal-tab';
import { SalesOrdersTab } from '@/components/sales-pos/sales-orders-tab';
import { SalesPaymentsTab } from '@/components/sales-pos/sales-payments-tab';
import { PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';

const SALES_POS_PERMISSIONS = [
  'sales.view',
  'sales.quotes.manage',
  'sales.orders.manage',
  'sales.invoices.manage',
  'pos.sales.create',
  'pos.shifts.manage',
  'pos.config.manage',
];

const SALES_POS_TABS: TabDef[] = [
  { id: 'terminal', label: 'POS Terminal' },
  { id: 'pos-ops', label: 'POS Shifts, Sales & Refunds' },
  { id: 'orders', label: 'Quotations & Sales Orders' },
  { id: 'billing', label: 'Deliveries, Invoices & Credit Notes' },
  { id: 'payments', label: 'Payments Receivable' },
  { id: 'ar-ageing', label: 'AR Ageing' },
];

function SalesPosWorkspace() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const rawTab = sp.get('tab') ?? 'terminal';
  const activeTab = SALES_POS_TABS.some((t) => t.id === rawTab) ? rawTab : 'terminal';

  const setTab = React.useCallback(
    (id: string) => {
      const next = new URLSearchParams(sp.toString());
      if (id === 'terminal') next.delete('tab');
      else next.set('tab', id);
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, sp],
  );

  return (
    <>
      <PageHeader
        title="Sales & POS"
        description="Run point-of-sale checkout, manage shifts and refunds, and process B2B quotations, orders, deliveries, and invoices."
      />
      <Tabs tabs={SALES_POS_TABS} value={activeTab} onChange={setTab} label="Sales & POS sections" />
      <div {...panelProps(activeTab)}>
        {activeTab === 'terminal' ? <PosTerminalTab /> : null}
        {activeTab === 'pos-ops' ? <PosOpsTab /> : null}
        {activeTab === 'orders' ? <SalesOrdersTab /> : null}
        {activeTab === 'billing' ? <BillingTab /> : null}
        {activeTab === 'payments' ? <SalesPaymentsTab /> : null}
        {activeTab === 'ar-ageing' ? <AgeingReportPanel defaultLedger="ar" lockLedger /> : null}
      </div>
    </>
  );
}

export default function SalesPosPage() {
  return (
    <RequirePermission anyOf={SALES_POS_PERMISSIONS}>
      <Suspense fallback={<PageSkeleton />}>
        <SalesPosWorkspace />
      </Suspense>
    </RequirePermission>
  );
}
