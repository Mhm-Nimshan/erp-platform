'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, Layers, ListPlus, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDecimal, humanize } from '@/lib/utils';
import { formatProductType } from '@/components/inventory/types';
import { BomBreakdownPanel } from './bom-breakdown';
import {
  COST_BASES,
  COST_TYPES,
  MARGIN_TYPES,
  ManufacturingStatusBadge,
  formatMoney,
  formatPercent,
  formatVariantLabel,
  useManufacturingBomsLookup,
  useProductionUnits,
  useVariantLookupMap,
  type BomDetail,
  type BomSummary,
  type CostBasis,
  type ManufacturingCostType,
  type MarginType,
} from './types';

interface BomLineDraft {
  componentVariantId: string;
  qtyRequired: string;
  scrapPercent: string;
  notes: string;
}

interface BomCostDraft {
  costType: ManufacturingCostType;
  description: string;
  amount: string;
  basis: CostBasis;
}

function emptyLine(): BomLineDraft {
  return { componentVariantId: '', qtyRequired: '1', scrapPercent: '0', notes: '' };
}

function emptyCostItem(): BomCostDraft {
  return { costType: 'labour', description: '', amount: '0', basis: 'per_unit' };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface GroupedBomSection<T> {
  category: string;
  items: T[];
}

function groupByCategory<T>(items: readonly T[], getCategory: (item: T) => string | null | undefined): GroupedBomSection<T>[] {
  const order: string[] = [];
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const raw = getCategory(item)?.trim();
    const key = raw && raw.length > 0 ? raw : 'Uncategorized';
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
      order.push(key);
    }
    list.push(item);
  }
  return order.map((category) => ({ category, items: buckets.get(category)! }));
}

