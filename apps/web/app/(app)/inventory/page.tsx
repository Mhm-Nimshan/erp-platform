'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { CatalogTab } from '@/components/inventory/catalog-tab';
import { StockValuationTab } from '@/components/inventory/stock-valuation-tab';
import { TransfersAdjustmentsTab } from '@/components/inventory/transfers-adjustments-tab';
import { WarehousesTab } from '@/components/inventory/warehouses-tab';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';

const TABS: TabDef[] = [
  { id: 'stock', label: 'Stock & Valuation' },
  { id: 'catalog', label: 'Products & Catalog' },
  { id: 'warehouses', label: 'Warehouses & Reorder Levels' },
  { id: 'transfers', label: 'Transfers & Adjustments' },
];

const PERMISSIONS = [
  'inventory.view',
  'inventory.products.manage',
  'inventory.warehouses.manage',
  'inventory.transfer',
  'inventory.adjust',
];

function InventoryContent() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const rawTab = sp.get('tab') ?? 'stock';
  const activeTab = TABS.some((t) => t.id === rawTab) ? rawTab : 'stock';

  const setTab = (id: string) => {
    const next = new URLSearchParams(sp.toString());
    if (id === 'stock') next.delete('tab');
    else next.set('tab', id);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <>
      <PageHeader
        title="Inventory & Warehouse"
        description="Track real-time stock balances, weighted-average valuation, catalog items, warehouses, transfers, and adjustments."
      />
      <Tabs tabs={TABS} value={activeTab} onChange={setTab} label="Inventory sections" />
      <div {...panelProps(activeTab)}>
        {activeTab === 'stock' ? <StockValuationTab /> : null}
        {activeTab === 'catalog' ? <CatalogTab /> : null}
        {activeTab === 'warehouses' ? <WarehousesTab /> : null}
        {activeTab === 'transfers' ? <TransfersAdjustmentsTab /> : null}
      </div>
    </>
  );
}

export default function InventoryPage() {
  return (
    <RequirePermission anyOf={PERMISSIONS}>
      <Suspense fallback={<PageSkeleton />}>
        <InventoryContent />
      </Suspense>
    </RequirePermission>
  );
}
