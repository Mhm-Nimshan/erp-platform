'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Building2, PackageCheck, RefreshCw, Truck, X } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDateTime, formatDecimal, humanize } from '@/lib/utils';
import {
  MFG_TRANSFER_STATUSES,
  ManufacturingStatusBadge,
  formatMoney,
  useVariantLookupMap,
  useWarehouseLookupMap,
  type ManufacturingTransfer,
} from './types';

export function TransfersTab() {
  const { canAny } = useSession();
  const canManageTransfers = canAny('manufacturing.orders.manage', 'manufacturing.transfers.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const variants = useVariantLookupMap();
  const warehouses = useWarehouseLookupMap();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [statusFilter, setStatusFilter] = React.useState('');

  const transfersQuery = useQuery({
    queryKey: ['manufacturing', 'transfers', query, statusFilter],
    queryFn: () =>
      apiRequest<ManufacturingTransfer[], PageMeta>('/manufacturing/transfers', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          status: statusFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action, version }: { id: string; action: 'dispatch' | 'receive' | 'cancel'; version: number }) =>
      api.post<ManufacturingTransfer>(`/manufacturing/transfers/${id}/${action}`, { version }),
    onSuccess: (res) => {
      toast.success(res.message || 'Transfer updated');
      void qc.invalidateQueries({ queryKey: ['manufacturing'] });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => toast.error(err),
  });

  const rows = React.useMemo(() => transfersQuery.data?.data ?? [], [transfersQuery.data]);
  const summaryStats = React.useMemo(() => {
    let inTransit = 0;
    let receivedCount = 0;
    let totalTransferVal = 0;
    let totalMarginVal = 0;
    for (const t of rows) {
      if (t.status === 'in_transit') inTransit++;
      if (t.status === 'received') receivedCount++;
      if (t.status !== 'cancelled') {
        totalTransferVal += Number(t.totalTransferValue) || 0;
        totalMarginVal += Number(t.totalMargin) || 0;
      }
    }
    return { inTransit, receivedCount, totalTransferVal, totalMarginVal };
  }, [rows]);

  const columns: Column<ManufacturingTransfer>[] = [
    {
      key: 'transferNo',
      header: 'Transfer #',
      sortKey: 'transferNo',
      cell: (t) => (
        <div>
          <p className="font-mono text-xs font-semibold">{t.transferNo}</p>
          {t.workOrderNo ? <p className="font-mono text-xs text-muted-foreground">{t.workOrderNo}</p> : null}
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Product',
      cell: (t) => {
        const v = variants.map.get(t.finishedVariantId);
        const sku = t.finishedVariantSku ?? v?.sku;
        const name = t.finishedVariantName ?? v?.productName ?? t.finishedVariantId.slice(0, 8);
        return (
          <div>
            <p className="font-medium">{name}</p>
            {sku ? <p className="font-mono text-xs text-muted-foreground">{sku}</p> : null}
          </div>
        );
      },
    },
    {
      key: 'route',
      header: 'From → To (Branch / Warehouse)',
      cell: (t) => {
        const fromWh = warehouses.map.get(t.fromWarehouseId);
        const toWh = warehouses.map.get(t.toWarehouseId);
        const fromName = t.fromWarehouseName ?? fromWh?.name ?? t.fromWarehouseId.slice(0, 8);
        const toName = t.toWarehouseName ?? toWh?.name ?? t.toWarehouseId.slice(0, 8);
        const fromBranch = t.fromBranchName ?? fromWh?.branch?.name ?? null;
        const toBranch = t.toBranchName ?? toWh?.branch?.name ?? null;
        const interBranch = Boolean(fromBranch && toBranch && fromBranch !== toBranch);

        return (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-medium">
                {fromName}
                {fromBranch ? <span className="text-muted-foreground"> ({fromBranch})</span> : null}
              </span>
              <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="font-medium">
                {toName}
                {toBranch ? <span className="text-muted-foreground"> ({toBranch})</span> : null}
              </span>
            </div>
            {interBranch ? (
              <Badge tone="info" className="gap-1">
                <Building2 className="h-3 w-3" aria-hidden="true" /> Inter-Branch
              </Badge>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'qty',
      header: 'Qty',
      className: 'text-right tabular-nums font-medium',
      cell: (t) => formatDecimal(t.qty),
    },
    {
      key: 'unitCost',
      header: 'Unit Cost',
      className: 'text-right tabular-nums',
      cell: (t) => formatMoney(t.unitManufacturingCost),
    },
    {
      key: 'margin',
      header: 'Margin',
      className: 'text-right tabular-nums',
      cell: (t) =>
        t.includeMargin ? (
          <div>
            <p className="text-success">+{formatMoney(t.unitMargin)}</p>
            <p className="text-xs text-muted-foreground">
              {t.marginType === 'percent' ? `${formatDecimal(t.marginValue)}%` : 'fixed'}
            </p>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">At Cost</span>
        ),
    },
    {
      key: 'transferPrice',
      header: 'Transfer Price',
      className: 'text-right tabular-nums font-medium',
      cell: (t) => formatMoney(t.unitTransferPrice),
    },
    {
      key: 'totalValue',
      header: 'Total Value',
      className: 'text-right tabular-nums font-semibold',
      cell: (t) => (
        <div>
          <p>{formatMoney(t.totalTransferValue)}</p>
          {t.includeMargin && Number(t.totalMargin) > 0 ? (
            <p className="text-xs font-normal text-success">Margin: +{formatMoney(t.totalMargin)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      cell: (t) => (
        <div className="space-y-0.5">
          <ManufacturingStatusBadge status={t.status} />
          {t.receivedAt ? (
            <p className="text-[11px] text-muted-foreground">Rcvd {formatDateTime(t.receivedAt)}</p>
          ) : t.dispatchedAt ? (
            <p className="text-[11px] text-muted-foreground">Sent {formatDateTime(t.dispatchedAt)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (t) =>
        canManageTransfers ? (
          <div className="flex justify-end gap-1">
            {t.status === 'draft' ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={actionMutation.isPending && actionMutation.variables?.id === t.id && actionMutation.variables.action === 'dispatch'}
                  onClick={() => actionMutation.mutate({ id: t.id, action: 'dispatch', version: t.version })}
                >
                  <Truck className="h-3.5 w-3.5" aria-hidden="true" /> Dispatch
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  loading={actionMutation.isPending && actionMutation.variables?.id === t.id && actionMutation.variables.action === 'cancel'}
                  onClick={() => actionMutation.mutate({ id: t.id, action: 'cancel', version: t.version })}
                >
                  <X className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Cancel
                </Button>
              </>
            ) : null}
            {t.status === 'in_transit' ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={actionMutation.isPending && actionMutation.variables?.id === t.id && actionMutation.variables.action === 'receive'}
                  onClick={() => actionMutation.mutate({ id: t.id, action: 'receive', version: t.version })}
                >
                  <PackageCheck className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Receive
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  loading={actionMutation.isPending && actionMutation.variables?.id === t.id && actionMutation.variables.action === 'cancel'}
                  onClick={() => actionMutation.mutate({ id: t.id, action: 'cancel', version: t.version })}
                >
                  Cancel
                </Button>
              </>
            ) : null}
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Quick Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs text-muted-foreground">Total Transfers</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{transfersQuery.data?.meta?.total ?? rows.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs text-muted-foreground">In Transit (Page)</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-warning">{summaryStats.inTransit}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs text-muted-foreground">Transfer Value (Page)</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(summaryStats.totalTransferVal.toFixed(2))}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs text-muted-foreground">Included Margin (Page)</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-success">+{formatMoney(summaryStats.totalMarginVal.toFixed(2))}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-primary" aria-hidden="true" />
              Branch & Warehouse Finished-Goods Transfers
            </CardTitle>
            <CardDescription>
              Track manufactured goods transferred from production warehouses to other warehouses or branches, with optional inter-branch margin pricing.
            </CardDescription>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void transfersQuery.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
          </Button>
        </CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3">
          <Select
            aria-label="Filter transfers by status"
            className="w-44"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            {MFG_TRANSFER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
          <p className="text-xs text-muted-foreground">
            Create new transfers directly from any completed Work Order on the Work Orders tab.
          </p>
        </div>
        <DataTable
          caption="Manufacturing transfers"
          columns={columns}
          rows={transfersQuery.data?.data}
          meta={transfersQuery.data?.meta}
          query={query}
          onQueryChange={(p) => setQuery((c) => ({ ...c, ...p }))}
          loading={transfersQuery.isFetching}
          error={transfersQuery.error}
          onRetry={() => void transfersQuery.refetch()}
          rowKey={(t) => t.id}
          emptyTitle="No manufacturing transfers"
          emptyDescription="Once a work order is completed, transfer its finished goods to another warehouse or branch."
        />
      </Card>
    </div>
  );
}
