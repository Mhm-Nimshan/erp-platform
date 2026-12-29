'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Pause, Play, Plus, QrCode, Users, Wrench } from 'lucide-react';
import QRCode from 'qrcode';
import * as React from 'react';
import { EmployeePicker } from '@/components/data/pickers';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, todayIso } from '@/lib/utils';

interface ShopfloorStage {
  id: string;
  workOrder: {
    id: string;
    workOrderNo: string;
    qrCode: string | null;
    priority: string;
    productConfiguration: string | null;
    specialInstructions: string | null;
    requiredDeliveryDate: string | null;
  };
  stageName: string;
  requiresQc: boolean;
  department: { id: string; code: string; name: string };
  status: string;
  targetQty: string;
  completedQty: string;
  assignmentsCount: number;
}

interface MfgTeamView {
  id: string;
  code: string;
  name: string;
  department: { id: string; code: string; name: string };
  leader: { id: string; employeeNo: string; fullName: string } | null;
  members: Array<{ id: string; employeeId: string; employee: { fullName: string } | null; shareWeight: string }>;
}

interface AssignmentView {
  id: string;
  assignedDate: string;
  workOrder: { id: string; workOrderNo: string; productConfiguration: string | null };
  stageName: string;
  departmentName: string;
  stageStatus: string;
  employee: { id: string; employeeNo: string; fullName: string } | null;
  team: { id: string; code: string; name: string } | null;
  targetQty: string;
  completedQty: string;
  status: string;
}

