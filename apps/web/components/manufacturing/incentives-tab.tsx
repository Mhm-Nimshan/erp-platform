'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, CheckCircle2, Plus, Printer, Send, XCircle } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, formatMoney, todayIso } from '@/lib/utils';

interface TargetRuleView {
  id: string;
  code: string;
  name: string;
  effectiveFrom: string;
  ruleType: string;
  setEquivalentFactor: string;
  partialCompletionRule: string;
  teamSplitMethod: string;
  requireQcApproval: boolean;
  currency: string;
  slabs: Array<{ id: string; slabOrder: number; fromSet: string; toSet: string | null; incentivePerSet: string }>;
}

interface IncentiveEntryView {
  id: string;
  entryNo: string;
  workDate: string;
  employee: { id: string; employeeNo: string; fullName: string } | null;
  workOrder: { id: string; workOrderNo: string; productConfiguration: string | null } | null;
  setsCompleted: string;
  grossIncentive: string;
  adjustmentAmount: string;
  netIncentive: string;
  currency: string;
  status: string;
}

interface DailyEarningRow {
  employeeId: string;
  employeeNo: string;
  fullName: string;
  department: string;
  payType: string;
  setsCompleted: string;
  basicDailySalary: string;
  approvedIncentives: string;
  overtimePay: string;
  otherAllowances: string;
  authorizedDeductions: string;
  netDailyEarnings: string;
}

