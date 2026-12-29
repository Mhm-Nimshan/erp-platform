'use client';

import { DndContext, useDraggable, useDroppable, type DragEndEvent } from '@dnd-kit/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Calendar, Columns3, GanttChart, Plus, Scissors, Table2 } from 'lucide-react';
import * as React from 'react';
import { useInventoryWarehouses } from '@/components/inventory/types';
import { useManufacturingBomsLookup } from '@/components/manufacturing/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { useBranchChoices } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, formatMoney, humanize, todayIso } from '@/lib/utils';

interface PlanningOrder {
  id: string;
  workOrderNo: string;
  status: string;
  approvalStatus: string;
  priority: string;
  qrCode: string;
  branch: { id: string; code: string; name: string } | null;
  customer: { id: string; customerCode: string; name: string } | null;
  productName: string;
  sku: string;
  productConfiguration: string | null;
  bomCode: string;
  plannedQty: string;
  producedQty: string;
  scheduledDate: string | null;
  scheduledEndDate: string | null;
  requiredDeliveryDate: string | null;
  isDelayed: boolean;
  materialShortages: number;
  materialsReady: boolean;
  totalStages: number;
  completedStages: number;
  assignmentsCount: number;
  estimatedCost: string;
  specialInstructions: string | null;
}

interface PlanningBoardResponse {
  summary: {
    totalOrders: number;
    delayedCount: number;
    materialShortageCount: number;
    unscheduledCount: number;
    inProgressCount: number;
  };
  orders: PlanningOrder[];
}

const KANBAN_COLUMNS = [
  { code: 'submitted', label: 'Submitted' },
  { code: 'approved', label: 'Approved' },
  { code: 'scheduled', label: 'Scheduled' },
  { code: 'in_progress', label: 'In Progress' },
  { code: 'quality_inspection', label: 'Quality Control' },
  { code: 'completed', label: 'Completed' },
] as const;