export function ShopfloorTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canAssign = can('manufacturing.assignments.manage') || can('manufacturing.orders.manage');
  const canExecute = can('manufacturing.shopfloor.execute') || can('manufacturing.orders.manage');

  const [deptFilter, setDeptFilter] = React.useState('');
  const [qrSearch, setQrSearch] = React.useState('');
  const [qrModalCode, setQrModalCode] = React.useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = React.useState<string>('');

  // Assign modal
  const [assignStage, setAssignStage] = React.useState<ShopfloorStage | null>(null);
  const [assignDate, setAssignDate] = React.useState(todayIso());
  const [assignEmpId, setAssignEmpId] = React.useState('');
  const [assignTeamId, setAssignTeamId] = React.useState('');
  const [assignTarget, setAssignTarget] = React.useState('1');
  const [assignErr, setAssignErr] = React.useState<string | null>(null);

  // Team modal
  const [teamOpen, setTeamOpen] = React.useState(false);
  const [tDeptId, setTDeptId] = React.useState('');
  const [tCode, setTCode] = React.useState('');
  const [tName, setTName] = React.useState('');
  const [tLeaderId, setTLeaderId] = React.useState('');
  const [tErr, setTErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!qrModalCode) return;
    void QRCode.toDataURL(qrModalCode, { width: 220, margin: 1 }).then(setQrDataUrl);
  }, [qrModalCode]);

  const departments = useQuery({
    queryKey: ['manufacturing', 'config', 'departments'],
    queryFn: async () => (await api.get<Array<{ id: string; code: string; name: string }>>('/manufacturing/config/departments')).data,
  });

  const queue = useQuery({
    queryKey: ['manufacturing', 'shopfloor', 'queue', deptFilter, qrSearch],
    queryFn: async () =>
      (
        await api.get<ShopfloorStage[]>('/manufacturing/shopfloor/queue', {
          departmentId: deptFilter || undefined,
          qrCode: qrSearch.trim() || undefined,
        })
      ).data,
  });

  const teams = useQuery({
    queryKey: ['manufacturing', 'teams'],
    queryFn: async () => (await api.get<MfgTeamView[]>('/manufacturing/teams')).data,
  });

  const assignments = useQuery({
    queryKey: ['manufacturing', 'assignments', todayIso()],
    queryFn: async () => (await api.get<AssignmentView[]>('/manufacturing/assignments', { date: todayIso() })).data,
  });

  const actionMut = useMutation({
    mutationFn: ({ stageId, eventType, qty, notes }: { stageId: string; eventType: string; qty?: string; notes?: string }) =>
      api.post(`/manufacturing/shopfloor/stages/${stageId}/action`, { eventType, qty, notes }),
    onSuccess: async () => {
      toast.success('Shop floor action recorded');
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
    },
    onError: (e) => toast.error(e),
  });

  const createAssignMut = useMutation({
    mutationFn: () =>
      api.post('/manufacturing/assignments', {
        workOrderId: assignStage!.workOrder.id,
        workOrderStageId: assignStage!.id,
        assignedDate: assignDate,
        employeeId: assignEmpId || undefined,
        teamId: assignTeamId || undefined,
        targetQty: assignTarget.trim() || '1',
      }),
    onSuccess: async () => {
      toast.success('Employee/team assigned to production stage');
      setAssignStage(null);
      setAssignEmpId('');
      setAssignTeamId('');
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
    },
    onError: (e) => setAssignErr(errorMessage(e)),
  });

  const createTeamMut = useMutation({
    mutationFn: () =>
      api.post('/manufacturing/teams', {
        departmentId: tDeptId,
        code: tCode.trim(),
        name: tName.trim(),
        leaderEmployeeId: tLeaderId || undefined,
        members: tLeaderId ? [{ employeeId: tLeaderId, shareWeight: '1' }] : [],
      }),
    onSuccess: async () => {
      toast.success('Production team created');
      setTeamOpen(false);
      setTCode('');
      setTName('');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'teams'] });
    },
    onError: (e) => setTErr(errorMessage(e)),
  });

  return (
    <div className="space-y-6">
      {/* Shop Floor Live Queue */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-primary" aria-hidden="true" />
              Shop Floor Workspace &amp; Stage Execution
            </CardTitle>
            <CardDescription>Scan a Manufacturing Order QR code or filter by department to start, pause, log output, report shortages/wastage, and advance stages.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Input
              aria-label="Scan QR or WO number"
              className="w-52 font-mono"
              placeholder="Scan QR / MO-..."
              value={qrSearch}
              onChange={(e) => setQrSearch(e.target.value)}
            />
            <Select aria-label="Filter by department" className="w-48" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
              <option value="">All departments</option>
              {(departments.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          {(queue.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No active shop floor stages ready right now. Submit &amp; schedule a branch order with a workflow template first.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {(queue.data ?? []).map((s) => (
                <div key={s.id} className="rounded-lg border border-border bg-card p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold">{s.workOrder.workOrderNo}</span>
                        <StatusBadge status={s.status} />
                      </div>
                      <p className="text-xs font-medium text-foreground mt-0.5">{s.department.name} — {s.stageName}</p>
                      <p className="text-xs text-muted-foreground">
                        {s.workOrder.productConfiguration ?? 'Std'} · Target {formatDecimal(s.targetQty)} · Done {formatDecimal(s.completedQty)}
                      </p>
                    </div>
                    <Button size="sm" variant="ghost" title="Show QR label" onClick={() => setQrModalCode(s.workOrder.qrCode ?? `MO:${s.workOrder.workOrderNo}`)}>
                      <QrCode className="h-4 w-4" />
                    </Button>
                  </div>
                  {s.workOrder.specialInstructions ? (
                    <p className="rounded bg-muted/40 px-2 py-1 text-xs text-muted-foreground">{s.workOrder.specialInstructions}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {canExecute && (s.status === 'ready' || s.status === 'rework') ? (
                      <Button size="sm" onClick={() => actionMut.mutate({ stageId: s.id, eventType: 'start' })}>
                        <Play className="h-3.5 w-3.5" /> Start
                      </Button>
                    ) : null}
                    {canExecute && s.status === 'in_progress' ? (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => actionMut.mutate({ stageId: s.id, eventType: 'pause' })}>
                          <Pause className="h-3.5 w-3.5" /> Pause
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => actionMut.mutate({ stageId: s.id, eventType: 'output', qty: '1' })}>
                          +1 Output
                        </Button>
                        <Button size="sm" variant="success" onClick={() => actionMut.mutate({ stageId: s.id, eventType: 'transfer_next' })}>
                          <ArrowRight className="h-3.5 w-3.5" /> Complete &amp; Next
                        </Button>
                      </>
                    ) : null}
                    {canExecute && s.status === 'paused' ? (
                      <Button size="sm" onClick={() => actionMut.mutate({ stageId: s.id, eventType: 'resume' })}>
                        <Play className="h-3.5 w-3.5" /> Resume
                      </Button>
                    ) : null}
                    {canAssign ? (
                      <Button size="sm" variant="ghost" onClick={() => { setAssignErr(null); setAssignStage(s); setAssignTarget(formatDecimal(s.targetQty)); }}>
                        <Users className="h-3.5 w-3.5" /> Assign ({s.assignmentsCount})
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Production Teams & Today's Employee Assignments */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Factory Production Teams</CardTitle>
              <CardDescription>Department teams with leaders and incentive sharing weights.</CardDescription>
            </div>
            {canAssign ? (
              <Button size="sm" variant="secondary" onClick={() => { setTErr(null); setTeamOpen(true); }}>
                <Plus className="h-3.5 w-3.5" /> New Team
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {(teams.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No production teams configured yet.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border text-xs">
                {(teams.data ?? []).map((t) => (
                  <div key={t.id} className="flex items-center justify-between p-2.5">
                    <div>
                      <p className="font-medium">{t.name} <span className="font-mono text-muted-foreground">({t.code})</span></p>
                      <p className="text-muted-foreground">{t.department.name} · Leader: {t.leader?.fullName ?? 'Unassigned'} · {t.members.length} member(s)</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Today&apos;s Daily Assignments ({formatDate(todayIso())})</CardTitle>
            <CardDescription>Employee and team allocations with live completion tracking.</CardDescription>
          </CardHeader>
          <CardContent>
            {(assignments.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No daily assignments recorded for today.</p>
            ) : (
              <div className="divide-y divide-border rounded-md border border-border text-xs">
                {(assignments.data ?? []).map((a) => (
                  <div key={a.id} className="flex items-center justify-between p-2.5">
                    <div>
                      <p className="font-medium">{a.employee?.fullName ?? a.team?.name ?? '-'} → {a.workOrder.workOrderNo}</p>
                      <p className="text-muted-foreground">{a.departmentName} · {a.stageName} · {formatDecimal(a.completedQty)}/{formatDecimal(a.targetQty)}</p>
                    </div>
                    <StatusBadge status={a.status} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* QR Code Dialog */}
      <Dialog open={Boolean(qrModalCode)} onOpenChange={(o) => !o && setQrModalCode(null)}>
        <DialogContent title="Manufacturing Order QR Label">
          <div className="flex flex-col items-center gap-3 py-4">
            {qrDataUrl ? <img src={qrDataUrl} alt={qrModalCode ?? 'QR'} className="rounded border border-border p-2" /> : null}
            <p className="font-mono text-sm font-semibold">{qrModalCode}</p>
          </div>
        </DialogContent>
      </Dialog>

      {/* Assign Employee/Team Dialog */}
      <Dialog open={Boolean(assignStage)} onOpenChange={(o) => !o && setAssignStage(null)}>
        <DialogContent title={assignStage ? `Assign — ${assignStage.workOrder.workOrderNo} (${assignStage.stageName})` : 'Assign'}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createAssignMut.mutate(); }}>
            <FormError message={assignErr} />
            <Field label="Assigned Date" htmlFor="as-date" required>
              <Input id="as-date" type="date" required value={assignDate} onChange={(e) => setAssignDate(e.target.value)} />
            </Field>
            <Field label="Assign Individual Employee" htmlFor="as-emp">
              <EmployeePicker id="as-emp" value={assignEmpId} onChange={setAssignEmpId} />
            </Field>
            <Field label="Or Assign Production Team" htmlFor="as-team">
              <Select id="as-team" value={assignTeamId} onChange={(e) => setAssignTeamId(e.target.value)}>
                <option value="">None (Individual)</option>
                {(teams.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.department.name})</option>)}
              </Select>
            </Field>
            <Field label="Daily Target Qty" htmlFor="as-tgt" required>
              <Input id="as-tgt" required className="font-mono" value={assignTarget} onChange={(e) => setAssignTarget(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setAssignStage(null)}>Cancel</Button>
              <Button type="submit" loading={createAssignMut.isPending}>Assign</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Team Dialog */}
      <Dialog open={teamOpen} onOpenChange={setTeamOpen}>
        <DialogContent title="New Production Team">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createTeamMut.mutate(); }}>
            <FormError message={tErr} />
            <Field label="Department" htmlFor="tm-dept" required>
              <Select id="tm-dept" required value={tDeptId} onChange={(e) => setTDeptId(e.target.value)}>
                <option value="">Select department...</option>
                {(departments.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Team Code" htmlFor="tm-code" required>
                <Input id="tm-code" required placeholder="e.g. UPH-TEAM-A" value={tCode} onChange={(e) => setTCode(e.target.value)} />
              </Field>
              <Field label="Team Name" htmlFor="tm-name" required>
                <Input id="tm-name" required placeholder="e.g. Upholstery Team A" value={tName} onChange={(e) => setTName(e.target.value)} />
              </Field>
            </div>
            <Field label="Team Leader (optional)" htmlFor="tm-lead">
              <EmployeePicker id="tm-lead" value={tLeaderId} onChange={setTLeaderId} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setTeamOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createTeamMut.isPending}>Create Team</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
