'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, ChevronDown, ChevronRight, Layers, Plus, RefreshCw, Trash2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { useInventoryVariants, useInventoryWarehouses } from '@/components/inventory/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, formatMoney, humanize, todayIso } from '@/lib/utils';

interface MaterialGroupMemberView {
  id: string;
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  unitCode: string;
  conversionFactor: string;
  isActive: boolean;
  notes: string | null;
  qtyOnHand: string;
  qtyReserved: string;
  qtyAvailable: string;
  convertedAvailable: string;
  avgCost: string;
  openFifoLayersCount: number;
  fifoLayers: Array<{
    id: string;
    lotNo: string;
    refNo: string | null;
    unitCost: string;
    qtyRemaining: string;
    receivedAt: string;
  }>;
}

interface MaterialGroupView {
  id: string;
  code: string;
  name: string;
  category: { id: string; code: string; name: string } | null;
  subcategoryName: string | null;
  baseUnit: { id: string; code: string; name: string };
  valuationMethod: string;
  isActive: boolean;
  notes: string | null;
  version: number;
  consolidatedOnHand: string;
  consolidatedReserved: string;
  consolidatedAvailable: string;
  totalValuation: string;
  weightedUnitCost: string;
  membersCount: number;
  members: MaterialGroupMemberView[];
}

interface ConversionRuleView {
  id: string;
  code: string;
  name: string;
  sourceGroup: { id: string; code: string; name: string } | null;
  targetGroup: { id: string; code: string; name: string } | null;
  yieldFactor: string;
  maxWastagePct: string;
  isActive: boolean;
  version: number;
}

interface MaterialConversionView {
  id: string;
  conversionNo: string;
  warehouse: { id: string; code: string; name: string };
  rule: { id: string; code: string; name: string; maxWastagePct: string } | null;
  conversionDate: string;
  status: string;
  totalInputCost: string;
  totalOutputCost: string;
  totalWastageCost: string;
  postedAt: string | null;
  lines: Array<{
    id: string;
    direction: string;
    variantId: string;
    sku: string;
    productName: string;
    unitCode: string;
    qty: string;
    unitCost: string;
    totalCost: string;
  }>;
}

interface UnitOption {
  id: string;
  code: string;
  name: string;
}