function KanbanCard({ order, onSchedule, onSplit }: { order: PlanningOrder; onSchedule: (o: PlanningOrder) => void; onSplit: (o: PlanningOrder) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: order.id });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={`cursor-grab rounded-md border border-border bg-card p-2.5 text-xs shadow-sm space-y-1.5 ${isDragging ? 'opacity-60 ring-2 ring-primary' : ''}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="font-mono font-semibold">{order.workOrderNo}</span>
        <Badge tone={order.priority === 'urgent' ? 'danger' : order.priority === 'high' ? 'warning' : 'neutral'}>
          {order.priority}
        </Badge>
      </div>
      <p className="font-medium text-foreground">{order.productName}</p>
      <p className="text-muted-foreground">
        {order.productConfiguration ?? 'Standard'} · Qty {formatDecimal(order.plannedQty)}
        {order.branch ? ` · ${order.branch.name}` : ''}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        {order.isDelayed ? <Badge tone="danger">Delayed</Badge> : null}
        {!order.materialsReady ? <Badge tone="warning">{order.materialShortages} shortage(s)</Badge> : null}
        {order.totalStages > 0 ? (
          <Badge tone="info">Stages {order.completedStages}/{order.totalStages}</Badge>
        ) : null}
      </div>
      <div className="flex items-center justify-between pt-1 text-[11px] text-muted-foreground">
        <span>{order.scheduledDate ? `Sched ${formatDate(order.scheduledDate)}` : 'Unscheduled'}</span>
        <div className="flex gap-1" onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" className="text-primary hover:underline" onClick={() => onSchedule(order)}>
            Schedule
          </button>
          <span>·</span>
          <button type="button" className="text-primary hover:underline" onClick={() => onSplit(order)}>
            Split
          </button>
        </div>
      </div>
    </div>
  );
}

function KanbanColumn({
  code,
  label,
  orders,
  onSchedule,
  onSplit,
}: {
  code: string;
  label: string;
  orders: PlanningOrder[];
  onSchedule: (o: PlanningOrder) => void;
  onSplit: (o: PlanningOrder) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: code });
  return (
    <div
      ref={setNodeRef}
      className={`flex min-h-[20rem] flex-col rounded-lg border border-border bg-muted/20 p-2.5 space-y-2 ${isOver ? 'ring-2 ring-primary/60 bg-primary/5' : ''}`}
    >
      <div className="flex items-center justify-between border-b border-border pb-1.5">
        <span className="text-xs font-semibold uppercase tracking-wide">{label}</span>
        <Badge tone="neutral">{orders.length}</Badge>
      </div>
      <div className="space-y-2">
        {orders.map((o) => (
          <KanbanCard key={o.id} order={o} onSchedule={onSchedule} onSplit={onSplit} />
        ))}
      </div>
    </div>
  );
}

export function PlanningTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canCreate = can('manufacturing.orders.create') || can('manufacturing.orders.manage');
  const canSchedule = can('manufacturing.schedule.manage') || can('manufacturing.orders.manage');

  const [view, setView] = React.useState<'kanban' | 'table' | 'calendar' | 'gantt'>('kanban');
  const [branchFilter, setBranchFilter] = React.useState('');
  const [priorityFilter, setPriorityFilter] = React.useState('');

  // Modals
  const [submitOpen, setSubmitOpen] = React.useState(false);
  const [scheduleTarget, setScheduleTarget] = React.useState<PlanningOrder | null>(null);
  const [splitTarget, setSplitTarget] = React.useState<PlanningOrder | null>(null);

  // Branch Submit Form
  const [bomId, setBomId] = React.useState('');
  const [originBranchId, setOriginBranchId] = React.useState('');
  const [srcWhId, setSrcWhId] = React.useState('');
  const [dstWhId, setDstWhId] = React.useState('');
  const [plannedQty, setPlannedQty] = React.useState('1');
  const [configCode, setConfigCode] = React.useState('3+1+1');
  const [fabricChoice, setFabricChoice] = React.useState('');
  const [customDims, setCustomDims] = React.useState('');
  const [reqDelivery, setReqDelivery] = React.useState(todayIso());
  const [priority, setPriority] = React.useState<'low' | 'normal' | 'high' | 'urgent'>('normal');
  const [instructions, setInstructions] = React.useState('');
  const [submitErr, setSubmitErr] = React.useState<string | null>(null);

  // Schedule Form
  const [schedDate, setSchedDate] = React.useState(todayIso());
  const [schedEnd, setSchedEnd] = React.useState(todayIso());
  const [schedPriority, setSchedPriority] = React.useState<'low' | 'normal' | 'high' | 'urgent'>('normal');

  // Split Form
  const [splitQty, setSplitQty] = React.useState('1');

  const branches = useBranchChoices(true);
  const warehouses = useInventoryWarehouses(true);
  const boms = useManufacturingBomsLookup(true);
  const customers = useQuery({
    queryKey: ['crm', 'customers', 'mfg-lookup'],
    queryFn: async () => (await listOf<{ id: string; customerCode: string; name: string }>('/crm/customers', { pageSize: 100 })).items,
  });
  const [customerId, setCustomerId] = React.useState('');

  const board = useQuery({
    queryKey: ['manufacturing', 'planning', 'board', branchFilter, priorityFilter],
    queryFn: async () =>
      (
        await api.get<PlanningBoardResponse>('/manufacturing/planning/board', {
          branchId: branchFilter || undefined,
          priority: priorityFilter || undefined,
        })
      ).data,
  });

  const submitMut = useMutation({
    mutationFn: () =>
      api.post('/manufacturing/orders/branch-submit', {
        bomId,
        originBranchId: originBranchId || undefined,
        customerId: customerId || undefined,
        sourceWarehouseId: srcWhId,
        destinationWarehouseId: dstWhId,
        plannedQty: plannedQty.trim(),
        productConfiguration: configCode.trim() || undefined,
        selectedMaterialsJson: fabricChoice.trim() ? { fabricOrFinish: fabricChoice.trim() } : undefined,
        customDimensionsJson: customDims.trim() ? { spec: customDims.trim() } : undefined,
        requiredDeliveryDate: reqDelivery || undefined,
        priority,
        specialInstructions: instructions.trim() || undefined,
      }),
    onSuccess: async () => {
      toast.success('Branch manufacturing order submitted to factory');
      setSubmitOpen(false);
      setInstructions('');
      setFabricChoice('');
      setCustomDims('');
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
    },
    onError: (e) => setSubmitErr(errorMessage(e)),
  });

  const transitionMut = useMutation({
    mutationFn: ({ id, toStatus }: { id: string; toStatus: string }) =>
      api.post(`/manufacturing/orders/${id}/transition`, { toStatus }),
    onSuccess: async () => {
      toast.success('Order status updated');
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
    },
    onError: (e) => toast.error(e),
  });

  const scheduleMut = useMutation({
    mutationFn: () =>
      api.post(`/manufacturing/orders/${scheduleTarget!.id}/schedule`, {
        scheduledDate: schedDate,
        scheduledEndDate: schedEnd || schedDate,
        priority: schedPriority,
      }),
    onSuccess: async () => {
      toast.success('Manufacturing order scheduled');
      setScheduleTarget(null);
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
    },
    onError: (e) => toast.error(e),
  });

  const splitMut = useMutation({
    mutationFn: () =>
      api.post(`/manufacturing/orders/${splitTarget!.id}/split`, { splitQty: splitQty.trim() }),
    onSuccess: async () => {
      toast.success('Manufacturing order split into batch order');
      setSplitTarget(null);
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
    },
    onError: (e) => toast.error(e),
  });

  const orders = React.useMemo(() => board.data?.orders ?? [], [board.data?.orders]);
  const summary = board.data?.summary;

  const handleDragEnd = (ev: DragEndEvent) => {
    if (!canSchedule || !ev.over) return;
    const orderId = String(ev.active.id);
    const toStatus = String(ev.over.id);
    const order = orders.find((o) => o.id === orderId);
    if (!order || order.status === toStatus) return;
    transitionMut.mutate({ id: orderId, toStatus });
  };

  // Group by scheduledDate for Calendar view
  const byDate = React.useMemo(() => {
    const map = new Map<string, PlanningOrder[]>();
    for (const o of orders) {
      const k = o.scheduledDate ?? 'Unscheduled';
      const arr = map.get(k) ?? [];
      arr.push(o);
      map.set(k, arr);
    }
    return [...map.entries()].sort(([a], [b]) => (a === 'Unscheduled' ? 1 : b === 'Unscheduled' ? -1 : a.localeCompare(b)));
  }, [orders]);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card><CardContent className="pt-4"><p className="text-xs uppercase text-muted-foreground">Active Orders</p><p className="mt-1 font-mono text-2xl font-semibold">{summary?.totalOrders ?? 0}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="text-xs uppercase text-muted-foreground">In Progress</p><p className="mt-1 font-mono text-2xl font-semibold text-primary">{summary?.inProgressCount ?? 0}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="text-xs uppercase text-muted-foreground">Unscheduled</p><p className="mt-1 font-mono text-2xl font-semibold">{summary?.unscheduledCount ?? 0}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="text-xs uppercase text-warning">Material Shortages</p><p className="mt-1 font-mono text-2xl font-semibold text-warning">{summary?.materialShortageCount ?? 0}</p></CardContent></Card>
        <Card><CardContent className="pt-4"><p className="text-xs uppercase text-destructive flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" /> Delayed</p><p className="mt-1 font-mono text-2xl font-semibold text-destructive">{summary?.delayedCount ?? 0}</p></CardContent></Card>
      </div>

      {/* Controls Bar */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Central Production Planning &amp; Scheduling</CardTitle>
            <CardDescription>Review multi-branch orders, validate material availability, drag-and-drop statuses, and schedule factory dates.</CardDescription>
          </div>
          {canCreate ? (
            <Button size="sm" onClick={() => { setSubmitErr(null); setSubmitOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Submit Branch Order
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Select aria-label="Filter by branch" className="w-48" value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
                <option value="">All branches</option>
                {(branches.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
              <Select aria-label="Filter by priority" className="w-40" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
                <option value="">All priorities</option>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </Select>
            </div>
            <div className="flex gap-1">
              <Button size="sm" variant={view === 'kanban' ? 'default' : 'secondary'} onClick={() => setView('kanban')}>
                <Columns3 className="h-3.5 w-3.5" /> Kanban
              </Button>
              <Button size="sm" variant={view === 'calendar' ? 'default' : 'secondary'} onClick={() => setView('calendar')}>
                <Calendar className="h-3.5 w-3.5" /> Schedule
              </Button>
              <Button size="sm" variant={view === 'gantt' ? 'default' : 'secondary'} onClick={() => setView('gantt')}>
                <GanttChart className="h-3.5 w-3.5" /> Gantt
              </Button>
              <Button size="sm" variant={view === 'table' ? 'default' : 'secondary'} onClick={() => setView('table')}>
                <Table2 className="h-3.5 w-3.5" /> Table
              </Button>
            </div>
          </div>

          {/* View 1: Drag-and-Drop Kanban */}
          {view === 'kanban' ? (
            <DndContext onDragEnd={handleDragEnd}>
              <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
                {KANBAN_COLUMNS.map((col) => (
                  <KanbanColumn
                    key={col.code}
                    code={col.code}
                    label={col.label}
                    orders={orders.filter((o) => o.status === col.code || (col.code === 'submitted' && o.status === 'draft'))}
                    onSchedule={(o) => {
                      setScheduleTarget(o);
                      setSchedDate(o.scheduledDate ?? todayIso());
                      setSchedEnd(o.scheduledEndDate ?? o.scheduledDate ?? todayIso());
                      setSchedPriority((o.priority as 'low' | 'normal' | 'high' | 'urgent') || 'normal');
                    }}
                    onSplit={(o) => {
                      setSplitTarget(o);
                      setSplitQty('1');
                    }}
                  />
                ))}
              </div>
            </DndContext>
          ) : null}

          {/* View 2: Calendar / Daily Schedule */}
          {view === 'calendar' ? (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {byDate.map(([dateKey, list]) => (
                <div key={dateKey} className="rounded-md border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between border-b border-border pb-1.5">
                    <span className="font-semibold text-sm">{dateKey === 'Unscheduled' ? 'Unscheduled Queue' : formatDate(dateKey)}</span>
                    <Badge tone="info">{list.length} order(s)</Badge>
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {list.map((o) => (
                      <div key={o.id} className="flex items-center justify-between rounded bg-muted/30 p-2">
                        <div>
                          <p className="font-mono font-semibold">{o.workOrderNo} · {o.productName}</p>
                          <p className="text-muted-foreground">{o.productConfiguration ?? 'Std'} · Qty {formatDecimal(o.plannedQty)} · {o.branch?.name ?? 'Central'}</p>
                        </div>
                        <StatusBadge status={o.status} />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* View 3: Gantt Timeline */}
          {view === 'gantt' ? (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                    <th className="px-3 py-2">Order</th>
                    <th className="px-3 py-2">Branch</th>
                    <th className="px-3 py-2">Window</th>
                    <th className="px-3 py-2">Stage Progress</th>
                    <th className="px-3 py-2">Delivery Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {orders.map((o) => {
                    const pct = o.totalStages > 0 ? Math.round((o.completedStages / o.totalStages) * 100) : o.status === 'completed' ? 100 : 15;
                    return (
                      <tr key={o.id}>
                        <td className="px-3 py-2 font-mono font-medium">{o.workOrderNo} — {o.productName}</td>
                        <td className="px-3 py-2">{o.branch?.name ?? 'Central'}</td>
                        <td className="px-3 py-2 font-mono">{o.scheduledDate ? `${formatDate(o.scheduledDate)} → ${formatDate(o.scheduledEndDate ?? o.scheduledDate)}` : 'Unscheduled'}</td>
                        <td className="px-3 py-2 w-56">
                          <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                            <div className={`h-full ${o.isDelayed ? 'bg-destructive' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-[11px] text-muted-foreground">{pct}% ({o.completedStages}/{o.totalStages} stages)</span>
                        </td>
                        <td className="px-3 py-2 font-mono">{o.requiredDeliveryDate ? formatDate(o.requiredDeliveryDate) : '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {/* View 4: Table */}
          {view === 'table' ? (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                    <th className="px-3 py-2">Order #</th>
                    <th className="px-3 py-2">Branch / Customer</th>
                    <th className="px-3 py-2">Product / Config</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Est. Cost</th>
                    <th className="px-3 py-2">Scheduled</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td className="px-3 py-2 font-mono font-semibold">{o.workOrderNo}</td>
                      <td className="px-3 py-2">{o.branch?.name ?? 'Central'}{o.customer ? ` · ${o.customer.name}` : ''}</td>
                      <td className="px-3 py-2">{o.productName} ({o.productConfiguration ?? 'Std'})</td>
                      <td className="px-3 py-2 text-right font-mono">{formatDecimal(o.plannedQty)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatMoney(o.estimatedCost)}</td>
                      <td className="px-3 py-2 font-mono">{o.scheduledDate ? formatDate(o.scheduledDate) : '-'}</td>
                      <td className="px-3 py-2"><StatusBadge status={o.status} /></td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="secondary" onClick={() => { setScheduleTarget(o); setSchedDate(o.scheduledDate ?? todayIso()); }}>Schedule</Button>
                          <Button size="sm" variant="ghost" onClick={() => { setSplitTarget(o); setSplitQty('1'); }} title="Split order"><Scissors className="h-3.5 w-3.5" /></Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Submit Branch Manufacturing Order Dialog */}
      <Dialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <DialogContent className="max-w-2xl" title="Submit Branch Manufacturing Order" description="Submit a showroom/branch furniture order directly to the central factory schedule.">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submitMut.mutate(); }}>
            <FormError message={submitErr} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Bill of Materials (Product Model)" htmlFor="bo-bom" required>
                <Select id="bo-bom" required value={bomId} onChange={(e) => setBomId(e.target.value)}>
                  <option value="">Select BOM...</option>
                  {(boms.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
                </Select>
              </Field>
              <Field label="Sofa / Product Configuration" htmlFor="bo-cfg">
                <Input id="bo-cfg" placeholder="e.g. 3+1+1, 3+2+1, L-Shape" value={configCode} onChange={(e) => setConfigCode(e.target.value)} />
              </Field>
              <Field label="Originating Branch / Showroom" htmlFor="bo-br">
                <Select id="bo-br" value={originBranchId} onChange={(e) => setOriginBranchId(e.target.value)}>
                  <option value="">Central Factory</option>
                  {(branches.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              </Field>
              <Field label="Customer (optional)" htmlFor="bo-cust">
                <Select id="bo-cust" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value="">Stock Order (No Customer)</option>
                  {(customers.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.customerCode} — {c.name}</option>)}
                </Select>
              </Field>
              <Field label="Raw Material Source Warehouse" htmlFor="bo-swh" required>
                <Select id="bo-swh" required value={srcWhId} onChange={(e) => setSrcWhId(e.target.value)}>
                  <option value="">Select source warehouse...</option>
                  {(warehouses.data ?? []).map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
                </Select>
              </Field>
              <Field label="Finished Goods Destination Warehouse" htmlFor="bo-dwh" required>
                <Select id="bo-dwh" required value={dstWhId} onChange={(e) => setDstWhId(e.target.value)}>
                  <option value="">Select destination warehouse...</option>
                  {(warehouses.data ?? []).map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
                </Select>
              </Field>
              <Field label="Quantity" htmlFor="bo-qty" required>
                <Input id="bo-qty" required className="font-mono" value={plannedQty} onChange={(e) => setPlannedQty(e.target.value)} />
              </Field>
              <Field label="Required Delivery Date" htmlFor="bo-due">
                <Input id="bo-due" type="date" value={reqDelivery} onChange={(e) => setReqDelivery(e.target.value)} />
              </Field>
              <Field label="Priority" htmlFor="bo-pri">
                <Select id="bo-pri" value={priority} onChange={(e) => setPriority(e.target.value as 'low' | 'normal' | 'high' | 'urgent')}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </Select>
              </Field>
              <Field label="Selected Fabric / Leather / Finish" htmlFor="bo-fab">
                <Input id="bo-fab" placeholder="e.g. Velvet Charcoal #402" value={fabricChoice} onChange={(e) => setFabricChoice(e.target.value)} />
              </Field>
            </div>
            <Field label="Custom Dimensions (optional)" htmlFor="bo-dim">
              <Input id="bo-dim" placeholder="e.g. 90 x 36 x 34 inch" value={customDims} onChange={(e) => setCustomDims(e.target.value)} />
            </Field>
            <Field label="Special Instructions" htmlFor="bo-ins">
              <Textarea id="bo-ins" rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setSubmitOpen(false)}>Cancel</Button>
              <Button type="submit" loading={submitMut.isPending}>Submit Order</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Schedule Modal */}
      <Dialog open={Boolean(scheduleTarget)} onOpenChange={(o) => !o && setScheduleTarget(null)}>
        <DialogContent title={scheduleTarget ? `Schedule ${scheduleTarget.workOrderNo}` : 'Schedule Order'}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); scheduleMut.mutate(); }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Manufacturing Date" htmlFor="sc-start" required>
                <Input id="sc-start" type="date" required value={schedDate} onChange={(e) => setSchedDate(e.target.value)} />
              </Field>
              <Field label="Target End Date" htmlFor="sc-end">
                <Input id="sc-end" type="date" value={schedEnd} onChange={(e) => setSchedEnd(e.target.value)} />
              </Field>
              <Field label="Priority" htmlFor="sc-pri">
                <Select id="sc-pri" value={schedPriority} onChange={(e) => setSchedPriority(e.target.value as 'low' | 'normal' | 'high' | 'urgent')}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </Select>
              </Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setScheduleTarget(null)}>Cancel</Button>
              <Button type="submit" loading={scheduleMut.isPending}>Save Schedule</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Split Order Modal */}
      <Dialog open={Boolean(splitTarget)} onOpenChange={(o) => !o && setSplitTarget(null)}>
        <DialogContent title={splitTarget ? `Split ${splitTarget.workOrderNo}` : 'Split Order'} description="Split a portion of planned quantity into a separate batch manufacturing order.">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); splitMut.mutate(); }}>
            <Field label={`Split Quantity (current: ${splitTarget ? formatDecimal(splitTarget.plannedQty) : '0'})`} htmlFor="sp-qty" required>
              <Input id="sp-qty" required className="font-mono" value={splitQty} onChange={(e) => setSplitQty(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setSplitTarget(null)}>Cancel</Button>
              <Button type="submit" loading={splitMut.isPending}>Split Order</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
