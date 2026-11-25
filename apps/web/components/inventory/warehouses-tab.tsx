'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useBranchChoices } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { formatDecimal } from '@/lib/utils';
import {
  useInventoryVariants,
  useInventoryWarehouses,
  type ReorderLevel,
  type Warehouse,
  type WarehouseLocation,
} from './types';

export function WarehousesTab() {
  const { can } = useSession();
  const canManageWh = can('inventory.warehouses.manage');
  const canManageProd = can('inventory.products.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const branches = useBranchChoices(can('branches.manage'));
  const warehousesLookup = useInventoryWarehouses();
  const variantsLookup = useInventoryVariants(true, true);

  // Warehouses state
  const [whQuery, setWhQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: 'name' });
  const [whOpen, setWhOpen] = React.useState(false);
  const [editWh, setEditWh] = React.useState<Warehouse | null>(null);
  const [whCode, setWhCode] = React.useState('');
  const [whName, setWhName] = React.useState('');
  const [whBranchId, setWhBranchId] = React.useState('');
  const [whAddress, setWhAddress] = React.useState('');
  const [whError, setWhError] = React.useState<string | null>(null);

  // Locations modal
  const [locWh, setLocWh] = React.useState<Warehouse | null>(null);
  const [locCode, setLocCode] = React.useState('');
  const [locName, setLocName] = React.useState('');
  const [locError, setLocError] = React.useState<string | null>(null);

  // Reorder levels state
  const [roQuery, setRoQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [roWhFilter, setRoWhFilter] = React.useState('');
  const [roOpen, setRoOpen] = React.useState(false);
  const [roVariantId, setRoVariantId] = React.useState('');
  const [roWarehouseId, setRoWarehouseId] = React.useState('');
  const [roLevel, setRoLevel] = React.useState('10');
  const [roQty, setRoQty] = React.useState('50');
  const [roError, setRoError] = React.useState<string | null>(null);

  const whList = useQuery({
    queryKey: ['inventory', 'warehouses', whQuery],
    queryFn: () =>
      apiRequest<Warehouse[], PageMeta>('/inventory/warehouses', {
        query: { page: whQuery.page, pageSize: whQuery.pageSize, sort: whQuery.sort },
      }),
    placeholderData: (prev) => prev,
  });

  const locList = useQuery({
    queryKey: ['inventory', 'warehouses', locWh?.id, 'locations'],
    enabled: !!locWh,
    queryFn: () =>
      apiRequest<WarehouseLocation[], PageMeta>(`/inventory/warehouses/${locWh!.id}/locations`, {
        query: { pageSize: 100 },
      }),
  });

  const roList = useQuery({
    queryKey: ['inventory', 'reorder-levels', roQuery, roWhFilter],
    queryFn: () =>
      apiRequest<ReorderLevel[], PageMeta>('/inventory/reorder-levels', {
        query: {
          page: roQuery.page,
          pageSize: roQuery.pageSize,
          sort: roQuery.sort,
          warehouseId: roWhFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['inventory', 'warehouses'] });
    void qc.invalidateQueries({ queryKey: ['inventory', 'reorder-levels'] });
    void qc.invalidateQueries({ queryKey: ['inventory', 'low-stock'] });
    void qc.invalidateQueries({ queryKey: ['inventory', 'lookup', 'warehouses'] });
  };

  const saveWh = useMutation({
    mutationFn: () => {
      if (editWh) {
        return api.patch<Warehouse>(`/inventory/warehouses/${editWh.id}`, {
          version: editWh.version,
          name: whName.trim(),
          branchId: whBranchId || null,
          address: whAddress.trim() || null,
        });
      }
      return api.post<Warehouse>('/inventory/warehouses', {
        code: whCode.trim(),
        name: whName.trim(),
        branchId: whBranchId || undefined,
        address: whAddress.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setWhOpen(false);
      setEditWh(null);
      setWhError(null);
      invalidate();
    },
    onError: (err) => setWhError(errorMessage(err)),
  });

  const addLocation = useMutation({
    mutationFn: () => {
      if (!locWh) throw new Error('No warehouse selected');
      return api.post<WarehouseLocation>(`/inventory/warehouses/${locWh.id}/locations`, {
        code: locCode.trim(),
        name: locName.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setLocCode('');
      setLocName('');
      setLocError(null);
      void qc.invalidateQueries({ queryKey: ['inventory', 'warehouses', locWh?.id, 'locations'] });
    },
    onError: (err) => setLocError(errorMessage(err)),
  });

  const createReorder = useMutation({
    mutationFn: () =>
      api.post<ReorderLevel>('/inventory/reorder-levels', {
        variantId: roVariantId,
        warehouseId: roWarehouseId,
        reorderLevel: roLevel.trim(),
        reorderQty: roQty.trim() || '0',
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setRoOpen(false);
      setRoError(null);
      invalidate();
    },
    onError: (err) => setRoError(errorMessage(err)),
  });

  const deleteReorder = useMutation({
    mutationFn: (id: string) => api.delete(`/inventory/reorder-levels/${id}`),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const openCreateWh = () => {
    setEditWh(null);
    setWhCode('');
    setWhName('');
    setWhBranchId('');
    setWhAddress('');
    setWhError(null);
    setWhOpen(true);
  };

  const openEditWh = (w: Warehouse) => {
    setEditWh(w);
    setWhCode(w.code);
    setWhName(w.name);
    setWhBranchId(w.branchId ?? '');
    setWhAddress(w.address ?? '');
    setWhError(null);
    setWhOpen(true);
  };

  const whColumns: Column<Warehouse>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (w) => <span className="font-mono text-xs">{w.code}</span> },
    { key: 'name', header: 'Warehouse', sortKey: 'name', cell: (w) => <span className="font-medium">{w.name}</span> },
    { key: 'branch', header: 'Branch', cell: (w) => w.branch?.name ?? 'Company-wide' },
    { key: 'address', header: 'Address', cell: (w) => <span className="line-clamp-1 max-w-xs text-muted-foreground">{w.address ?? '-'}</span> },
    { key: 'status', header: 'Status', cell: (w) => <StatusBadge status={w.isActive ? 'active' : 'inactive'} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (w) => (
        <div className="flex justify-end gap-1">
          <Button variant="secondary" size="sm" onClick={() => { setLocWh(w); setLocError(null); }}>
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> Locations
          </Button>
          {canManageWh ? (
            <Button variant="ghost" size="sm" aria-label={`Edit ${w.name}`} onClick={() => openEditWh(w)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const roColumns: Column<ReorderLevel>[] = [
    { key: 'wh', header: 'Warehouse', cell: (r) => `${r.warehouse.code} — ${r.warehouse.name}` },
    { key: 'sku', header: 'SKU', cell: (r) => <span className="font-mono text-xs">{r.variant.sku}</span> },
    { key: 'prod', header: 'Product', cell: (r) => r.product.name },
    { key: 'level', header: 'Reorder level', sortKey: 'reorderLevel', cell: (r) => <span className="font-mono">{formatDecimal(r.reorderLevel)} {r.unit}</span> },
    { key: 'qty', header: 'Reorder qty', sortKey: 'reorderQty', cell: (r) => <span className="font-mono">{formatDecimal(r.reorderQty)} {r.unit}</span> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (r) =>
        canManageProd ? (
          <Button variant="ghost" size="sm" aria-label={`Delete reorder rule for ${r.variant.sku}`} onClick={() => deleteReorder.mutate(r.id)}>
            <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Warehouses & Storage Locations</CardTitle>
            <CardDescription>Physical storage facilities and internal bin/shelf locations.</CardDescription>
          </div>
          {canManageWh ? (
            <Button onClick={openCreateWh}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New warehouse
            </Button>
          ) : null}
        </CardHeader>
        <DataTable
          caption="Warehouses"
          columns={whColumns}
          rows={whList.data?.data}
          meta={whList.data?.meta}
          query={whQuery}
          onQueryChange={(p) => setWhQuery((c) => ({ ...c, ...p }))}
          loading={whList.isFetching}
          error={whList.error}
          onRetry={() => void whList.refetch()}
          rowKey={(w) => w.id}
          emptyTitle="No warehouses configured"
          emptyDescription="Add a warehouse to start receiving and tracking inventory."
        />
      </Card>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Reorder Levels</CardTitle>
            <CardDescription>Per-warehouse minimum stock thresholds that drive low-stock alerts.</CardDescription>
          </div>
          {canManageProd ? (
            <Button onClick={() => { setRoError(null); setRoOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Add reorder level
            </Button>
          ) : null}
        </CardHeader>
        <div className="border-b border-border p-3">
          <Select aria-label="Filter reorder levels by warehouse" className="w-56" value={roWhFilter} onChange={(e) => { setRoWhFilter(e.target.value); setRoQuery((c) => ({ ...c, page: 1 })); }}>
            <option value="">All warehouses</option>
            {(warehousesLookup.data ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Reorder levels"
          columns={roColumns}
          rows={roList.data?.data}
          meta={roList.data?.meta}
          query={roQuery}
          onQueryChange={(p) => setRoQuery((c) => ({ ...c, ...p }))}
          loading={roList.isFetching}
          error={roList.error}
          onRetry={() => void roList.refetch()}
          rowKey={(r) => r.id}
          emptyTitle="No reorder levels configured"
          emptyDescription="Set minimum stock thresholds for critical items to receive alerts."
        />
      </Card>

      {/* Warehouse Dialog */}
      <Dialog open={whOpen} onOpenChange={setWhOpen}>
        <DialogContent title={editWh ? `Edit ${editWh.code}` : 'New warehouse'} description="Define warehouse code, name, branch scope, and address.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveWh.mutate();
            }}
          >
            <FormError message={whError} />
            {!editWh ? (
              <Field label="Code" htmlFor="wh-code" required>
                <Input id="wh-code" required placeholder="e.g. WH-MAIN" value={whCode} onChange={(e) => setWhCode(e.target.value.toUpperCase())} />
              </Field>
            ) : null}
            <Field label="Name" htmlFor="wh-name" required>
              <Input id="wh-name" required value={whName} onChange={(e) => setWhName(e.target.value)} />
            </Field>
            <Field label="Branch (optional)" htmlFor="wh-branch">
              <Select id="wh-branch" value={whBranchId} onChange={(e) => setWhBranchId(e.target.value)}>
                <option value="">Company-wide</option>
                {(branches.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Address" htmlFor="wh-addr">
              <Textarea id="wh-addr" rows={2} value={whAddress} onChange={(e) => setWhAddress(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setWhOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saveWh.isPending}>
                {editWh ? 'Save changes' : 'Create warehouse'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Locations Dialog */}
      <Dialog open={!!locWh} onOpenChange={(o) => !o && setLocWh(null)}>
        <DialogContent
          title={locWh ? `Locations — ${locWh.code} (${locWh.name})` : 'Warehouse locations'}
          description="Bins, aisles, or zones within this warehouse."
        >
          <div className="space-y-4">
            {(locList.data?.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No locations defined in this warehouse yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border">
                {(locList.data?.data ?? []).map((loc) => (
                  <div key={loc.id} className="flex items-center justify-between p-2.5 text-sm">
                    <div>
                      <span className="font-mono font-medium">{loc.code}</span>
                      {loc.name ? <span className="ml-2 text-muted-foreground">{loc.name}</span> : null}
                    </div>
                    <StatusBadge status={loc.isActive ? 'active' : 'inactive'} />
                  </div>
                ))}
              </div>
            )}
            {canManageWh ? (
              <form
                className="space-y-3 rounded-md border border-border bg-muted/30 p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  addLocation.mutate();
                }}
              >
                <p className="text-sm font-medium">Add location</p>
                <FormError message={locError} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Code" htmlFor="loc-code" required>
                    <Input id="loc-code" required placeholder="e.g. A-01-02" value={locCode} onChange={(e) => setLocCode(e.target.value.toUpperCase())} />
                  </Field>
                  <Field label="Name" htmlFor="loc-name">
                    <Input id="loc-name" placeholder="Aisle A Rack 1" value={locName} onChange={(e) => setLocName(e.target.value)} />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" loading={addLocation.isPending}>
                    Add location
                  </Button>
                </div>
              </form>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      {/* Reorder Level Dialog */}
      <Dialog open={roOpen} onOpenChange={setRoOpen}>
        <DialogContent title="Add reorder level" description="Trigger low-stock alerts when warehouse balance drops to or below the threshold.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              createReorder.mutate();
            }}
          >
            <FormError message={roError} />
            <Field label="Warehouse" htmlFor="ro-wh" required>
              <Select id="ro-wh" required value={roWarehouseId} onChange={(e) => setRoWarehouseId(e.target.value)}>
                <option value="">Select warehouse...</option>
                {(warehousesLookup.data ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Product variant" htmlFor="ro-var" required>
              <Select id="ro-var" required value={roVariantId} onChange={(e) => setRoVariantId(e.target.value)}>
                <option value="">Select stock-tracked variant...</option>
                {(variantsLookup.data ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.sku} — {v.productName} ({v.unitCode})
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Reorder level" htmlFor="ro-level" required>
                <Input id="ro-level" required value={roLevel} onChange={(e) => setRoLevel(e.target.value)} />
              </Field>
              <Field label="Suggested reorder qty" htmlFor="ro-qty">
                <Input id="ro-qty" value={roQty} onChange={(e) => setRoQty(e.target.value)} />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRoOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createReorder.isPending}>
                Save reorder level
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