export function MaterialsTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canManage = can('manufacturing.materials.manage') || can('manufacturing.orders.manage');

  const [warehouseFilter, setWarehouseFilter] = React.useState('');
  const [groupQ, setGroupQ] = React.useState('');
  const [groupQuery, setGroupQuery] = React.useState<TableQuery>({ page: 1, pageSize: 20, sort: 'name' });
  const [expandedGroupId, setExpandedGroupId] = React.useState<string | null>(null);

  const [groupModalOpen, setGroupModalOpen] = React.useState(false);
  const [memberModalGroup, setMemberModalGroup] = React.useState<MaterialGroupView | null>(null);
  const [ruleModalOpen, setRuleModalOpen] = React.useState(false);
  const [convModalOpen, setConvModalOpen] = React.useState(false);

  // Create group form state
  const [gCode, setGCode] = React.useState('');
  const [gName, setGName] = React.useState('');
  const [gSubcat, setGSubcat] = React.useState('');
  const [gUnitId, setGUnitId] = React.useState('');
  const [gValMethod, setGValMethod] = React.useState<'fifo' | 'weighted_avg'>('fifo');
  const [gNotes, setGNotes] = React.useState('');
  const [gError, setGError] = React.useState<string | null>(null);

  // Add member form state
  const [mVariantId, setMVariantId] = React.useState('');
  const [mFactor, setMFactor] = React.useState('1');
  const [mNotes, setMNotes] = React.useState('');
  const [mError, setMError] = React.useState<string | null>(null);

  // Create rule form state
  const [rCode, setRCode] = React.useState('');
  const [rName, setRName] = React.useState('');
  const [rSrcGroupId, setRSrcGroupId] = React.useState('');
  const [rTgtGroupId, setRTgtGroupId] = React.useState('');
  const [rYield, setRYield] = React.useState('1');
  const [rMaxWaste, setRMaxWaste] = React.useState('10');
  const [rError, setRError] = React.useState<string | null>(null);

  // Create conversion form state
  const [cWhId, setCWhId] = React.useState('');
  const [cRuleId, setCRuleId] = React.useState('');
  const [cDate, setCDate] = React.useState(todayIso());
  const [cInVariantId, setCInVariantId] = React.useState('');
  const [cInQty, setCInQty] = React.useState('');
  const [cOutVariantId, setCOutVariantId] = React.useState('');
  const [cOutQty, setCOutQty] = React.useState('');
  const [cWasteQty, setCWasteQty] = React.useState('0');
  const [cNotes, setCNotes] = React.useState('');
  const [cError, setCError] = React.useState<string | null>(null);

  const warehouses = useInventoryWarehouses(true);
  const variants = useInventoryVariants(true);
  const units = useQuery({
    queryKey: ['inventory', 'units', 'lookup'],
    queryFn: async () => (await listOf<UnitOption>('/inventory/units', { pageSize: 100 })).items,
  });

  const groups = useQuery({
    queryKey: ['manufacturing', 'material-groups', groupQuery, groupQ, warehouseFilter],
    queryFn: () =>
      apiRequest<MaterialGroupView[], PageMeta>('/manufacturing/material-groups', {
        query: {
          page: groupQuery.page,
          pageSize: groupQuery.pageSize,
          sort: groupQuery.sort,
          q: groupQ || undefined,
          warehouseId: warehouseFilter || undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  const rules = useQuery({
    queryKey: ['manufacturing', 'conversion-rules'],
    queryFn: async () => (await listOf<ConversionRuleView>('/manufacturing/conversion-rules', { pageSize: 50 })).items,
  });

  const conversions = useQuery({
    queryKey: ['manufacturing', 'conversions'],
    queryFn: async () => (await listOf<MaterialConversionView>('/manufacturing/conversions', { pageSize: 50 })).items,
  });

  const createGroupMut = useMutation({
    mutationFn: () =>
      api.post('/manufacturing/material-groups', {
        code: gCode.trim(),
        name: gName.trim(),
        subcategoryName: gSubcat.trim() || undefined,
        baseUnitId: gUnitId,
        valuationMethod: gValMethod,
        notes: gNotes.trim() || undefined,
      }),
    onSuccess: async () => {
      toast.success('Material group created');
      setGroupModalOpen(false);
      setGCode('');
      setGName('');
      setGSubcat('');
      setGNotes('');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'material-groups'] });
    },
    onError: (e) => setGError(errorMessage(e)),
  });

  const addMemberMut = useMutation({
    mutationFn: () =>
      api.post(`/manufacturing/material-groups/${memberModalGroup!.id}/members`, {
        variantId: mVariantId,
        conversionFactor: mFactor.trim() || '1',
        notes: mNotes.trim() || undefined,
      }),
    onSuccess: async () => {
      toast.success('Supplier material linked to group');
      setMemberModalGroup(null);
      setMVariantId('');
      setMFactor('1');
      setMNotes('');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'material-groups'] });
    },
    onError: (e) => setMError(errorMessage(e)),
  });

  const removeMemberMut = useMutation({
    mutationFn: ({ groupId, memberId }: { groupId: string; memberId: string }) =>
      api.delete(`/manufacturing/material-groups/${groupId}/members/${memberId}`),
    onSuccess: async () => {
      toast.success('Member removed from group');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'material-groups'] });
    },
    onError: (e) => toast.error(e),
  });

  const createRuleMut = useMutation({
    mutationFn: () =>
      api.post('/manufacturing/conversion-rules', {
        code: rCode.trim(),
        name: rName.trim(),
        sourceGroupId: rSrcGroupId || undefined,
        targetGroupId: rTgtGroupId || undefined,
        yieldFactor: rYield.trim() || '1',
        maxWastagePct: rMaxWaste.trim() || '10',
      }),
    onSuccess: async () => {
      toast.success('Conversion rule created');
      setRuleModalOpen(false);
      setRCode('');
      setRName('');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'conversion-rules'] });
    },
    onError: (e) => setRError(errorMessage(e)),
  });

  const createConvMut = useMutation({
    mutationFn: () => {
      const lines: Array<{ direction: 'input' | 'output' | 'wastage'; variantId: string; qty: string }> = [
        { direction: 'input', variantId: cInVariantId, qty: cInQty.trim() },
        { direction: 'output', variantId: cOutVariantId, qty: cOutQty.trim() },
      ];
      if (Number(cWasteQty) > 0) {
        lines.push({ direction: 'wastage', variantId: cInVariantId, qty: cWasteQty.trim() });
      }
      return api.post('/manufacturing/conversions', {
        warehouseId: cWhId,
        ruleId: cRuleId || undefined,
        conversionDate: cDate,
        notes: cNotes.trim() || undefined,
        lines,
      });
    },
    onSuccess: async () => {
      toast.success('Physical conversion draft created');
      setConvModalOpen(false);
      setCInQty('');
      setCOutQty('');
      setCWasteQty('0');
      setCNotes('');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'conversions'] });
    },
    onError: (e) => setCError(errorMessage(e)),
  });

  const postConvMut = useMutation({
    mutationFn: (id: string) => api.post(`/manufacturing/conversions/${id}/post`, {}),
    onSuccess: async () => {
      toast.success('Material conversion posted to Stock Ledger & FIFO layers');
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
      await qc.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (e) => toast.error(e),
  });

  const syncFifoMut = useMutation({
    mutationFn: () => api.post<{ createdCount: number }>('/manufacturing/fifo-layers/sync-opening', {}),
    onSuccess: async (res) => {
      toast.success(`Synced ${res.data.createdCount} opening FIFO cost layer(s)`);
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'material-groups'] });
    },
    onError: (e) => toast.error(e),
  });

  const groupRows = groups.data?.data ?? [];
  const expandedGroup = groupRows.find((g) => g.id === expandedGroupId) ?? null;

  const groupColumns: Column<MaterialGroupView>[] = [
    {
      key: 'code',
      header: 'Group',
      sortKey: 'name',
      cell: (g) => (
        <button
          type="button"
          className="flex items-center gap-1.5 text-left"
          onClick={() => setExpandedGroupId((cur) => (cur === g.id ? null : g.id))}
        >
          {expandedGroupId === g.id ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
          <div>
            <p className="font-medium text-foreground">{g.name}</p>
            <p className="font-mono text-xs text-muted-foreground">
              {g.code}
              {g.subcategoryName ? ` · ${g.subcategoryName}` : ''}
            </p>
          </div>
        </button>
      ),
    },
    {
      key: 'valuation',
      header: 'Valuation',
      cell: (g) => <Badge tone={g.valuationMethod === 'fifo' ? 'info' : 'neutral'}>{g.valuationMethod.toUpperCase()}</Badge>,
    },
    {
      key: 'members',
      header: 'Linked Variants',
      className: 'text-right',
      cell: (g) => <Badge tone="neutral">{g.membersCount} item(s)</Badge>,
    },
    {
      key: 'consolidated',
      header: 'Consolidated Available',
      className: 'text-right',
      cell: (g) => (
        <div className="font-mono text-xs">
          <p className="font-semibold text-foreground">
            {formatDecimal(g.consolidatedAvailable)} {g.baseUnit.code}
          </p>
          <p className="text-muted-foreground">
            On hand {formatDecimal(g.consolidatedOnHand)} · Res {formatDecimal(g.consolidatedReserved)}
          </p>
        </div>
      ),
    },
    {
      key: 'value',
      header: 'Stock Valuation',
      className: 'text-right',
      cell: (g) => (
        <div className="font-mono text-xs">
          <p className="font-semibold">{formatMoney(g.totalValuation)}</p>
          <p className="text-muted-foreground">Avg {formatMoney(g.weightedUnitCost)} / {g.baseUnit.code}</p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (g) =>
        canManage ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setMError(null);
              setMemberModalGroup(g);
            }}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Link Material
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Consolidated Raw Material Groups */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
              Consolidated Raw Material Groups &amp; FIFO Stock
            </CardTitle>
            <CardDescription>
              Group multiple supplier-specific raw materials (e.g. Timber 2×2 from Suppliers A, B, C) into one consolidated stock pool while preserving every supplier purchase record and FIFO cost layer.
            </CardDescription>
          </div>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={syncFifoMut.isPending} onClick={() => syncFifoMut.mutate()}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Sync Opening FIFO
              </Button>
              <Button size="sm" onClick={() => { setGError(null); setGroupModalOpen(true); }}>
                <Plus className="h-4 w-4" aria-hidden="true" /> New Material Group
              </Button>
            </div>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchBox
            value={groupQ}
            onChange={(v) => {
              setGroupQ(v);
              setGroupQuery((p) => ({ ...p, page: 1 }));
            }}
            label="Search material groups"
            placeholder="Search group code or name..."
          />
          <Select
            aria-label="Filter by warehouse"
            className="sm:w-56"
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
          >
            <option value="">All warehouses</option>
            {(warehouses.data ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Consolidated material groups"
          columns={groupColumns}
          rows={groupRows}
          meta={groups.data?.meta}
          query={groupQuery}
          onQueryChange={(p) => setGroupQuery((c) => ({ ...c, ...p }))}
          loading={groups.isFetching}
          error={groups.error}
          onRetry={() => void groups.refetch()}
          rowKey={(g) => g.id}
          emptyTitle="No material groups configured"
          emptyDescription="Create a material group (e.g. Timber 2 × 2) and link supplier product variants to view consolidated stock."
        />

        {expandedGroup ? (
          <div className="border-t border-border bg-muted/20 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">
                Supplier Material Breakdown — {expandedGroup.name} ({expandedGroup.code})
              </h4>
              <span className="font-mono text-xs text-muted-foreground">
                Consolidated: <strong>{formatDecimal(expandedGroup.consolidatedAvailable)} {expandedGroup.baseUnit.code}</strong> · Valuation: <strong>{formatMoney(expandedGroup.totalValuation)}</strong>
              </span>
            </div>
            {expandedGroup.members.length === 0 ? (
              <p className="text-xs text-muted-foreground">No supplier variants linked yet. Click &ldquo;Link Material&rdquo; to add purchased items.</p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-border bg-card">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                      <th className="px-3 py-2">Purchased Material / SKU</th>
                      <th className="px-3 py-2 text-right">Factor</th>
                      <th className="px-3 py-2 text-right">On Hand</th>
                      <th className="px-3 py-2 text-right">Consolidated Avail.</th>
                      <th className="px-3 py-2 text-right">Avg Cost</th>
                      <th className="px-3 py-2 text-right">Open FIFO Lots</th>
                      {canManage ? <th className="px-3 py-2 text-right" /> : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {expandedGroup.members.map((m) => (
                      <tr key={m.id}>
                        <td className="px-3 py-2">
                          <p className="font-medium">{m.productName}</p>
                          <p className="font-mono text-muted-foreground">{m.sku} ({m.variantName})</p>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">×{formatDecimal(m.conversionFactor)}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatDecimal(m.qtyOnHand)} {m.unitCode}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">{formatDecimal(m.convertedAvailable)} {expandedGroup.baseUnit.code}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatMoney(m.avgCost)}</td>
                        <td className="px-3 py-2 text-right font-mono">{m.openFifoLayersCount}</td>
                        {canManage ? (
                          <td className="px-3 py-2 text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => removeMemberMut.mutate({ groupId: expandedGroup.id, memberId: m.id })}
                              title="Unlink material"
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </Card>

      {/* Conversion Rules & Physical Conversions */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Compatible Conversion Rules</CardTitle>
              <CardDescription>Admin-approved size/unit conversion rules with yield &amp; wastage limits.</CardDescription>
            </div>
            {canManage ? (
              <Button size="sm" variant="secondary" onClick={() => { setRError(null); setRuleModalOpen(true); }}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Rule
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {(rules.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No conversion rules defined yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border text-xs">
                {(rules.data ?? []).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 p-2.5">
                    <div>
                      <p className="font-medium">{r.name} <span className="font-mono text-muted-foreground">({r.code})</span></p>
                      <p className="text-muted-foreground">
                        {r.sourceGroup?.name ?? 'Variant'} → {r.targetGroup?.name ?? 'Variant'} · Yield ×{formatDecimal(r.yieldFactor)} · Max waste {formatDecimal(r.maxWastagePct)}%
                      </p>
                    </div>
                    <StatusBadge status={r.isActive ? 'active' : 'inactive'} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ArrowRightLeft className="h-4 w-4 text-primary" aria-hidden="true" />
                Physical Material Conversions
              </CardTitle>
              <CardDescription>Record physical resawing/cutting with input, output, and wastage.</CardDescription>
            </div>
            {canManage ? (
              <Button size="sm" onClick={() => { setCError(null); setConvModalOpen(true); }}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> New Conversion
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {(conversions.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No physical material conversions recorded yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border text-xs">
                {(conversions.data ?? []).map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                    <div>
                      <p className="font-mono font-semibold">{c.conversionNo} · {c.warehouse.code} · {formatDate(c.conversionDate)}</p>
                      <p className="text-muted-foreground">
                        In {formatMoney(c.totalInputCost)} → Out {formatMoney(c.totalOutputCost)} · Wastage {formatMoney(c.totalWastageCost)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={c.status} />
                      {canManage && c.status === 'draft' ? (
                        <Button size="sm" variant="secondary" loading={postConvMut.isPending} onClick={() => postConvMut.mutate(c.id)}>
                          Post
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Create Material Group Dialog */}
      <Dialog open={groupModalOpen} onOpenChange={setGroupModalOpen}>
        <DialogContent title="New Raw Material Group" description="Consolidate multiple supplier variants into a single raw material pool.">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createGroupMut.mutate(); }}>
            <FormError message={gError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Group Code" htmlFor="mg-code" required>
                <Input id="mg-code" required placeholder="e.g. TIMBER-2X2" value={gCode} onChange={(e) => setGCode(e.target.value)} />
              </Field>
              <Field label="Group Name" htmlFor="mg-name" required>
                <Input id="mg-name" required placeholder="e.g. Timber 2 × 2" value={gName} onChange={(e) => setGName(e.target.value)} />
              </Field>
              <Field label="Subcategory" htmlFor="mg-sub">
                <Input id="mg-sub" placeholder="e.g. Hardwood Framing" value={gSubcat} onChange={(e) => setGSubcat(e.target.value)} />
              </Field>
              <Field label="Base Unit" htmlFor="mg-unit" required>
                <Select id="mg-unit" required value={gUnitId} onChange={(e) => setGUnitId(e.target.value)}>
                  <option value="">Select unit...</option>
                  {(units.data ?? []).map((u) => (
                    <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Valuation Method" htmlFor="mg-val">
                <Select id="mg-val" value={gValMethod} onChange={(e) => setGValMethod(e.target.value as 'fifo' | 'weighted_avg')}>
                  <option value="fifo">FIFO (First-In, First-Out)</option>
                  <option value="weighted_avg">Weighted Average</option>
                </Select>
              </Field>
            </div>
            <Field label="Notes" htmlFor="mg-notes">
              <Textarea id="mg-notes" rows={2} value={gNotes} onChange={(e) => setGNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setGroupModalOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createGroupMut.isPending}>Create Group</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Link Member Variant Dialog */}
      <Dialog open={Boolean(memberModalGroup)} onOpenChange={(o) => !o && setMemberModalGroup(null)}>
        <DialogContent
          title={memberModalGroup ? `Link Supplier Material — ${memberModalGroup.name}` : 'Link Material'}
          description="Map an existing purchased raw material variant into this consolidated group."
        >
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); addMemberMut.mutate(); }}>
            <FormError message={mError} />
            <Field label="Product Variant" htmlFor="mm-var" required>
              <Select id="mm-var" required value={mVariantId} onChange={(e) => setMVariantId(e.target.value)}>
                <option value="">Select raw material variant...</option>
                {(variants.data ?? []).map((v) => (
                  <option key={v.id} value={v.id}>{v.sku} — {v.productName} ({v.unitCode})</option>
                ))}
              </Select>
            </Field>
            <Field label="Conversion Factor to Group Base Unit" htmlFor="mm-fac" required hint="1 variant unit × factor = group base units">
              <Input id="mm-fac" required className="font-mono" value={mFactor} onChange={(e) => setMFactor(e.target.value)} />
            </Field>
            <Field label="Notes" htmlFor="mm-notes">
              <Input id="mm-notes" placeholder="e.g. Supplier A 12ft lengths" value={mNotes} onChange={(e) => setMNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setMemberModalGroup(null)}>Cancel</Button>
              <Button type="submit" loading={addMemberMut.isPending}>Link Material</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Conversion Rule Dialog */}
      <Dialog open={ruleModalOpen} onOpenChange={setRuleModalOpen}>
        <DialogContent title="New Material Conversion Rule" description="Define compatible physical conversions and wastage guardrails.">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createRuleMut.mutate(); }}>
            <FormError message={rError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Rule Code" htmlFor="cr-code" required>
                <Input id="cr-code" required placeholder="e.g. T4X2-TO-2X2" value={rCode} onChange={(e) => setRCode(e.target.value)} />
              </Field>
              <Field label="Rule Name" htmlFor="cr-name" required>
                <Input id="cr-name" required placeholder="e.g. Resaw 4×2 into 2×2" value={rName} onChange={(e) => setRName(e.target.value)} />
              </Field>
              <Field label="Source Material Group" htmlFor="cr-src" required>
                <Select id="cr-src" required value={rSrcGroupId} onChange={(e) => setRSrcGroupId(e.target.value)}>
                  <option value="">Select source group...</option>
                  {groupRows.map((g) => <option key={g.id} value={g.id}>{g.code} — {g.name}</option>)}
                </Select>
              </Field>
              <Field label="Target Material Group" htmlFor="cr-tgt" required>
                <Select id="cr-tgt" required value={rTgtGroupId} onChange={(e) => setRTgtGroupId(e.target.value)}>
                  <option value="">Select target group...</option>
                  {groupRows.map((g) => <option key={g.id} value={g.id}>{g.code} — {g.name}</option>)}
                </Select>
              </Field>
              <Field label="Expected Yield Factor" htmlFor="cr-yield" required>
                <Input id="cr-yield" required className="font-mono" value={rYield} onChange={(e) => setRYield(e.target.value)} />
              </Field>
              <Field label="Max Wastage %" htmlFor="cr-waste" required>
                <Input id="cr-waste" required className="font-mono" value={rMaxWaste} onChange={(e) => setRMaxWaste(e.target.value)} />
              </Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRuleModalOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createRuleMut.isPending}>Save Rule</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Physical Conversion Dialog */}
      <Dialog open={convModalOpen} onOpenChange={setConvModalOpen}>
        <DialogContent title="Record Physical Material Conversion" description="Convert input stock into output stock while recording wastage.">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createConvMut.mutate(); }}>
            <FormError message={cError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Warehouse" htmlFor="cv-wh" required>
                <Select id="cv-wh" required value={cWhId} onChange={(e) => setCWhId(e.target.value)}>
                  <option value="">Select warehouse...</option>
                  {(warehouses.data ?? []).map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
                </Select>
              </Field>
              <Field label="Conversion Date" htmlFor="cv-date" required>
                <Input id="cv-date" type="date" required value={cDate} onChange={(e) => setCDate(e.target.value)} />
              </Field>
              <Field label="Conversion Rule (optional)" htmlFor="cv-rule" className="sm:col-span-2">
                <Select id="cv-rule" value={cRuleId} onChange={(e) => setCRuleId(e.target.value)}>
                  <option value="">None (ad-hoc)</option>
                  {(rules.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.code} — {r.name}</option>)}
                </Select>
              </Field>
              <Field label="Input Material Variant" htmlFor="cv-in-v" required>
                <Select id="cv-in-v" required value={cInVariantId} onChange={(e) => setCInVariantId(e.target.value)}>
                  <option value="">Select input material...</option>
                  {(variants.data ?? []).map((v) => <option key={v.id} value={v.id}>{v.sku} — {v.productName}</option>)}
                </Select>
              </Field>
              <Field label="Input Qty" htmlFor="cv-in-q" required>
                <Input id="cv-in-q" required className="font-mono" placeholder="0" value={cInQty} onChange={(e) => setCInQty(e.target.value)} />
              </Field>
              <Field label="Output Material Variant" htmlFor="cv-out-v" required>
                <Select id="cv-out-v" required value={cOutVariantId} onChange={(e) => setCOutVariantId(e.target.value)}>
                  <option value="">Select output material...</option>
                  {(variants.data ?? []).map((v) => <option key={v.id} value={v.id}>{v.sku} — {v.productName}</option>)}
                </Select>
              </Field>
              <Field label="Output Qty" htmlFor="cv-out-q" required>
                <Input id="cv-out-q" required className="font-mono" placeholder="0" value={cOutQty} onChange={(e) => setCOutQty(e.target.value)} />
              </Field>
              <Field label="Wastage Qty" htmlFor="cv-w-q">
                <Input id="cv-w-q" className="font-mono" placeholder="0" value={cWasteQty} onChange={(e) => setCWasteQty(e.target.value)} />
              </Field>
            </div>
            <Field label="Notes" htmlFor="cv-notes">
              <Textarea id="cv-notes" rows={2} value={cNotes} onChange={(e) => setCNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setConvModalOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createConvMut.isPending}>Create Draft Conversion</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
