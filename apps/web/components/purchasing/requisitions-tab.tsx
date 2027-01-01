'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, Check, FileSpreadsheet, Plus, Scale, Send, Trash2, X } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { type ProductType } from '@/components/inventory/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatMoney, humanize } from '@/lib/utils';
import {
  REQUISITION_STATUSES,
  RFQ_STATUSES,
  formatPurchasingVariantLabel,
  useSuppliersLookup,
  useVariantsLookup,
  type PurchaseRequisition,
  type Rfq,
  type RfqComparison,
} from './types';

interface ReqLineDraft {
  variantId: string;
  description: string;
  qty: string;
  estimatedUnitCost: string;
}

interface QuoteLineDraft {
  variantId: string;
  description: string;
  qty: string;
  unitCost: string;
}

export function RequisitionsTab() {
  const { can } = useSession();
  const canCreateReq = can('procurement.requisitions.create');
  const canApproveReq = can('procurement.requisitions.approve');
  const canManagePo = can('procurement.po.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const variants = useVariantsLookup();
  const suppliers = useSuppliersLookup();
  const variantMap = React.useMemo(() => new Map((variants.data ?? []).map((v) => [v.id, v])), [variants.data]);

  // --- Requisitions state ---
  const [reqQuery, setReqQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [reqQ, setReqQ] = React.useState('');
  const [reqStatus, setReqStatus] = React.useState('');
  const [reqOpen, setReqOpen] = React.useState(false);
  const [itemTypeFilter, setItemTypeFilter] = React.useState<'' | ProductType>('');
  const filteredVariants = React.useMemo(
    () => (variants.data ?? []).filter((v) => !itemTypeFilter || v.productType === itemTypeFilter),
    [variants.data, itemTypeFilter],
  );
  const [reqNeededBy, setReqNeededBy] = React.useState('');
  const [reqJustification, setReqJustification] = React.useState('');
  const [reqLines, setReqLines] = React.useState<ReqLineDraft[]>([{ variantId: '', description: '', qty: '1', estimatedUnitCost: '0' }]);
  const [reqError, setReqError] = React.useState<string | null>(null);

  // --- RFQs state ---
  const [rfqQuery, setRfqQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [rfqQ, setRfqQ] = React.useState('');
  const [rfqStatus, setRfqStatus] = React.useState('');
  const [rfqOpen, setRfqOpen] = React.useState(false);
  const [rfqTitle, setRfqTitle] = React.useState('');
  const [rfqDueDate, setRfqDueDate] = React.useState('');
  const [rfqReqId, setRfqReqId] = React.useState('');
  const [rfqItems, setRfqItems] = React.useState<{ variantId: string; description: string; qty: string }[]>([
    { variantId: '', description: '', qty: '1' },
  ]);
  const [rfqError, setRfqError] = React.useState<string | null>(null);

  // --- Quotation modal ---
  const [quoteRfq, setQuoteRfq] = React.useState<Rfq | null>(null);
  const [quoteSupplierId, setQuoteSupplierId] = React.useState('');
  const [quoteRef, setQuoteRef] = React.useState('');
  const [quoteCurrency, setQuoteCurrency] = React.useState('USD');
  const [quoteLeadDays, setQuoteLeadDays] = React.useState('');
  const [quoteValidUntil, setQuoteValidUntil] = React.useState('');
  const [quoteLines, setQuoteLines] = React.useState<QuoteLineDraft[]>([]);
  const [quoteError, setQuoteError] = React.useState<string | null>(null);

  // --- Compare & Award modal ---
  const [compareRfq, setCompareRfq] = React.useState<Rfq | null>(null);

  const reqList = useQuery({
    queryKey: ['procurement', 'requisitions', reqQuery, reqQ, reqStatus],
    queryFn: () =>
      apiRequest<PurchaseRequisition[], PageMeta>('/procurement/requisitions', {
        query: {
          page: reqQuery.page,
          pageSize: reqQuery.pageSize,
          sort: reqQuery.sort,
          q: reqQ || undefined,
          status: reqStatus || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const approvedReqs = useQuery({
    queryKey: ['procurement', 'requisitions', 'approved-lookup'],
    enabled: rfqOpen,
    queryFn: () => apiRequest<PurchaseRequisition[], PageMeta>('/procurement/requisitions', { query: { pageSize: 100, status: 'approved' } }),
  });

  const rfqList = useQuery({
    queryKey: ['procurement', 'rfqs', rfqQuery, rfqQ, rfqStatus],
    queryFn: () =>
      apiRequest<Rfq[], PageMeta>('/procurement/rfqs', {
        query: {
          page: rfqQuery.page,
          pageSize: rfqQuery.pageSize,
          sort: rfqQuery.sort,
          q: rfqQ || undefined,
          status: rfqStatus || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const comparison = useQuery({
    queryKey: ['procurement', 'rfqs', compareRfq?.id, 'compare'],
    enabled: !!compareRfq,
    queryFn: async () => (await api.get<RfqComparison>(`/procurement/rfqs/${compareRfq!.id}/compare`)).data,
  });

  const invalidateReqs = () => void qc.invalidateQueries({ queryKey: ['procurement', 'requisitions'] });
  const invalidateRfqs = () => void qc.invalidateQueries({ queryKey: ['procurement', 'rfqs'] });

  const createReq = useMutation({
    mutationFn: () =>
      api.post<PurchaseRequisition>('/procurement/requisitions', {
        neededBy: reqNeededBy || undefined,
        justification: reqJustification.trim() || undefined,
        lines: reqLines.map((l) => ({
          variantId: l.variantId,
          description: l.description.trim() || undefined,
          qty: l.qty.trim(),
          estimatedUnitCost: l.estimatedUnitCost.trim() || '0',
        })),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setReqOpen(false);
      setReqError(null);
      setReqNeededBy('');
      setReqJustification('');
      setReqLines([{ variantId: '', description: '', qty: '1', estimatedUnitCost: '0' }]);
      invalidateReqs();
    },
    onError: (err) => setReqError(errorMessage(err)),
  });

  const reqAction = useMutation({
    mutationFn: ({ id, action, version }: { id: string; action: 'submit' | 'approve' | 'reject' | 'cancel'; version: number }) =>
      api.post<PurchaseRequisition>(`/procurement/requisitions/${id}/${action}`, { version }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateReqs();
    },
    onError: (err) => toast.error(err),
  });

  const createRfq = useMutation({
    mutationFn: () =>
      api.post<Rfq>('/procurement/rfqs', {
        requisitionId: rfqReqId || undefined,
        title: rfqTitle.trim(),
        dueDate: rfqDueDate || undefined,
        items: rfqReqId
          ? undefined
          : rfqItems.map((i) => ({
              variantId: i.variantId,
              description: i.description.trim() || undefined,
              qty: i.qty.trim(),
            })),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setRfqOpen(false);
      setRfqError(null);
      setRfqTitle('');
      setRfqDueDate('');
      setRfqReqId('');
      setRfqItems([{ variantId: '', description: '', qty: '1' }]);
      invalidateRfqs();
    },
    onError: (err) => setRfqError(errorMessage(err)),
  });

  const rfqAction = useMutation({
    mutationFn: ({ id, action, version }: { id: string; action: 'close' | 'cancel'; version: number }) =>
      api.post<Rfq>(`/procurement/rfqs/${id}/${action}`, { version }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateRfqs();
    },
    onError: (err) => toast.error(err),
  });

  const recordQuote = useMutation({
    mutationFn: () => {
      if (!quoteRfq) throw new Error('No RFQ selected');
      return api.post(`/procurement/rfqs/${quoteRfq.id}/quotations`, {
        supplierId: quoteSupplierId,
        quoteRef: quoteRef.trim() || undefined,
        currency: quoteCurrency.trim().toUpperCase(),
        leadTimeDays: quoteLeadDays ? Number(quoteLeadDays) : undefined,
        validUntil: quoteValidUntil || undefined,
        lines: quoteLines.map((l) => ({
          variantId: l.variantId,
          description: l.description.trim() || undefined,
          qty: l.qty.trim(),
          unitCost: l.unitCost.trim(),
        })),
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setQuoteRfq(null);
      setQuoteError(null);
      invalidateRfqs();
    },
    onError: (err) => setQuoteError(errorMessage(err)),
  });

  const awardRfq = useMutation({
    mutationFn: ({ rfqId, quotationId, version }: { rfqId: string; quotationId: string; version: number }) =>
      api.post<Rfq>(`/procurement/rfqs/${rfqId}/award`, { quotationId, version }),
    onSuccess: (res) => {
      toast.success(res.message);
      setCompareRfq(null);
      invalidateRfqs();
    },
    onError: (err) => toast.error(err),
  });

  const openQuoteModal = (rfq: Rfq) => {
    setQuoteRfq(rfq);
    setQuoteSupplierId('');
    setQuoteRef('');
    setQuoteCurrency('USD');
    setQuoteLeadDays('');
    setQuoteValidUntil('');
    setQuoteError(null);
    const baseLines: QuoteLineDraft[] =
      rfq.items.length > 0
        ? rfq.items.map((it) => ({
            variantId: it.variantId,
            description: it.description ?? '',
            qty: it.qty,
            unitCost: variantMap.get(it.variantId)?.costPrice ?? '0',
          }))
        : [{ variantId: '', description: '', qty: '1', unitCost: '0' }];
    setQuoteLines(baseLines);
  };

  const reqColumns: Column<PurchaseRequisition>[] = [
    { key: 'no', header: 'Req #', sortKey: 'reqNo', cell: (r) => <span className="font-mono text-xs">{r.reqNo}</span> },
    { key: 'needed', header: 'Needed by', sortKey: 'neededBy', cell: (r) => formatDate(r.neededBy) },
    { key: 'lines', header: 'Lines', cell: (r) => `${r.lines.length} item${r.lines.length === 1 ? '' : 's'}` },
    { key: 'est', header: 'Estimated total', sortKey: 'estimatedTotal', cell: (r) => <span className="font-mono">{formatMoney(r.estimatedTotal)}</span> },
    { key: 'just', header: 'Justification', cell: (r) => <span className="line-clamp-1 max-w-xs text-muted-foreground">{r.justification ?? '-'}</span> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (r) => (
        <div className="flex justify-end gap-1">
          {r.status === 'draft' && canCreateReq ? (
            <Button
              variant="secondary"
              size="sm"
              loading={reqAction.isPending}
              onClick={() => reqAction.mutate({ id: r.id, action: 'submit', version: r.version })}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> Submit
            </Button>
          ) : null}
          {(r.status === 'draft' || r.status === 'pending_approval') && !r.workflowInstanceId && canApproveReq ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                loading={reqAction.isPending}
                onClick={() => reqAction.mutate({ id: r.id, action: 'approve', version: r.version })}
              >
                <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Approve
              </Button>
              <Button
                variant="ghost"
                size="sm"
                loading={reqAction.isPending}
                onClick={() => reqAction.mutate({ id: r.id, action: 'reject', version: r.version })}
              >
                <X className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Reject
              </Button>
            </>
          ) : null}
          {(r.status === 'draft' || r.status === 'pending_approval') && canCreateReq ? (
            <Button
              variant="ghost"
              size="sm"
              loading={reqAction.isPending}
              onClick={() => reqAction.mutate({ id: r.id, action: 'cancel', version: r.version })}
            >
              Cancel
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const rfqColumns: Column<Rfq>[] = [
    { key: 'no', header: 'RFQ #', sortKey: 'rfqNo', cell: (r) => <span className="font-mono text-xs">{r.rfqNo}</span> },
    { key: 'title', header: 'Title', sortKey: 'title', cell: (r) => <span className="font-medium">{r.title}</span> },
    { key: 'due', header: 'Due date', sortKey: 'dueDate', cell: (r) => formatDate(r.dueDate) },
    { key: 'items', header: 'Items', cell: (r) => r.items.length },
    {
      key: 'quotes',
      header: 'Quotations',
      cell: (r) => (
        <span className="text-xs">
          {r.quotations.length} received
          {r.quotations.some((q) => q.isSelected) ? <Badge tone="success" className="ml-1.5">Awarded</Badge> : null}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (r) => (
        <div className="flex justify-end gap-1">
          {r.status === 'open' && canManagePo ? (
            <Button variant="secondary" size="sm" onClick={() => openQuoteModal(r)}>
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" /> Add quote
            </Button>
          ) : null}
          {r.quotations.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={() => setCompareRfq(r)}>
              <Scale className="h-3.5 w-3.5" aria-hidden="true" /> Compare
            </Button>
          ) : null}
          {r.status === 'open' && canManagePo ? (
            <Button variant="ghost" size="sm" onClick={() => rfqAction.mutate({ id: r.id, action: 'close', version: r.version })}>
              Close
            </Button>
          ) : null}
          {(r.status === 'open' || r.status === 'closed') && canManagePo ? (
            <Button variant="ghost" size="sm" onClick={() => rfqAction.mutate({ id: r.id, action: 'cancel', version: r.version })}>
              Cancel
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Purchase Requisitions</CardTitle>
            <CardDescription>Internal purchase requests submitted for approval prior to sourcing.</CardDescription>
          </div>
          {canCreateReq ? (
            <Button onClick={() => { setReqError(null); setReqOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New requisition
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchBox
            value={reqQ}
            onChange={(v) => {
              setReqQ(v);
              setReqQuery((cur) => ({ ...cur, page: 1 }));
            }}
            label="Search requisitions"
            placeholder="Search requisition # or justification"
          />
          <Select
            aria-label="Filter requisitions by status"
            className="sm:w-44"
            value={reqStatus}
            onChange={(e) => {
              setReqStatus(e.target.value);
              setReqQuery((cur) => ({ ...cur, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            {REQUISITION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Purchase requisitions"
          columns={reqColumns}
          rows={reqList.data?.data}
          meta={reqList.data?.meta}
          query={reqQuery}
          onQueryChange={(p) => setReqQuery((cur) => ({ ...cur, ...p }))}
          loading={reqList.isFetching}
          error={reqList.error}
          onRetry={() => void reqList.refetch()}
          rowKey={(r) => r.id}
          emptyTitle="No purchase requisitions"
          emptyDescription="Create a requisition to request stock or materials."
        />
      </Card>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Requests for Quotation (RFQs)</CardTitle>
            <CardDescription>Collect supplier bids, compare pricing & lead times, and award winners.</CardDescription>
          </div>
          {canManagePo ? (
            <Button onClick={() => { setRfqError(null); setRfqOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New RFQ
            </Button>
          ) : null}
        </CardHeader>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <SearchBox
            value={rfqQ}
            onChange={(v) => {
              setRfqQ(v);
              setRfqQuery((cur) => ({ ...cur, page: 1 }));
            }}
            label="Search RFQs"
            placeholder="Search RFQ # or title"
          />
          <Select
            aria-label="Filter RFQs by status"
            className="sm:w-40"
            value={rfqStatus}
            onChange={(e) => {
              setRfqStatus(e.target.value);
              setRfqQuery((cur) => ({ ...cur, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            {RFQ_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Requests for quotation"
          columns={rfqColumns}
          rows={rfqList.data?.data}
          meta={rfqList.data?.meta}
          query={rfqQuery}
          onQueryChange={(p) => setRfqQuery((cur) => ({ ...cur, ...p }))}
          loading={rfqList.isFetching}
          error={rfqList.error}
          onRetry={() => void rfqList.refetch()}
          rowKey={(r) => r.id}
          emptyTitle="No RFQs yet"
          emptyDescription="Create an RFQ from an approved requisition or ad-hoc items."
        />
      </Card>

      {/* New Requisition Dialog */}
      <Dialog open={reqOpen} onOpenChange={setReqOpen}>
        <DialogContent title="New purchase requisition" description="Add the requested product variants and estimated unit costs." className="max-w-2xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createReq.mutate();
            }}
          >
            <FormError message={reqError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Needed by" htmlFor="req-needed">
                <Input id="req-needed" type="date" value={reqNeededBy} onChange={(e) => setReqNeededBy(e.target.value)} />
              </Field>
              <Field label="Justification" htmlFor="req-just">
                <Input id="req-just" placeholder="Reason for purchase" value={reqJustification} onChange={(e) => setReqJustification(e.target.value)} />
              </Field>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Lines</span>
                <div className="flex items-center gap-2">
                  <Select
                    aria-label="Filter requisition items by product type"
                    className="h-8 w-52 text-xs"
                    value={itemTypeFilter}
                    onChange={(e) => setItemTypeFilter(e.target.value as '' | ProductType)}
                  >
                    <option value="">All products (Raw & Complete)</option>
                    <option value="raw_material">Raw Materials (for Manufacturing)</option>
                    <option value="semi_finished">Semi-finished Items</option>
                    <option value="finished_good">Complete Products</option>
                  </Select>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setReqLines((cur) => [...cur, { variantId: '', description: '', qty: '1', estimatedUnitCost: '0' }])}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add line
                  </Button>
                </div>
              </div>
              {reqLines.map((line, idx) => (
                <div key={idx} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <Select
                      aria-label={`Line ${idx + 1} variant`}
                      required
                      value={line.variantId}
                      onChange={(e) => {
                        const v = variantMap.get(e.target.value);
                        setReqLines((cur) =>
                          cur.map((item, i) =>
                            i === idx ? { ...item, variantId: e.target.value, estimatedUnitCost: v?.costPrice ?? item.estimatedUnitCost } : item,
                          ),
                        );
                      }}
                    >
                      <option value="">Select item...</option>
                      {filteredVariants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {formatPurchasingVariantLabel(v)}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      aria-label={`Line ${idx + 1} quantity`}
                      placeholder="Qty"
                      required
                      value={line.qty}
                      onChange={(e) => setReqLines((cur) => cur.map((item, i) => (i === idx ? { ...item, qty: e.target.value } : item)))}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      aria-label={`Line ${idx + 1} estimated unit cost`}
                      placeholder="Est. cost"
                      value={line.estimatedUnitCost}
                      onChange={(e) => setReqLines((cur) => cur.map((item, i) => (i === idx ? { ...item, estimatedUnitCost: e.target.value } : item)))}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      aria-label={`Line ${idx + 1} note`}
                      placeholder="Note"
                      value={line.description}
                      onChange={(e) => setReqLines((cur) => cur.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item)))}
                    />
                  </div>
                  <div className="flex items-center justify-end sm:col-span-1">
                    {reqLines.length > 1 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove line ${idx + 1}`}
                        onClick={() => setReqLines((cur) => cur.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setReqOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createReq.isPending}>
                Create requisition
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* New RFQ Dialog */}
      <Dialog open={rfqOpen} onOpenChange={setRfqOpen}>
        <DialogContent title="New Request for Quotation" description="Link an approved requisition to copy its items, or specify items manually." className="max-w-2xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createRfq.mutate();
            }}
          >
            <FormError message={rfqError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Title" htmlFor="rfq-title" required>
                <Input id="rfq-title" required placeholder="e.g. Q4 Packaging Materials" value={rfqTitle} onChange={(e) => setRfqTitle(e.target.value)} />
              </Field>
              <Field label="Due date" htmlFor="rfq-due">
                <Input id="rfq-due" type="date" value={rfqDueDate} onChange={(e) => setRfqDueDate(e.target.value)} />
              </Field>
            </div>
            <Field label="Approved requisition (optional)" htmlFor="rfq-req">
              <Select id="rfq-req" value={rfqReqId} onChange={(e) => setRfqReqId(e.target.value)}>
                <option value="">None (enter items manually)</option>
                {(approvedReqs.data?.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.reqNo} ({r.lines.length} lines · est. {formatMoney(r.estimatedTotal)})
                  </option>
                ))}
              </Select>
            </Field>
            {!rfqReqId ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">RFQ items</span>
                  <div className="flex items-center gap-2">
                    <Select
                      aria-label="Filter RFQ items by product type"
                      className="h-8 w-52 text-xs"
                      value={itemTypeFilter}
                      onChange={(e) => setItemTypeFilter(e.target.value as '' | ProductType)}
                    >
                      <option value="">All products (Raw & Complete)</option>
                      <option value="raw_material">Raw Materials (for Manufacturing)</option>
                      <option value="semi_finished">Semi-finished Items</option>
                    <option value="finished_good">Complete Products</option>
                    </Select>
                    <Button variant="secondary" size="sm" onClick={() => setRfqItems((cur) => [...cur, { variantId: '', description: '', qty: '1' }])}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add item
                    </Button>
                  </div>
                </div>
                {rfqItems.map((it, idx) => (
                  <div key={idx} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <Select
                        aria-label={`Item ${idx + 1} variant`}
                        required
                        value={it.variantId}
                        onChange={(e) => setRfqItems((cur) => cur.map((x, i) => (i === idx ? { ...x, variantId: e.target.value } : x)))}
                      >
                        <option value="">Select item...</option>
                        {filteredVariants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {formatPurchasingVariantLabel(v)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        aria-label={`Item ${idx + 1} qty`}
                        required
                        placeholder="Qty"
                        value={it.qty}
                        onChange={(e) => setRfqItems((cur) => cur.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Input
                        aria-label={`Item ${idx + 1} description`}
                        placeholder="Specs"
                        value={it.description}
                        onChange={(e) => setRfqItems((cur) => cur.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))}
                      />
                    </div>
                    <div className="flex items-center justify-end sm:col-span-1">
                      {rfqItems.length > 1 ? (
                        <Button variant="ghost" size="sm" onClick={() => setRfqItems((cur) => cur.filter((_, i) => i !== idx))}>
                          <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRfqOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createRfq.isPending}>
                Create RFQ
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Supplier Quotation Dialog */}
      <Dialog open={!!quoteRfq} onOpenChange={(o) => !o && setQuoteRfq(null)}>
        <DialogContent
          title={quoteRfq ? `Record quotation — ${quoteRfq.rfqNo}` : 'Record quotation'}
          description="Enter the vendor quote details and per-item unit costs."
          className="max-w-2xl"
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              recordQuote.mutate();
            }}
          >
            <FormError message={quoteError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Supplier" htmlFor="q-sup" required>
                <Select
                  id="q-sup"
                  required
                  value={quoteSupplierId}
                  onChange={(e) => {
                    const sup = (suppliers.data ?? []).find((s) => s.id === e.target.value);
                    setQuoteSupplierId(e.target.value);
                    if (sup) setQuoteCurrency(sup.currency);
                  }}
                >
                  <option value="">Select supplier...</option>
                  {(suppliers.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.supplierNo} — {s.name} ({s.currency})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Supplier quote ref" htmlFor="q-ref">
                <Input id="q-ref" placeholder="Vendor reference" value={quoteRef} onChange={(e) => setQuoteRef(e.target.value)} />
              </Field>
              <Field label="Currency" htmlFor="q-cur" required>
                <Input id="q-cur" required maxLength={3} value={quoteCurrency} onChange={(e) => setQuoteCurrency(e.target.value.toUpperCase())} />
              </Field>
              <Field label="Lead time (days)" htmlFor="q-lead">
                <Input id="q-lead" type="number" min={0} value={quoteLeadDays} onChange={(e) => setQuoteLeadDays(e.target.value)} />
              </Field>
              <Field label="Valid until" htmlFor="q-valid">
                <Input id="q-valid" type="date" value={quoteValidUntil} onChange={(e) => setQuoteValidUntil(e.target.value)} />
              </Field>
            </div>
            <div className="space-y-2">
              <span className="text-sm font-medium">Quoted lines</span>
              {quoteLines.map((l, idx) => {
                const v = variantMap.get(l.variantId);
                return (
                  <div key={idx} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-12">
                    <div className="flex items-center text-xs sm:col-span-6">
                      {v ? (
                        <span>
                          <span className="font-mono font-medium">{v.sku}</span> — {v.productName}
                        </span>
                      ) : (
                        <Select
                          required
                          value={l.variantId}
                          onChange={(e) => setQuoteLines((cur) => cur.map((x, i) => (i === idx ? { ...x, variantId: e.target.value } : x)))}
                        >
                          <option value="">Select variant...</option>
                          {(variants.data ?? []).map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.sku} — {opt.productName}
                            </option>
                          ))}
                        </Select>
                      )}
                    </div>
                    <div className="sm:col-span-3">
                      <Input
                        aria-label={`Quote line ${idx + 1} qty`}
                        required
                        placeholder="Qty"
                        value={l.qty}
                        onChange={(e) => setQuoteLines((cur) => cur.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Input
                        aria-label={`Quote line ${idx + 1} unit cost`}
                        required
                        placeholder="Unit cost"
                        value={l.unitCost}
                        onChange={(e) => setQuoteLines((cur) => cur.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)))}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setQuoteRfq(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={recordQuote.isPending}>
                Save quotation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Compare & Award Quotations Dialog */}
      <Dialog open={!!compareRfq} onOpenChange={(o) => !o && setCompareRfq(null)}>
        <DialogContent
          title={compareRfq ? `Quotation comparison — ${compareRfq.rfqNo}` : 'Compare quotations'}
          description="Ranked by lowest total cost, then shortest lead time."
          className="max-w-2xl"
        >
          {comparison.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading comparison...</p>
          ) : comparison.data && comparison.data.ranked.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <th className="px-2 py-2">Rank</th>
                    <th className="px-2 py-2">Supplier</th>
                    <th className="px-2 py-2">Total</th>
                    <th className="px-2 py-2">Lead time</th>
                    <th className="px-2 py-2">Variance</th>
                    <th className="px-2 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.data.ranked.map((rq) => (
                    <tr key={rq.id} className="border-b border-border last:border-0">
                      <td className="px-2 py-2 font-mono">#{rq.rank}</td>
                      <td className="px-2 py-2">
                        <div className="font-medium">{rq.supplierName ?? rq.supplierId}</div>
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {rq.isLowestTotal ? <Badge tone="success">Lowest price</Badge> : null}
                          {rq.isFastestDelivery ? <Badge tone="info">Fastest</Badge> : null}
                          {rq.isSelected ? <Badge tone="warning">Awarded</Badge> : null}
                        </div>
                      </td>
                      <td className="px-2 py-2 font-mono">
                        {rq.currency} {formatMoney(rq.totalAmount)}
                      </td>
                      <td className="px-2 py-2">{rq.leadTimeDays !== null ? `${rq.leadTimeDays} d` : '-'}</td>
                      <td className="px-2 py-2 font-mono text-xs text-muted-foreground">
                        +{formatMoney(rq.varianceFromLowestAmount)} ({rq.varianceFromLowestPercent}%)
                      </td>
                      <td className="px-2 py-2 text-right">
                        {canManagePo && compareRfq && (compareRfq.status === 'open' || compareRfq.status === 'closed') ? (
                          <Button
                            size="sm"
                            loading={awardRfq.isPending}
                            onClick={() => awardRfq.mutate({ rfqId: compareRfq.id, quotationId: rq.id, version: compareRfq.version })}
                          >
                            <Award className="h-3.5 w-3.5" aria-hidden="true" /> Award
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No quotations available to compare.</p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