function printBomCostSheet(bom: BomDetail, variantMap: ReadonlyMap<string, { productName: string; sku: string; unitCode: string; categoryName: string | null }>) {
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return;

  const grouped = groupByCategory(bom.lines, (l) => l.categoryName ?? variantMap.get(l.componentVariantId)?.categoryName);
  const outQty = Math.max(Number(bom.outputQty) || 1, 0.0001);

  let materialTotal = 0;
  const materialRowsHtml = grouped
    .map((sec) => {
      const header = `<tr class="cat-row"><td colspan="5">${escapeHtml(sec.category.toUpperCase())}</td></tr>`;
      const rows = sec.items
        .map((l) => {
          const v = variantMap.get(l.componentVariantId);
          const itemName = l.productName ?? l.componentVariantName ?? v?.productName ?? l.componentVariantId;
          const unit = l.unitCode ?? v?.unitCode ?? '';
          const qty = formatDecimal(l.qtyRequired);
          const scrap = Number(l.scrapPercent) > 0 ? ` (+${formatDecimal(l.scrapPercent)}%)` : '';
          const unitPrice = l.estimatedUnitCost ?? l.unitCost ?? '0';
          const lineTotal = l.estimatedLineCost ?? String((Number(l.qtyRequired) || 0) * (Number(unitPrice) || 0));
          materialTotal += Number(lineTotal) || 0;
          return `<tr>
            <td>${escapeHtml(itemName)}</td>
            <td class="c">${escapeHtml(unit)}</td>
            <td class="r">${escapeHtml(qty + scrap)}</td>
            <td class="r">${escapeHtml(formatMoney(unitPrice))}</td>
            <td class="r">${escapeHtml(formatMoney(lineTotal))}</td>
          </tr>`;
        })
        .join('');
      return header + rows;
    })
    .join('');

  let extraTotal = 0;
  const costRowsHtml = bom.costItems
    .map((c) => {
      const amt = Number(c.amount) || 0;
      const batchAmt = c.basis === 'per_batch' ? amt : amt * outQty;
      extraTotal += batchAmt;
      return `<tr class="extra-row">
        <td>${escapeHtml(c.description.toUpperCase())}</td>
        <td class="c">${escapeHtml(humanize(c.costType).toUpperCase())}</td>
        <td class="r">${c.basis === 'per_batch' ? '1' : escapeHtml(formatDecimal(bom.outputQty))}</td>
        <td class="r">${escapeHtml(formatMoney(c.amount))}</td>
        <td class="r">${escapeHtml(formatMoney(batchAmt.toFixed(2)))}</td>
      </tr>`;
    })
    .join('');

  const grandTotal = materialTotal + extraTotal;
  const unitCost = grandTotal / outQty;

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(bom.name)} — Cost Sheet</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 24px; }
    h1 { text-align: center; font-size: 20px; margin: 0 0 4px; text-transform: uppercase; letter-spacing: 0.5px; }
    .meta { text-align: center; font-size: 12px; color: #555; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #333; padding: 5px 8px; }
    th { background: #f3f4f6; text-transform: uppercase; font-weight: 700; }
    .cat-row td { background: #dcfce7; font-weight: 700; text-decoration: underline; }
    .extra-row td { background: #fef9c3; }
    .c { text-align: center; }
    .r { text-align: right; font-variant-numeric: tabular-nums; }
    .total-row td { font-weight: 700; font-size: 13px; border-top: 2px solid #111; background: #f9fafb; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(bom.name)}</h1>
  <div class="meta">BOM Code: ${escapeHtml(bom.code)} &middot; Batch Output: ${escapeHtml(formatDecimal(bom.outputQty))} &middot; Unit Cost: ${escapeHtml(formatMoney(unitCost.toFixed(2)))}</div>
  <table>
    <thead>
      <tr>
        <th style="text-align:left">Component</th>
        <th>Units</th>
        <th class="r">Qty</th>
        <th class="r">Unit Price</th>
        <th class="r">Total</th>
      </tr>
    </thead>
    <tbody>
      ${materialRowsHtml}
      ${costRowsHtml}
      <tr class="total-row">
        <td colspan="4" class="r">GRAND TOTAL (${escapeHtml(formatDecimal(bom.outputQty))} unit${outQty === 1 ? '' : 's'})</td>
        <td class="r">${escapeHtml(formatMoney(grandTotal.toFixed(2)))}</td>
      </tr>
    </tbody>
  </table>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}

export function BomsTab() {
  const { can } = useSession();
  const canManageBom = can('manufacturing.bom.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const variants = useVariantLookupMap();
  const finishedProductVariants = React.useMemo(
    () => (variants.data ?? []).filter((v) => v.productType !== 'raw_material'),
    [variants.data],
  );
  const rawMaterialVariants = React.useMemo(
    () => (variants.data ?? []).filter((v) => v.productType === 'raw_material'),
    [variants.data],
  );
  const unitItemVariants = React.useMemo(
    () => (variants.data ?? []).filter((v) => v.productType === 'semi_finished'),
    [variants.data],
  );
  const units = useProductionUnits();
  const activeBoms = useManufacturingBomsLookup();
  // Semi-finished items rarely have a catalog cost, so the live preview uses the estimate of the item's own BOM.
  const componentCost = React.useMemo(() => {
    const itemCosts = new Map<string, number>();
    for (const b of activeBoms.data ?? []) {
      if (b.estimate && !itemCosts.has(b.finishedVariantId)) itemCosts.set(b.finishedVariantId, Number(b.estimate.totalUnitCost));
    }
    return (v: { id: string; productType: string; costPrice: string } | undefined) =>
      (v?.productType === 'semi_finished' ? itemCosts.get(v.id) : undefined) ?? Number(v?.costPrice ?? 0);
  }, [activeBoms.data]);

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [activeFilter, setActiveFilter] = React.useState<string>('');
  const [unitFilter, setUnitFilter] = React.useState('');
  const [previewId, setPreviewId] = React.useState<string | null>(null);

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = React.useState(false);
  const [editingBom, setEditingBom] = React.useState<BomDetail | null>(null);
  const [name, setName] = React.useState('');
  const [finishedVariantId, setFinishedVariantId] = React.useState('');
  const [departmentId, setDepartmentId] = React.useState('');
  const [outputQty, setOutputQty] = React.useState('1');
  const [marginType, setMarginType] = React.useState<MarginType>('percent');
  const [marginValue, setMarginValue] = React.useState('20');
  const [isActive, setIsActive] = React.useState(true);
  const [notes, setNotes] = React.useState('');
  const [lines, setLines] = React.useState<BomLineDraft[]>([emptyLine()]);
  const [costItems, setCostItems] = React.useState<BomCostDraft[]>([]);
  const [formError, setFormError] = React.useState<string | null>(null);

  const bomsQuery = useQuery({
    queryKey: ['manufacturing', 'boms', query, activeFilter, unitFilter],
    queryFn: () =>
      apiRequest<BomSummary[], PageMeta>('/manufacturing/boms', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          isActive: activeFilter === '' ? undefined : activeFilter,
          departmentId: unitFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const previewQuery = useQuery({
    queryKey: ['manufacturing', 'boms', 'detail', previewId],
    enabled: Boolean(previewId),
    queryFn: async () => (await api.get<BomDetail>(`/manufacturing/boms/${previewId}`)).data,
  });

  const invalidateBoms = () => {
    void qc.invalidateQueries({ queryKey: ['manufacturing', 'boms'] });
    void qc.invalidateQueries({ queryKey: ['manufacturing', 'lookup', 'boms'] });
  };

  const openCreateModal = () => {
    setEditingBom(null);
    setName('');
    setFinishedVariantId('');
    setDepartmentId(unitFilter);
    setOutputQty('1');
    setMarginType('percent');
    setMarginValue('20');
    setIsActive(true);
    setNotes('');
    setLines([emptyLine()]);
    setCostItems([emptyCostItem()]);
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditFromDetail = (bom: BomDetail) => {
    setPreviewId(null);
    setEditingBom(bom);
    setName(bom.name);
    setFinishedVariantId(bom.finishedVariantId);
    setDepartmentId(bom.departmentId ?? '');
    setOutputQty(formatDecimal(bom.outputQty));
    setMarginType(bom.marginType);
    setMarginValue(formatDecimal(bom.marginValue));
    setIsActive(bom.isActive);
    setNotes(bom.notes ?? '');
    setLines(
      bom.lines.length > 0
        ? bom.lines.map((l) => ({
            componentVariantId: l.componentVariantId,
            qtyRequired: formatDecimal(l.qtyRequired),
            scrapPercent: formatDecimal(l.scrapPercent),
            notes: l.notes ?? '',
          }))
        : [emptyLine()],
    );
    setCostItems(
      bom.costItems.map((c) => ({
        costType: c.costType,
        description: c.description,
        amount: formatDecimal(c.amount),
        basis: c.basis,
      })),
    );
    setFormError(null);
    setEditorOpen(true);
  };

  const openCloneFromDetail = (bom: BomDetail) => {
    setPreviewId(null);
    setEditingBom(null);
    setName(`${bom.name} (Copy)`);
    setFinishedVariantId('');
    setDepartmentId(bom.departmentId ?? '');
    setOutputQty(formatDecimal(bom.outputQty));
    setMarginType(bom.marginType);
    setMarginValue(formatDecimal(bom.marginValue));
    setIsActive(true);
    setNotes(bom.notes ?? '');
    setLines(
      bom.lines.length > 0
        ? bom.lines.map((l) => ({
            componentVariantId: l.componentVariantId,
            qtyRequired: formatDecimal(l.qtyRequired),
            scrapPercent: formatDecimal(l.scrapPercent),
            notes: l.notes ?? '',
          }))
        : [emptyLine()],
    );
    setCostItems(
      bom.costItems.map((c) => ({
        costType: c.costType,
        description: c.description,
        amount: formatDecimal(c.amount),
        basis: c.basis,
      })),
    );
    setFormError(null);
    setEditorOpen(true);
  };

  const loadAllRawMaterials = () => {
    const existingIds = new Set(lines.map((l) => l.componentVariantId).filter(Boolean));
    const remaining = [...rawMaterialVariants]
      .filter((v) => !existingIds.has(v.id))
      .sort((a, b) => (a.categoryName ?? 'zzz').localeCompare(b.categoryName ?? 'zzz') || a.productName.localeCompare(b.productName));
    if (remaining.length === 0) {
      toast.info('All raw materials are already listed in this BOM.');
      return;
    }
    setLines((curr) => [
      ...curr.filter((l) => l.componentVariantId),
      ...remaining.map((v) => ({
        componentVariantId: v.id,
        qtyRequired: '',
        scrapPercent: '0',
        notes: '',
      })),
    ]);
  };

  const loadForEdit = useMutation({
    mutationFn: async (id: string) => (await api.get<BomDetail>(`/manufacturing/boms/${id}`)).data,
    onSuccess: (bom) => openEditFromDetail(bom),
    onError: (err) => toast.error(err),
  });

  const loadForClone = useMutation({
    mutationFn: async (id: string) => (await api.get<BomDetail>(`/manufacturing/boms/${id}`)).data,
    onSuccess: (bom) => openCloneFromDetail(bom),
    onError: (err) => toast.error(err),
  });

  const saveBom = useMutation({
    mutationFn: async () => {
      const cleanedLines = lines
        .filter((l) => l.componentVariantId && Number(l.qtyRequired) > 0)
        .map((l) => ({
          componentVariantId: l.componentVariantId,
          qtyRequired: l.qtyRequired.trim(),
          scrapPercent: l.scrapPercent.trim() || '0',
          notes: l.notes.trim() || undefined,
        }));
      if (cleanedLines.length === 0) {
        throw new Error('Enter a quantity greater than 0 for at least one component.');
      }

      const cleanedCosts = costItems
        .filter((c) => c.description.trim().length > 0)
        .map((c) => ({
          costType: c.costType,
          description: c.description.trim(),
          amount: c.amount.trim() || '0',
          basis: c.basis,
        }));

      if (editingBom) {
        return api.patch<BomDetail>(`/manufacturing/boms/${editingBom.id}`, {
          version: editingBom.version,
          name: name.trim(),
          departmentId: departmentId || null,
          outputQty: outputQty.trim() || '1',
          marginType,
          marginValue: marginValue.trim() || '0',
          isActive,
          notes: notes.trim() || undefined,
          lines: cleanedLines,
          costItems: cleanedCosts,
        });
      }

      return api.post<BomDetail>('/manufacturing/boms', {
        name: name.trim(),
        finishedVariantId,
        departmentId: departmentId || undefined,
        outputQty: outputQty.trim() || '1',
        marginType,
        marginValue: marginValue.trim() || '0',
        notes: notes.trim() || undefined,
        lines: cleanedLines,
        costItems: cleanedCosts,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message || (editingBom ? 'BOM updated' : 'BOM created'));
      setEditorOpen(false);
      setEditingBom(null);
      setFormError(null);
      invalidateBoms();
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const outputIsUnitItem = variants.map.get(finishedVariantId)?.productType === 'semi_finished';

  // Live preview estimate inside create/edit modal
  const liveEstimate = React.useMemo(() => {
    const out = Math.max(Number(outputQty) || 1, 0.0001);
    let batchMaterial = 0;
    for (const l of lines) {
      if (!l.componentVariantId) continue;
      const variant = variants.map.get(l.componentVariantId);
      const unitCost = componentCost(variant);
      const qty = Number(l.qtyRequired) || 0;
      const scrap = Number(l.scrapPercent) || 0;
      batchMaterial += qty * (1 + scrap / 100) * unitCost;
    }
    const materialPerUnit = batchMaterial / out;

    let additionalPerUnit = 0;
    for (const c of costItems) {
      const amt = Number(c.amount) || 0;
      additionalPerUnit += c.basis === 'per_batch' ? amt / out : amt;
    }

    const totalUnitCost = materialPerUnit + additionalPerUnit;
    const mv = Number(marginValue) || 0;
    const unitMargin = marginType === 'percent' ? totalUnitCost * (mv / 100) : mv;
    const sellingPrice = totalUnitCost + unitMargin;
    const effectivePct = totalUnitCost > 0 ? (unitMargin / totalUnitCost) * 100 : 0;

    return {
      materialPerUnit: materialPerUnit.toFixed(2),
      additionalPerUnit: additionalPerUnit.toFixed(2),
      totalUnitCost: totalUnitCost.toFixed(2),
      unitMargin: unitMargin.toFixed(2),
      sellingPrice: sellingPrice.toFixed(2),
      effectivePct: effectivePct.toFixed(2),
    };
  }, [lines, costItems, outputQty, marginType, marginValue, variants.map, componentCost]);

  const columns: Column<BomSummary>[] = [
    {
      key: 'code',
      header: 'BOM Code',
      sortKey: 'code',
      cell: (b) => <span className="font-mono text-xs font-medium">{b.code}</span>,
    },
    {
      key: 'name',
      header: 'Name',
      sortKey: 'name',
      cell: (b) => (
        <div>
          <p className="font-medium">{b.name}</p>
          <p className="text-xs text-muted-foreground">
            Output: {formatDecimal(b.outputQty)} · {b.lines?.length ?? b.linesCount ?? 0} components · {b.costItems?.length ?? b.costItemsCount ?? 0} costs
          </p>
        </div>
      ),
    },
    {
      key: 'finished',
      header: 'Output Item',
      cell: (b) => {
        const v = variants.map.get(b.finishedVariantId);
        const sku = b.finishedVariant?.sku ?? b.finishedVariantSku ?? v?.sku;
        const label = b.finishedVariant?.productName ?? b.finishedVariantName ?? (v ? v.productName : b.finishedVariantId.slice(0, 8));
        return (
          <div>
            <p className="text-sm font-medium">{label}</p>
            {sku ? <p className="font-mono text-xs text-muted-foreground">{sku}</p> : null}
          </div>
        );
      },
    },
    {
      key: 'unit',
      header: 'Production Unit',
      cell: (b) => (b.department ? <Badge tone="info">{b.department.name}</Badge> : <span className="text-muted-foreground">-</span>),
    },
    {
      key: 'unitCost',
      header: 'Est. Unit Cost',
      className: 'text-right tabular-nums',
      cell: (b) => (b.estimate ? formatMoney(b.estimate.totalUnitCost) : '-'),
    },
    {
      key: 'margin',
      header: 'Margin',
      className: 'text-right tabular-nums',
      cell: (b) => (
        <div className="text-right">
          <p>{b.marginType === 'percent' ? `${formatDecimal(b.marginValue)}%` : formatMoney(b.marginValue)}</p>
          {b.estimate ? <p className="text-xs text-muted-foreground">+{formatMoney(b.estimate.unitMargin)}/unit</p> : null}
        </div>
      ),
    },
    {
      key: 'selling',
      header: 'Suggested Price',
      className: 'text-right tabular-nums font-medium',
      cell: (b) => (b.estimate ? formatMoney(b.estimate.suggestedSellingPrice) : '-'),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (b) => <ManufacturingStatusBadge status={b.isActive ? 'active' : 'inactive'} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (b) => (
        <div className="flex justify-end gap-1">
          <Button variant="secondary" size="sm" onClick={() => setPreviewId(b.id)}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" /> View
          </Button>
          {canManageBom ? (
            <>
              <Button variant="ghost" size="sm" loading={loadForClone.isPending && loadForClone.variables === b.id} onClick={() => loadForClone.mutate(b.id)}>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Clone
              </Button>
              <Button variant="ghost" size="sm" loading={loadForEdit.isPending && loadForEdit.variables === b.id} onClick={() => loadForEdit.mutate(b.id)}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
              </Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-primary" aria-hidden="true" />
              Bills of Materials (BOM)
            </CardTitle>
            <CardDescription>
              Define what each production unit makes, then combine unit items and raw materials into final products, with scrap allowance, direct manufacturing costs, and profit margin targets.
            </CardDescription>
          </div>
          {canManageBom ? (
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New BOM
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
          <Select
            aria-label="Filter BOMs by status"
            className="w-40"
            value={activeFilter}
            onChange={(e) => {
              setActiveFilter(e.target.value);
              setQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All BOMs</option>
            <option value="true">Active only</option>
            <option value="false">Inactive only</option>
          </Select>
          <Select
            aria-label="Filter BOMs by production unit"
            className="w-52"
            value={unitFilter}
            onChange={(e) => {
              setUnitFilter(e.target.value);
              setQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All production units</option>
            {(units.data ?? []).map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Bills of Materials"
          columns={columns}
          rows={bomsQuery.data?.data}
          meta={bomsQuery.data?.meta}
          query={query}
          onQueryChange={(p) => setQuery((c) => ({ ...c, ...p }))}
          loading={bomsQuery.isFetching}
          error={bomsQuery.error}
          onRetry={() => void bomsQuery.refetch()}
          rowKey={(b) => b.id}
          emptyTitle="No Bills of Materials yet"
          emptyDescription="Create a BOM to link components, direct production costs, and target margins to a unit item or complete product."
          emptyAction={
            canManageBom ? (
              <Button size="sm" onClick={openCreateModal}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Create first BOM
              </Button>
            ) : undefined
          }
        />
      </Card>

      {/* BOM Detail Preview Modal */}
      <Dialog open={Boolean(previewId)} onOpenChange={(open) => !open && setPreviewId(null)}>
        <DialogContent
          title={previewQuery.data ? `${previewQuery.data.code} — ${previewQuery.data.name}` : 'BOM Details'}
          description="Cost breakdown, raw material recipe, and suggested selling price estimate."
          className="max-w-3xl"
        >
          {previewQuery.isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : previewQuery.isError ? (
            <ErrorState error={previewQuery.error} onRetry={() => void previewQuery.refetch()} />
          ) : previewQuery.data ? (
            <div className="space-y-5">
              {/* Header Info */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
                <div>
                  <span className="text-muted-foreground">Output Item: </span>
                  <span className="font-medium">
                    {previewQuery.data.finishedVariant?.productName ??
                      previewQuery.data.finishedVariantName ??
                      variants.map.get(previewQuery.data.finishedVariantId)?.productName ??
                      previewQuery.data.finishedVariantId}
                  </span>
                  {(previewQuery.data.finishedVariant?.sku ?? previewQuery.data.finishedVariantSku) ? (
                    <span className="ml-1.5 font-mono text-xs text-muted-foreground">
                      ({previewQuery.data.finishedVariant?.sku ?? previewQuery.data.finishedVariantSku})
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {previewQuery.data.department ? <Badge>{previewQuery.data.department.name}</Badge> : null}
                  <Badge tone="info">Batch Output: {formatDecimal(previewQuery.data.outputQty)}</Badge>
                  <ManufacturingStatusBadge status={previewQuery.data.isActive ? 'active' : 'inactive'} />
                </div>
              </div>

              {/* Cost & Margin Estimate Strip */}
              {previewQuery.data.estimate ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                  <div className="rounded-md border border-border p-2.5">
                    <p className="text-xs text-muted-foreground">Material / Unit</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatMoney(previewQuery.data.estimate.materialCostPerUnit)}</p>
                  </div>
                  <div className="rounded-md border border-border p-2.5">
                    <p className="text-xs text-muted-foreground">Direct Cost / Unit</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatMoney(previewQuery.data.estimate.additionalCostPerUnit)}</p>
                  </div>
                  <div className="rounded-md border border-border bg-muted/40 p-2.5">
                    <p className="text-xs text-muted-foreground">Total Unit Cost</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatMoney(previewQuery.data.estimate.totalUnitCost)}</p>
                  </div>
                  <div className="rounded-md border border-border p-2.5">
                    <p className="text-xs text-muted-foreground">Unit Margin</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-success">+{formatMoney(previewQuery.data.estimate.unitMargin)}</p>
                  </div>
                  <div className="rounded-md border border-primary/30 bg-primary/5 p-2.5">
                    <p className="text-xs text-muted-foreground">Suggested Price</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums text-primary">{formatMoney(previewQuery.data.estimate.suggestedSellingPrice)}</p>
                  </div>
                  <div className="rounded-md border border-border p-2.5">
                    <p className="text-xs text-muted-foreground">Effective Margin</p>
                    <p className="mt-0.5 text-sm font-semibold tabular-nums">{formatPercent(previewQuery.data.estimate.effectiveMarginPercent)}</p>
                  </div>
                </div>
              ) : null}

              {/* Category-Grouped Cost Sheet Table */}
              <div>
                <h3 className="mb-2 text-sm font-semibold">Cost Sheet — Components ({previewQuery.data.lines.length})</h3>
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                        <th className="px-3 py-2 font-medium">Component</th>
                        <th className="px-3 py-2 text-center font-medium">Units</th>
                        <th className="px-3 py-2 text-right font-medium">Qty</th>
                        <th className="px-3 py-2 text-right font-medium">Unit Price</th>
                        <th className="px-3 py-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupByCategory(
                        previewQuery.data.lines,
                        (l) => l.categoryName ?? variants.map.get(l.componentVariantId)?.categoryName,
                      ).map((section) => (
                        <React.Fragment key={section.category}>
                          <tr className="border-b border-border bg-success/10">
                            <td colSpan={5} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-foreground">
                              {section.category}
                            </td>
                          </tr>
                          {section.items.map((l) => {
                            const v = variants.map.get(l.componentVariantId);
                            const unitCode = l.unitCode ?? v?.unitCode ?? '-';
                            const unitCost = l.estimatedUnitCost ?? l.unitCost ?? v?.costPrice ?? '0';
                            const lineTotal =
                              l.estimatedLineCost ??
                              String((Number(l.qtyRequired) || 0) * (1 + (Number(l.scrapPercent) || 0) / 100) * (Number(unitCost) || 0));
                            return (
                              <tr key={l.id} className="border-b border-border last:border-0">
                                <td className="px-3 py-2">
                                  <span className="font-medium">{l.productName ?? l.componentVariantName ?? v?.productName ?? l.componentVariantId}</span>
                                  {l.sku ?? l.componentVariantSku ?? v?.sku ? (
                                    <span className="ml-1.5 font-mono text-xs text-muted-foreground">{l.sku ?? l.componentVariantSku ?? v?.sku}</span>
                                  ) : null}
                                  {l.productType === 'semi_finished' ? (
                                    <span className="ml-1.5">
                                      <Badge tone="info">{formatProductType(l.productType)}</Badge>
                                    </span>
                                  ) : null}
                                  {l.notes ? <p className="text-xs text-muted-foreground">{l.notes}</p> : null}
                                </td>
                                <td className="px-3 py-2 text-center text-xs uppercase text-muted-foreground">{unitCode}</td>
                                <td className="px-3 py-2 text-right tabular-nums">
                                  {formatDecimal(l.qtyRequired)}
                                  {Number(l.scrapPercent) > 0 ? (
                                    <span className="ml-1 text-xs text-muted-foreground">(+{formatDecimal(l.scrapPercent)}%)</span>
                                  ) : null}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums">{formatMoney(unitCost)}</td>
                                <td className="px-3 py-2 text-right font-medium tabular-nums">{formatMoney(lineTotal)}</td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {previewQuery.data.lines.some((l) => l.productType === 'semi_finished') ? (
                <BomBreakdownPanel key={previewQuery.data.id} bomId={previewQuery.data.id} />
              ) : null}

              {/* Manufacturing Cost Items Table */}
              <div>
                <h3 className="mb-2 text-sm font-semibold">Standard Manufacturing Costs ({previewQuery.data.costItems.length})</h3>
                {previewQuery.data.costItems.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No additional direct or overhead cost items configured.</p>
                ) : (
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                          <th className="px-3 py-2 font-medium">Type</th>
                          <th className="px-3 py-2 font-medium">Description</th>
                          <th className="px-3 py-2 font-medium">Basis</th>
                          <th className="px-3 py-2 text-right font-medium">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewQuery.data.costItems.map((c) => (
                          <tr key={c.id} className="border-b border-border last:border-0">
                            <td className="px-3 py-2">
                              <Badge>{humanize(c.costType)}</Badge>
                            </td>
                            <td className="px-3 py-2">{c.description}</td>
                            <td className="px-3 py-2 text-xs text-muted-foreground">{humanize(c.basis)}</td>
                            <td className="px-3 py-2 text-right font-medium tabular-nums">{formatMoney(c.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {previewQuery.data.notes ? (
                <div className="rounded-md border border-border bg-muted/20 p-3 text-sm">
                  <span className="font-medium">Notes: </span>
                  <span className="text-muted-foreground">{previewQuery.data.notes}</span>
                </div>
              ) : null}

              <DialogFooter>
                <Button variant="secondary" onClick={() => setPreviewId(null)}>
                  Close
                </Button>
                <Button variant="secondary" onClick={() => printBomCostSheet(previewQuery.data, variants.map)}>
                  <Printer className="h-4 w-4" aria-hidden="true" /> Print Cost Sheet
                </Button>
                {canManageBom ? (
                  <>
                    <Button variant="secondary" onClick={() => openCloneFromDetail(previewQuery.data)}>
                      <Copy className="h-4 w-4" aria-hidden="true" /> Clone as Template
                    </Button>
                    <Button onClick={() => openEditFromDetail(previewQuery.data)}>
                      <Pencil className="h-4 w-4" aria-hidden="true" /> Edit BOM
                    </Button>
                  </>
                ) : null}
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Create / Edit BOM Modal */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent
          title={editingBom ? `Edit BOM — ${editingBom.code}` : 'Create Bill of Materials'}
          description="Configure the output item, its production unit, components, manufacturing costs, and profit margin."
          className="max-w-3xl"
        >
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              saveBom.mutate();
            }}
          >
            <FormError message={formError} />

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="BOM Name" htmlFor="bom-name" required>
                <Input id="bom-name" required placeholder="e.g. Standard Widget Assembly" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Output Item" htmlFor="bom-finished" required hint="A semi-finished item made by one unit, or a complete product">
                <Select
                  id="bom-finished"
                  required
                  disabled={Boolean(editingBom)}
                  value={finishedVariantId}
                  onChange={(e) => setFinishedVariantId(e.target.value)}
                >
                  <option value="">Select output item...</option>
                  {finishedProductVariants.map((v) => (
                    <option key={v.id} value={v.id}>
                      [{formatProductType(v.productType)}] {formatVariantLabel(v)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <Field
              label="Production Unit"
              htmlFor="bom-unit"
              required={outputIsUnitItem}
              hint={units.data?.length === 0 ? 'No units yet. Add them under Settings → Production Units.' : 'The unit that makes this item'}
            >
              <Select id="bom-unit" required={outputIsUnitItem} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                <option value="">{outputIsUnitItem ? 'Select production unit...' : 'Not assigned'}</option>
                {editingBom?.department && !(units.data ?? []).some((u) => u.id === editingBom.department?.id) ? (
                  <option value={editingBom.department.id}>{editingBom.department.name} (inactive)</option>
                ) : null}
                {(units.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Batch Output Qty" htmlFor="bom-output" required hint="Finished units per BOM batch">
                <Input id="bom-output" type="number" step="any" min="0.0001" required value={outputQty} onChange={(e) => setOutputQty(e.target.value)} />
              </Field>
              <Field label="Margin Type" htmlFor="bom-margin-type" required>
                <Select id="bom-margin-type" value={marginType} onChange={(e) => setMarginType(e.target.value as MarginType)}>
                  {MARGIN_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t === 'percent' ? 'Percentage (%)' : 'Fixed Amount per Unit'}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={marginType === 'percent' ? 'Margin (%)' : 'Fixed Margin / Unit'} htmlFor="bom-margin-val" required>
                <Input id="bom-margin-val" type="number" step="any" min="0" required value={marginValue} onChange={(e) => setMarginValue(e.target.value)} />
              </Field>
            </div>

            {editingBom ? (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                <span>BOM is active and available for new work orders</span>
              </label>
            ) : null}

            {/* Component Lines */}
            <div className="space-y-2 rounded-md border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Components</h3>
                  <p className="text-xs text-muted-foreground">
                    Add raw materials and semi-finished items made by other units. Leave Qty blank or 0 to skip unused checklist items on save.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="secondary" size="sm" onClick={loadAllRawMaterials}>
                    <ListPlus className="h-3.5 w-3.5" aria-hidden="true" /> Load All Raw Materials
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setLines((c) => [...c, emptyLine()])}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Component
                  </Button>
                </div>
              </div>
              {rawMaterialVariants.length + unitItemVariants.length === 0 ? (
                <p className="rounded-md border border-warning/40 bg-warning/10 p-2.5 text-xs text-muted-foreground">
                  No component products found. Go to <strong>Inventory → Catalog</strong> and create or mark products as <strong>Raw Material</strong> first.
                </p>
              ) : null}
              <div className="space-y-2">
                {lines.map((l, idx) => {
                  const selectedVariant = l.componentVariantId ? variants.map.get(l.componentVariantId) : undefined;
                  const qtyNum = Number(l.qtyRequired) || 0;
                  const scrapNum = Number(l.scrapPercent) || 0;
                  const lineTotal = selectedVariant && qtyNum > 0 ? qtyNum * (1 + scrapNum / 100) * componentCost(selectedVariant) : 0;
                  return (
                    <div key={idx} className="grid items-center gap-2 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <Select
                          aria-label={`Component ${idx + 1}`}
                          value={l.componentVariantId}
                          onChange={(e) => setLines((c) => c.map((x, i) => (i === idx ? { ...x, componentVariantId: e.target.value } : x)))}
                        >
                          <option value="">Select component...</option>
                          {[
                            { label: 'Semi-finished items', options: unitItemVariants.filter((v) => v.id !== finishedVariantId) },
                            { label: 'Raw materials', options: rawMaterialVariants },
                          ].map((group) =>
                            group.options.length > 0 ? (
                              <optgroup key={group.label} label={group.label}>
                                {group.options.map((v) => (
                                  <option key={v.id} value={v.id}>
                                    {v.categoryName ? `[${v.categoryName}] ` : ''}
                                    {v.sku} — {v.productName} ({v.unitCode}, {formatMoney(componentCost(v))})
                                  </option>
                                ))}
                              </optgroup>
                            ) : null,
                          )}
                        </Select>
                      </div>
                      <div className="sm:col-span-2">
                        <Input
                          aria-label={`Component ${idx + 1} quantity`}
                          type="number"
                          step="any"
                          min="0"
                          placeholder={selectedVariant ? `Qty (${selectedVariant.unitCode})` : 'Qty'}
                          value={l.qtyRequired}
                          onChange={(e) => setLines((c) => c.map((x, i) => (i === idx ? { ...x, qtyRequired: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Input
                          aria-label={`Component ${idx + 1} scrap percent`}
                          type="number"
                          step="any"
                          min="0"
                          max="100"
                          placeholder="Scrap %"
                          value={l.scrapPercent}
                          onChange={(e) => setLines((c) => c.map((x, i) => (i === idx ? { ...x, scrapPercent: e.target.value } : x)))}
                        />
                      </div>
                      <div className="text-right text-xs tabular-nums text-muted-foreground sm:col-span-2">
                        {lineTotal > 0 ? <span className="font-medium text-foreground">{formatMoney(lineTotal.toFixed(2))}</span> : <span>Skipped</span>}
                      </div>
                      <div className="flex items-center justify-end sm:col-span-1">
                        {lines.length > 1 ? (
                          <Button variant="ghost" size="sm" aria-label="Remove material" onClick={() => setLines((c) => c.filter((_, i) => i !== idx))}>
                            <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Manufacturing Cost Items */}
            <div className="space-y-2 rounded-md border border-border p-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Manufacturing Cost Items</h3>
                  <p className="text-xs text-muted-foreground">Labour, overhead, packaging, utility, or machine expenses.</p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setCostItems((c) => [...c, emptyCostItem()])}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Cost Item
                </Button>
              </div>
              {costItems.length === 0 ? (
                <p className="text-xs text-muted-foreground">No extra cost items added. Click &ldquo;Add Cost Item&rdquo; to include labour or overhead.</p>
              ) : (
                <div className="space-y-2">
                  {costItems.map((c, idx) => (
                    <div key={idx} className="grid gap-2 sm:grid-cols-12">
                      <div className="sm:col-span-3">
                        <Select
                          aria-label={`Cost ${idx + 1} type`}
                          value={c.costType}
                          onChange={(e) => setCostItems((list) => list.map((x, i) => (i === idx ? { ...x, costType: e.target.value as ManufacturingCostType } : x)))}
                        >
                          {COST_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {humanize(t)}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="sm:col-span-4">
                        <Input
                          aria-label={`Cost ${idx + 1} description`}
                          placeholder="Description (e.g. Assembly labour)"
                          value={c.description}
                          onChange={(e) => setCostItems((list) => list.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Input
                          aria-label={`Cost ${idx + 1} amount`}
                          type="number"
                          step="any"
                          min="0"
                          placeholder="Amount"
                          value={c.amount}
                          onChange={(e) => setCostItems((list) => list.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Select
                          aria-label={`Cost ${idx + 1} basis`}
                          value={c.basis}
                          onChange={(e) => setCostItems((list) => list.map((x, i) => (i === idx ? { ...x, basis: e.target.value as CostBasis } : x)))}
                        >
                          {COST_BASES.map((b) => (
                            <option key={b} value={b}>
                              {humanize(b)}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="flex items-center justify-end sm:col-span-1">
                        <Button variant="ghost" size="sm" aria-label="Remove cost item" onClick={() => setCostItems((list) => list.filter((_, i) => i !== idx))}>
                          <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Live Cost & Margin Estimator */}
            <Card className="bg-muted/30">
              <CardContent className="py-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Live Unit Cost & Margin Preview</p>
                <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
                  <div>
                    <p className="text-xs text-muted-foreground">Material / Unit</p>
                    <p className="font-semibold tabular-nums">{formatMoney(liveEstimate.materialPerUnit)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Direct / Unit</p>
                    <p className="font-semibold tabular-nums">{formatMoney(liveEstimate.additionalPerUnit)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Total Unit Cost</p>
                    <p className="font-semibold tabular-nums">{formatMoney(liveEstimate.totalUnitCost)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Unit Margin ({liveEstimate.effectivePct}%)</p>
                    <p className="font-semibold tabular-nums text-success">+{formatMoney(liveEstimate.unitMargin)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Suggested Selling</p>
                    <p className="font-semibold tabular-nums text-primary">{formatMoney(liveEstimate.sellingPrice)}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Field label="Notes" htmlFor="bom-notes">
              <Textarea id="bom-notes" placeholder="Production instructions or BOM notes..." value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>

            <DialogFooter>
              <Button variant="secondary" onClick={() => setEditorOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saveBom.isPending}>
                {editingBom ? 'Save Changes' : 'Create BOM'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
