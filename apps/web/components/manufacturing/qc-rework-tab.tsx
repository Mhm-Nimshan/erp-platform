'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, PackageCheck, Plus, RotateCcw, ShieldCheck } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDecimal, formatMoney } from '@/lib/utils';

interface QcInspectionView {
  id: string;
  inspectionNo: string;
  workOrder: { id: string; workOrderNo: string; productConfiguration: string | null };
  inspectedQty: string;
  acceptedQty: string;
  rejectedQty: string;
  outcome: string;
  defectCategory: string | null;
  defectNotes: string | null;
}

interface ReworkOrderView {
  id: string;
  reworkNo: string;
  workOrder: { id: string; workOrderNo: string };
  qcInspection: { inspectionNo: string; defectCategory: string | null };
  qty: string;
  totalReworkCost: string;
  status: string;
}

interface FgBatchView {
  id: string;
  serialOrBatchNo: string;
  workOrder: { id: string; workOrderNo: string; productConfiguration: string | null };
  qty: string;
  unitCost: string;
  deliveryType: string;
  dispatchStatus: string;
}

export function QcReworkTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canInspect = can('manufacturing.qc.inspect') || can('manufacturing.orders.manage');
  const canRework = can('manufacturing.rework.manage') || can('manufacturing.orders.manage');
  const canDispatch = can('manufacturing.transfers.manage') || can('manufacturing.orders.manage');

  const [inspOpen, setInspOpen] = React.useState(false);
  const [woId, setWoId] = React.useState('');
  const [inspQty, setInspQty] = React.useState('1');
  const [accQty, setAccQty] = React.useState('1');
  const [rejQty, setRejQty] = React.useState('0');
  const [defCat, setDefCat] = React.useState('');
  const [defNotes, setDefNotes] = React.useState('');
  const [inspErr, setInspErr] = React.useState<string | null>(null);

  const [rwkTarget, setRwkTarget] = React.useState<ReworkOrderView | null>(null);
  const [rwkMatCost, setRwkMatCost] = React.useState('0');
  const [rwkLabCost, setRwkLabCost] = React.useState('0');

  const workOrders = useQuery({
    queryKey: ['manufacturing', 'work-orders', 'qc-lookup'],
    queryFn: async () => (await listOf<{ id: string; workOrderNo: string; status: string }>('/manufacturing/work-orders', { pageSize: 100 })).items,
  });

  const inspections = useQuery({
    queryKey: ['manufacturing', 'qc', 'inspections'],
    queryFn: async () => (await api.get<QcInspectionView[]>('/manufacturing/qc/inspections')).data,
  });

  const reworks = useQuery({
    queryKey: ['manufacturing', 'rework'],
    queryFn: async () => (await api.get<ReworkOrderView[]>('/manufacturing/rework')).data,
  });

  const fgBatches = useQuery({
    queryKey: ['manufacturing', 'finished-goods'],
    queryFn: async () => (await api.get<FgBatchView[]>('/manufacturing/finished-goods')).data,
  });

  const recordInspMut = useMutation({
    mutationFn: () =>
      api.post('/manufacturing/qc/inspections', {
        workOrderId: woId,
        inspectedQty: inspQty.trim(),
        acceptedQty: accQty.trim(),
        rejectedQty: rejQty.trim(),
        defectCategory: defCat.trim() || undefined,
        defectNotes: defNotes.trim() || undefined,
      }),
    onSuccess: async () => {
      toast.success('Quality inspection recorded');
      setInspOpen(false);
      setDefCat('');
      setDefNotes('');
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
    },
    onError: (e) => setInspErr(errorMessage(e)),
  });

  const completeRwkMut = useMutation({
    mutationFn: () =>
      api.post(`/manufacturing/rework/${rwkTarget!.id}/complete`, {
        additionalMaterialCost: rwkMatCost.trim() || '0',
        additionalLaborCost: rwkLabCost.trim() || '0',
      }),
    onSuccess: async () => {
      toast.success('Rework order completed and cost rolled into manufacturing order');
      setRwkTarget(null);
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
    },
    onError: (e) => toast.error(e),
  });

  const receiveFgMut = useMutation({
    mutationFn: (i: QcInspectionView) =>
      api.post('/manufacturing/finished-goods', {
        workOrderId: i.workOrder.id,
        qcInspectionId: i.id,
        qty: i.acceptedQty,
        deliveryType: 'branch_transfer',
      }),
    onSuccess: async () => {
      toast.success('Finished goods batch received into inventory');
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
      await qc.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (e) => toast.error(e),
  });

  const dispatchMut = useMutation({
    mutationFn: ({ id, dispatchStatus }: { id: string; dispatchStatus: string }) =>
      api.patch(`/manufacturing/finished-goods/${id}/dispatch`, { dispatchStatus }),
    onSuccess: async () => {
      toast.success('Dispatch status updated');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'finished-goods'] });
    },
    onError: (e) => toast.error(e),
  });

  return (
    <div className="space-y-6">
      {/* QC Inspections */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Quality Control Inspections
            </CardTitle>
            <CardDescription>Approve completed furniture sets for finished goods entry &amp; payroll incentives, or reject into tracked Rework Orders.</CardDescription>
          </div>
          {canInspect ? (
            <Button size="sm" onClick={() => { setInspErr(null); setInspOpen(true); }}>
              <Plus className="h-4 w-4" /> Record Inspection
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {(inspections.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No quality inspections recorded yet.</p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border text-xs">
              {(inspections.data ?? []).map((i) => (
                <div key={i.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div>
                    <p className="font-mono font-semibold">{i.inspectionNo} · {i.workOrder.workOrderNo}</p>
                    <p className="text-muted-foreground">
                      Inspected {formatDecimal(i.inspectedQty)} · Accepted {formatDecimal(i.acceptedQty)} · Rejected {formatDecimal(i.rejectedQty)}
                      {i.defectCategory ? ` · Defect: ${i.defectCategory}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={i.outcome === 'passed' ? 'success' : i.outcome === 'partial' ? 'warning' : 'danger'}>{i.outcome}</Badge>
                    {canInspect && Number(i.acceptedQty) > 0 ? (
                      <Button size="sm" variant="secondary" loading={receiveFgMut.isPending} onClick={() => receiveFgMut.mutate(i)}>
                        <PackageCheck className="h-3.5 w-3.5" /> Receive FG
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Rework Orders */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <RotateCcw className="h-4 w-4 text-warning" /> Rework Orders
            </CardTitle>
            <CardDescription>Track defect rework responsibility and additional rework costs.</CardDescription>
          </CardHeader>
          <CardContent>
            {(reworks.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No rework orders.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border text-xs">
                {(reworks.data ?? []).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 p-2.5">
                    <div>
                      <p className="font-mono font-semibold">{r.reworkNo} · {r.workOrder.workOrderNo}</p>
                      <p className="text-muted-foreground">Qty {formatDecimal(r.qty)} · Rework Cost {formatMoney(r.totalReworkCost)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={r.status} />
                      {canRework && r.status !== 'completed' ? (
                        <Button size="sm" variant="secondary" onClick={() => { setRwkTarget(r); setRwkMatCost('0'); setRwkLabCost('0'); }}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Finished Goods & Dispatch */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <PackageCheck className="h-4 w-4 text-success" /> Finished Goods &amp; Dispatch
            </CardTitle>
            <CardDescription>Serial/batch-tracked finished furniture ready for showroom transfer or customer delivery.</CardDescription>
          </CardHeader>
          <CardContent>
            {(fgBatches.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No finished goods batches created yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border text-xs">
                {(fgBatches.data ?? []).map((b) => (
                  <div key={b.id} className="flex items-center justify-between gap-2 p-2.5">
                    <div>
                      <p className="font-mono font-semibold">{b.serialOrBatchNo} · {b.workOrder.workOrderNo}</p>
                      <p className="text-muted-foreground">Qty {formatDecimal(b.qty)} · Unit Cost {formatMoney(b.unitCost)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={b.dispatchStatus} />
                      {canDispatch && b.dispatchStatus === 'in_stock' ? (
                        <Button size="sm" variant="secondary" onClick={() => dispatchMut.mutate({ id: b.id, dispatchStatus: 'dispatched' })}>
                          Dispatch
                        </Button>
                      ) : null}
                      {canDispatch && b.dispatchStatus === 'dispatched' ? (
                        <Button size="sm" variant="success" onClick={() => dispatchMut.mutate({ id: b.id, dispatchStatus: 'delivered' })}>
                          Delivered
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

      {/* Record QC Dialog */}
      <Dialog open={inspOpen} onOpenChange={setInspOpen}>
        <DialogContent title="Record Quality Inspection">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); recordInspMut.mutate(); }}>
            <FormError message={inspErr} />
            <Field label="Manufacturing Order" htmlFor="qc-wo" required>
              <Select id="qc-wo" required value={woId} onChange={(e) => setWoId(e.target.value)}>
                <option value="">Select work order...</option>
                {(workOrders.data ?? []).map((w) => <option key={w.id} value={w.id}>{w.workOrderNo} ({w.status})</option>)}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Inspected Qty" htmlFor="qc-iq" required><Input id="qc-iq" required className="font-mono" value={inspQty} onChange={(e) => setInspQty(e.target.value)} /></Field>
              <Field label="Accepted Qty" htmlFor="qc-aq" required><Input id="qc-aq" required className="font-mono" value={accQty} onChange={(e) => setAccQty(e.target.value)} /></Field>
              <Field label="Rejected Qty" htmlFor="qc-rq" required><Input id="qc-rq" required className="font-mono" value={rejQty} onChange={(e) => setRejQty(e.target.value)} /></Field>
            </div>
            <Field label="Defect Category (if rejected)" htmlFor="qc-dc">
              <Input id="qc-dc" placeholder="e.g. Stitching, Frame alignment, Finish scratch" value={defCat} onChange={(e) => setDefCat(e.target.value)} />
            </Field>
            <Field label="Inspection / Defect Notes" htmlFor="qc-dn">
              <Textarea id="qc-dn" rows={2} value={defNotes} onChange={(e) => setDefNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setInspOpen(false)}>Cancel</Button>
              <Button type="submit" loading={recordInspMut.isPending}>Save Inspection</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Complete Rework Dialog */}
      <Dialog open={Boolean(rwkTarget)} onOpenChange={(o) => !o && setRwkTarget(null)}>
        <DialogContent title={rwkTarget ? `Complete Rework — ${rwkTarget.reworkNo}` : 'Complete Rework'}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); completeRwkMut.mutate(); }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Additional Material Cost" htmlFor="rw-mc"><Input id="rw-mc" className="font-mono" value={rwkMatCost} onChange={(e) => setRwkMatCost(e.target.value)} /></Field>
              <Field label="Additional Labor Cost" htmlFor="rw-lc"><Input id="rw-lc" className="font-mono" value={rwkLabCost} onChange={(e) => setRwkLabCost(e.target.value)} /></Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRwkTarget(null)}>Cancel</Button>
              <Button type="submit" loading={completeRwkMut.isPending}>Complete Rework</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
