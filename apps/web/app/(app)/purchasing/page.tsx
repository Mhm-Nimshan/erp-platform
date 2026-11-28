'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { AgeingReportPanel } from '@/components/finance/ageing-report-panel';
import { GrnInvoicesTab } from '@/components/purchasing/grn-invoices-tab';
import { PurchaseOrdersTab } from '@/components/purchasing/purchase-orders-tab';
import { RequisitionsTab } from '@/components/purchasing/requisitions-tab';
import { SupplierPaymentsTab } from '@/components/purchasing/supplier-payments-tab';
import { SuppliersTab } from '@/components/purchasing/suppliers-tab';
import { PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';

const TABS: TabDef[] = [
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'requisitions', label: 'Requisitions & RFQs' },
  { id: 'purchase-orders', label: 'Purchase Orders' },
  { id: 'grn-invoices', label: 'GRNs, Invoices & Returns' },
  { id: 'payments', label: 'Payments' },
  { id: 'ap-ageing', label: 'AP Ageing' },
];

const PERMISSIONS = [
  'procurement.view',
  'procurement.suppliers.manage',
  'procurement.requisitions.create',
  'procurement.po.manage',
  'procurement.grn.manage',
  'procurement.invoices.manage',
];

function PurchasingContent() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const rawTab = sp.get('tab') ?? 'suppliers';
  const activeTab = TABS.some((t) => t.id === rawTab) ? rawTab : 'suppliers';

  const setTab = (id: string) => {
    const next = new URLSearchParams(sp.toString());
    if (id === 'suppliers') next.delete('tab');
    else next.set('tab', id);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <>
      <PageHeader
        title="Purchasing & Procurement"
        description="Manage suppliers, purchase requisitions, RFQs, purchase orders, goods receipts, and 3-way matched invoices."
      />
      <Tabs tabs={TABS} value={activeTab} onChange={setTab} label="Purchasing sections" />
      <div {...panelProps(activeTab)}>
        {activeTab === 'suppliers' ? <SuppliersTab /> : null}
        {activeTab === 'requisitions' ? <RequisitionsTab /> : null}
        {activeTab === 'purchase-orders' ? <PurchaseOrdersTab /> : null}
        {activeTab === 'grn-invoices' ? <GrnInvoicesTab /> : null}
        {activeTab === 'payments' ? <SupplierPaymentsTab /> : null}
        {activeTab === 'ap-ageing' ? <AgeingReportPanel defaultLedger="ap" lockLedger /> : null}
      </div>
    </>
  );
}

export default function PurchasingPage() {
  return (
    <RequirePermission anyOf={PERMISSIONS}>
      <Suspense fallback={<PageSkeleton />}>
        <PurchasingContent />
      </Suspense>
    </RequirePermission>
  );
}