export function IncentivesTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canManageTargets = can('manufacturing.targets.manage') || can('manufacturing.settings.manage');
  const canApprove = can('manufacturing.incentives.approve') || can('payroll.process');

  const [earningsDate, setEarningsDate] = React.useState(todayIso());
  const [ruleOpen, setRuleOpen] = React.useState(false);
  const [postOpen, setPostOpen] = React.useState(false);

  // Target Rule form (pre-populated with illustrative editable slabs)
  const [rCode, setRCode] = React.useState('');
  const [rName, setRName] = React.useState('');
  const [rEff, setREff] = React.useState(todayIso());
  const [rCurrency, setRCurrency] = React.useState('LKR');
  const [rPartial, setRPartial] = React.useState<'pro_rata' | 'threshold_only' | 'none'>('pro_rata');
  const [rSplit, setRSplit] = React.useState<'equal' | 'by_weight' | 'leader_bonus'>('equal');
  const [rQc, setRQc] = React.useState(true);
  const [slabs, setSlabs] = React.useState([
    { slabOrder: 1, fromSet: '1', toSet: '1', incentivePerSet: '500' },
    { slabOrder: 2, fromSet: '2', toSet: '2', incentivePerSet: '750' },
    { slabOrder: 3, fromSet: '3', toSet: '3', incentivePerSet: '1000' },
    { slabOrder: 4, fromSet: '4', toSet: '', incentivePerSet: '1250' },
  ]);
  const [rErr, setRErr] = React.useState<string | null>(null);

  // Post to Payroll form
  const [runId, setRunId] = React.useState('');
  const [postFrom, setPostFrom] = React.useState(todayIso().slice(0, 8) + '01');
  const [postTo, setPostTo] = React.useState(todayIso());

  const targets = useQuery({
    queryKey: ['manufacturing', 'targets'],
    queryFn: async () => (await api.get<TargetRuleView[]>('/manufacturing/targets')).data,
  });

  const incentives = useQuery({
    queryKey: ['manufacturing', 'incentives'],
    queryFn: async () => (await api.get<IncentiveEntryView[]>('/manufacturing/incentives')).data,
  });

  const dailyEarnings = useQuery({
    queryKey: ['manufacturing', 'daily-earnings', earningsDate],
    queryFn: async () => (await api.get<{ date: string; rows: DailyEarningRow[] }>('/manufacturing/incentives/daily-earnings', { date: earningsDate })).data,
  });

  const draftRuns = useQuery({
    queryKey: ['payroll', 'runs', 'draft-lookup'],
    enabled: postOpen,
    queryFn: async () => (await listOf<{ id: string; runNo: string; year: number; month: number }>('/payroll/runs', { status: 'draft', pageSize: 50 })).items,
  });

  const createRuleMut = useMutation({
    mutationFn: () =>
      api.post('/manufacturing/targets', {
        code: rCode.trim(),
        name: rName.trim(),
        effectiveFrom: rEff,
        currency: rCurrency.trim() || 'LKR',
        partialCompletionRule: rPartial,
        teamSplitMethod: rSplit,
        requireQcApproval: rQc,
        slabs: slabs.map((s, i) => ({
          slabOrder: i + 1,
          fromSet: s.fromSet,
          toSet: s.toSet.trim() ? s.toSet.trim() : null,
          incentivePerSet: s.incentivePerSet,
        })),
      }),
    onSuccess: async () => {
      toast.success('Target & progressive incentive rule created');
      setRuleOpen(false);
      setRCode('');
      setRName('');
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'targets'] });
    },
    onError: (e) => setRErr(errorMessage(e)),
  });

  const decideMut = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' }) =>
      api.post(`/manufacturing/incentives/${id}/decide`, { action }),
    onSuccess: async () => {
      toast.success('Incentive entry updated');
      await qc.invalidateQueries({ queryKey: ['manufacturing'] });
    },
    onError: (e) => toast.error(e),
  });

  const postPayrollMut = useMutation({
    mutationFn: () =>
      api.post<{ postedCount: number; totalAmount: string }>('/manufacturing/incentives/post-to-payroll', {
        payrollRunId: runId,
        from: postFrom,
        to: postTo,
      }),
    onSuccess: async (res) => {
      toast.success(`Posted ${res.data.postedCount} incentive(s) totaling ${formatMoney(res.data.totalAmount)} to Payroll`);
      setPostOpen(false);
      await qc.invalidateQueries({ queryKey: ['manufacturing', 'incentives'] });
    },
    onError: (e) => toast.error(e),
  });

  return (
    <div className="space-y-6">
      {/* Configurable Target Rules & Progressive Slabs */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-4 w-4 text-primary" />
              Configurable Production Target Rules &amp; Progressive Incentive Slabs
            </CardTitle>
            <CardDescription>Define effective-dated progressive slabs, set-equivalents, partial completion rules, QC gating, and team incentive splitting.</CardDescription>
          </div>
          {canManageTargets ? (
            <Button size="sm" onClick={() => { setRErr(null); setRuleOpen(true); }}>
              <Plus className="h-4 w-4" /> New Target Rule
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {(targets.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No production target rules configured yet.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {(targets.data ?? []).map((t) => (
                <div key={t.id} className="rounded-md border border-border p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-sm">{t.name}</span>{' '}
                      <span className="font-mono text-muted-foreground">({t.code})</span>
                    </div>
                    <Badge tone={t.requireQcApproval ? 'warning' : 'success'}>
                      {t.requireQcApproval ? 'QC Required' : 'Auto-Approve'}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    Effective {formatDate(t.effectiveFrom)} · Split: {t.teamSplitMethod} · Partial: {t.partialCompletionRule}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {t.slabs.map((s) => (
                      <Badge key={s.id} tone="info">
                        Set {formatDecimal(s.fromSet)}{s.toSet ? (s.toSet === s.fromSet ? '' : `–${formatDecimal(s.toSet)}`) : '+'}: {formatMoney(s.incentivePerSet, t.currency)}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Live Daily Earnings Sheet */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Daily Employee Earnings Sheet</CardTitle>
            <CardDescription>Daily Earnings = Basic Daily Salary + Approved Production Incentives + Overtime + Allowances − Deductions</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="Earnings date" className="w-40" value={earningsDate} onChange={(e) => setEarningsDate(e.target.value)} />
            <Button size="sm" variant="secondary" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                  <th className="px-3 py-2">Employee</th>
                  <th className="px-3 py-2">Dept</th>
                  <th className="px-3 py-2 text-right">Sets</th>
                  <th className="px-3 py-2 text-right">Basic Daily</th>
                  <th className="px-3 py-2 text-right">Approved Incentives</th>
                  <th className="px-3 py-2 text-right">Overtime</th>
                  <th className="px-3 py-2 text-right">Net Daily Earnings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(dailyEarnings.data?.rows ?? []).length === 0 ? (
                  <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">No attendance or production incentive records for {formatDate(earningsDate)}.</td></tr>
                ) : (
                  (dailyEarnings.data?.rows ?? []).map((r) => (
                    <tr key={r.employeeId}>
                      <td className="px-3 py-2 font-medium">{r.employeeNo} — {r.fullName}</td>
                      <td className="px-3 py-2">{r.department}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatDecimal(r.setsCompleted)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatMoney(r.basicDailySalary)}</td>
                      <td className="px-3 py-2 text-right font-mono text-success">{formatMoney(r.approvedIncentives)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatMoney(r.overtimePay)}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{formatMoney(r.netDailyEarnings)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Incentive Ledger & Payroll Posting */}
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Production Incentive Ledger</CardTitle>
            <CardDescription>Deduplication-protected incentive entries ready for HR/Payroll approval and posting.</CardDescription>
          </div>
          {canApprove ? (
            <Button size="sm" variant="secondary" onClick={() => setPostOpen(true)}>
              <Send className="h-3.5 w-3.5" /> Post Approved to Payroll Run
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {(incentives.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No incentive entries calculated yet.</p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border text-xs">
              {(incentives.data ?? []).map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                  <div>
                    <p className="font-medium">{e.entryNo} · {e.employee?.fullName ?? '-'} · {e.workOrder?.workOrderNo ?? '-'}</p>
                    <p className="text-muted-foreground">
                      {formatDate(e.workDate)} · Sets {formatDecimal(e.setsCompleted)} · Net {formatMoney(e.netIncentive, e.currency)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={e.status} />
                    {canApprove && e.status === 'pending_qc' ? (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => decideMut.mutate({ id: e.id, action: 'approve' })}>
                          <CheckCircle2 className="h-3.5 w-3.5 text-success" /> Approve
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => decideMut.mutate({ id: e.id, action: 'reject' })}>
                          <XCircle className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* New Target Rule Dialog */}
      <Dialog open={ruleOpen} onOpenChange={setRuleOpen}>
        <DialogContent className="max-w-2xl" title="New Production Target & Progressive Incentive Rule">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); createRuleMut.mutate(); }}>
            <FormError message={rErr} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Rule Code" htmlFor="tr-code" required><Input id="tr-code" required placeholder="e.g. SOFA-SLAB-2026" value={rCode} onChange={(e) => setRCode(e.target.value)} /></Field>
              <Field label="Rule Name" htmlFor="tr-name" required><Input id="tr-name" required placeholder="e.g. Standard Sofa Progressive Slabs" value={rName} onChange={(e) => setRName(e.target.value)} /></Field>
              <Field label="Effective From" htmlFor="tr-eff" required><Input id="tr-eff" type="date" required value={rEff} onChange={(e) => setREff(e.target.value)} /></Field>
              <Field label="Currency" htmlFor="tr-cur"><Input id="tr-cur" maxLength={3} value={rCurrency} onChange={(e) => setRCurrency(e.target.value.toUpperCase())} /></Field>
              <Field label="Partial Completion Rule" htmlFor="tr-part">
                <Select id="tr-part" value={rPartial} onChange={(e) => setRPartial(e.target.value as 'pro_rata' | 'threshold_only' | 'none')}>
                  <option value="pro_rata">Pro-Rata</option>
                  <option value="threshold_only">Threshold Only</option>
                  <option value="none">Whole Sets Only</option>
                </Select>
              </Field>
              <Field label="Team Split Method" htmlFor="tr-spl">
                <Select id="tr-spl" value={rSplit} onChange={(e) => setRSplit(e.target.value as 'equal' | 'by_weight' | 'leader_bonus')}>
                  <option value="equal">Equal Split</option>
                  <option value="by_weight">By Member Weight</option>
                  <option value="leader_bonus">Leader Bonus (1.25×)</option>
                </Select>
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={rQc} onChange={(e) => setRQc(e.target.checked)} />
              Require Quality Control approval before incentive eligibility
            </label>
            <div className="space-y-2 border-t border-border pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-muted-foreground">Progressive Target Slabs</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSlabs((c) => [...c, { slabOrder: c.length + 1, fromSet: String(c.length + 1), toSet: '', incentivePerSet: '1250' }])}
                >
                  + Add Slab
                </Button>
              </div>
              {slabs.map((s, idx) => (
                <div key={idx} className="grid grid-cols-3 gap-2">
                  <Input placeholder="From Set" className="font-mono text-xs" value={s.fromSet} onChange={(e) => setSlabs((c) => c.map((x, i) => (i === idx ? { ...x, fromSet: e.target.value } : x)))} />
                  <Input placeholder="To Set (blank = ∞)" className="font-mono text-xs" value={s.toSet} onChange={(e) => setSlabs((c) => c.map((x, i) => (i === idx ? { ...x, toSet: e.target.value } : x)))} />
                  <Input placeholder="Incentive / Set" className="font-mono text-xs" value={s.incentivePerSet} onChange={(e) => setSlabs((c) => c.map((x, i) => (i === idx ? { ...x, incentivePerSet: e.target.value } : x)))} />
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRuleOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createRuleMut.isPending}>Save Target Rule</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Post Approved Incentives to Payroll Dialog */}
      <Dialog open={postOpen} onOpenChange={setPostOpen}>
        <DialogContent title="Post Approved Incentives to Payroll Run" description="Atomically adds approved production incentives to matching employees' bonusPay in a draft Payroll Run.">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); postPayrollMut.mutate(); }}>
            <Field label="Draft Payroll Run" htmlFor="pp-run" required>
              <Select id="pp-run" required value={runId} onChange={(e) => setRunId(e.target.value)}>
                <option value="">Select draft payroll run...</option>
                {(draftRuns.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.runNo} ({r.year}-{String(r.month).padStart(2, '0')})</option>)}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="From Date" htmlFor="pp-from" required><Input id="pp-from" type="date" required value={postFrom} onChange={(e) => setPostFrom(e.target.value)} /></Field>
              <Field label="To Date" htmlFor="pp-to" required><Input id="pp-to" type="date" required value={postTo} onChange={(e) => setPostTo(e.target.value)} /></Field>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setPostOpen(false)}>Cancel</Button>
              <Button type="submit" loading={postPayrollMut.isPending}>Post to Payroll</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
