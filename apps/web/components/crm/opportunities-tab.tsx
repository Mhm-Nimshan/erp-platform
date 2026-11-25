'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Plus, Trophy, XCircle } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal } from '@/lib/utils';
import type { CrmCustomerBrief, CrmForecast, CrmOpportunity, CrmPipeline, CrmPipelineReport } from './types';

function CreateOpportunityDialog({
  open,
  onOpenChange,
  pipelines,
  customers,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  pipelines: CrmPipeline[];
  customers: CrmCustomerBrief[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const defaultPipe = pipelines.find((p) => p.isDefault) ?? pipelines[0];
  const [name, setName] = React.useState('');
  const [customerId, setCustomerId] = React.useState('');
  const [pipelineId, setPipelineId] = React.useState(defaultPipe?.id ?? '');
  const [stageId, setStageId] = React.useState('');
  const [value, setValue] = React.useState('');
  const [currency, setCurrency] = React.useState('LKR');
  const [expectedCloseDate, setExpectedCloseDate] = React.useState('');
  const [probability, setProbability] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const selectedPipe = pipelines.find((p) => p.id === pipelineId) ?? defaultPipe;
  const activeStages = (selectedPipe?.stages ?? []).filter((s) => s.isActive);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !customerId || !value.trim()) {
      setError('Name, customer, and deal value are required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/crm/opportunities', {
        name: name.trim(),
        customerId,
        ...(pipelineId ? { pipelineId } : {}),
        ...(stageId ? { stageId } : {}),
        value: value.trim(),
        ...(currency.trim() ? { currency: currency.trim().toUpperCase() } : {}),
        ...(expectedCloseDate ? { expectedCloseDate } : {}),
        ...(probability.trim() ? { probability: Number(probability) } : {}),
      });
      toast.success('Opportunity created');
      await qc.invalidateQueries({ queryKey: ['crm'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New opportunity" description="Track a deal through your sales pipeline." className="max-w-lg">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="Opportunity name" htmlFor="opp-name" required>
            <Input id="opp-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          <Field label="Customer" htmlFor="opp-cust" required>
            <Select id="opp-cust" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
              <option value="">Select active customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.customerCode} — {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Pipeline" htmlFor="opp-pipe">
              <Select
                id="opp-pipe"
                value={pipelineId}
                onChange={(e) => {
                  setPipelineId(e.target.value);
                  setStageId('');
                }}
              >
                <option value="">Default pipeline</option>
                {pipelines.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Stage" htmlFor="opp-stage">
              <Select id="opp-stage" value={stageId} onChange={(e) => setStageId(e.target.value)}>
                <option value="">First active stage</option>
                {activeStages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.probability}%)
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Value" htmlFor="opp-val" required>
              <Input id="opp-val" value={value} onChange={(e) => setValue(e.target.value)} placeholder="150000.00" required />
            </Field>
            <Field label="Currency" htmlFor="opp-cur">
              <Input id="opp-cur" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
            </Field>
            <Field label="Win prob. (%)" htmlFor="opp-prob" hint="Optional override">
              <Input id="opp-prob" type="number" min={0} max={100} step="0.01" value={probability} onChange={(e) => setProbability(e.target.value)} />
            </Field>
          </div>
          <Field label="Expected close date" htmlFor="opp-close">
            <Input id="opp-close" type="date" value={expectedCloseDate} onChange={(e) => setExpectedCloseDate(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create opportunity
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveStageDialog({
  opp,
  pipelines,
  open,
  onOpenChange,
}: {
  opp: CrmOpportunity;
  pipelines: CrmPipeline[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const pipe = pipelines.find((p) => p.id === opp.pipeline.id);
  const candidates = (pipe?.stages ?? []).filter((s) => s.isActive && s.id !== opp.stage.id);
  const [stageId, setStageId] = React.useState(candidates[0]?.id ?? '');
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!stageId) {
      setError('Select a target stage.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/crm/opportunities/${opp.id}/move-stage`, {
        version: opp.version,
        stageId,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success('Opportunity stage updated');
      await qc.invalidateQueries({ queryKey: ['crm'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Move stage — ${opp.name}`} description={`Current stage: ${opp.stage.name}`}>
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="Target stage" htmlFor="ms-stage" required>
            <Select id="ms-stage" value={stageId} onChange={(e) => setStageId(e.target.value)} required>
              {candidates.length === 0 ? <option value="">No other active stages</option> : null}
              {candidates.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.probability}%)
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Note" htmlFor="ms-note">
            <Textarea id="ms-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional stage transition note" />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting} disabled={candidates.length === 0}>
              Move stage
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CloseOppDialog({
  opp,
  outcome,
  open,
  onOpenChange,
}: {
  opp: CrmOpportunity;
  outcome: 'win' | 'lose';
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (outcome === 'lose' && text.trim().length < 2) {
      setError('A loss reason (at least 2 characters) is required.');
      return;
    }
    setSubmitting(true);
    try {
      if (outcome === 'win') {
        await api.post(`/crm/opportunities/${opp.id}/win`, {
          version: opp.version,
          ...(text.trim() ? { note: text.trim() } : {}),
        });
        toast.success(`Opportunity "${opp.name}" marked won!`);
      } else {
        await api.post(`/crm/opportunities/${opp.id}/lose`, {
          version: opp.version,
          reason: text.trim(),
        });
        toast.success(`Opportunity "${opp.name}" marked lost`);
      }
      await qc.invalidateQueries({ queryKey: ['crm'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={outcome === 'win' ? `Win opportunity — ${opp.name}` : `Lose opportunity — ${opp.name}`}
        description={`Deal value: ${formatDecimal(opp.value)} ${opp.currency}`}
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label={outcome === 'win' ? 'Closing note' : 'Loss reason'} htmlFor="close-opp-txt" required={outcome === 'lose'}>
            <Textarea
              id="close-opp-txt"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={outcome === 'win' ? 'Optional closing note...' : 'Why was this deal lost?'}
            />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant={outcome === 'lose' ? 'destructive' : 'default'} loading={submitting}>
              {outcome === 'win' ? 'Mark won' : 'Mark lost'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function OpportunitiesTab() {
  const { can } = useSession();
  const canView = can('crm.opportunities.view');
  const canManage = can('crm.opportunities.manage');
  const canCustomers = can('crm.customers.view');

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [q, setQ] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [pipelineFilter, setPipelineFilter] = React.useState('');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [moveTarget, setMoveTarget] = React.useState<CrmOpportunity | null>(null);
  const [closeTarget, setCloseTarget] = React.useState<{ opp: CrmOpportunity; outcome: 'win' | 'lose' } | null>(null);

  const pipelines = useQuery({
    queryKey: ['crm', 'pipelines', 'active'],
    enabled: canView,
    queryFn: async () => (await api.get<CrmPipeline[]>('/crm/pipelines')).data,
  });

  const customers = useQuery({
    queryKey: ['crm', 'customers', 'active-lookup'],
    enabled: canView && canCustomers && canManage,
    queryFn: async () => (await listOf<CrmCustomerBrief>('/crm/customers', { status: 'active', pageSize: 100 })).items,
  });

  const forecast = useQuery({
    queryKey: ['crm', 'opportunities', 'forecast', pipelineFilter],
    enabled: canView,
    queryFn: async () =>
      (await api.get<CrmForecast>('/crm/opportunities/forecast', { pipelineId: pipelineFilter || undefined })).data,
  });

  const report = useQuery({
    queryKey: ['crm', 'opportunities', 'report', pipelineFilter],
    enabled: canView && (pipelines.data?.length ?? 0) > 0,
    queryFn: async () =>
      (await api.get<CrmPipelineReport>('/crm/opportunities/report', { pipelineId: pipelineFilter || undefined })).data,
  });

  const opps = useQuery({
    queryKey: ['crm', 'opportunities', query, q, statusFilter, pipelineFilter],
    enabled: canView,
    queryFn: () =>
      apiRequest<CrmOpportunity[], PageMeta>('/crm/opportunities', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          q: q || undefined,
          status: statusFilter || undefined,
          pipelineId: pipelineFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const columns: Column<CrmOpportunity>[] = [
    {
      key: 'name',
      header: 'Opportunity',
      sortKey: 'name',
      cell: (o) => (
        <div>
          <p className="font-medium">{o.name}</p>
          <p className="text-xs text-muted-foreground">
            {o.customer ? `${o.customer.customerCode} · ${o.customer.name}` : o.lead ? `${o.lead.leadNo} · ${o.lead.name}` : '-'}
          </p>
        </div>
      ),
    },
    {
      key: 'stage',
      header: 'Pipeline / Stage',
      cell: (o) => (
        <div className="text-xs">
          <p className="font-medium">{o.stage.name}</p>
          <p className="text-muted-foreground">{o.pipeline.name}</p>
        </div>
      ),
    },
    {
      key: 'value',
      header: 'Value',
      sortKey: 'value',
      className: 'text-right',
      cell: (o) => (
        <div className="font-mono text-xs">
          <p className="font-medium">
            {formatDecimal(o.value)} {o.currency}
          </p>
          <p className="text-muted-foreground">
            Wtd {formatDecimal(o.weightedValue)} ({o.probability}%)
          </p>
        </div>
      ),
    },
    {
      key: 'close',
      header: 'Expected close',
      sortKey: 'expectedCloseDate',
      cell: (o) => <span className="text-xs">{formatDate(o.expectedCloseDate)}</span>,
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (o) => <StatusBadge status={o.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (o) =>
        canManage && o.status === 'open' ? (
          <div className="flex justify-end gap-1">
            <Button size="sm" variant="ghost" onClick={() => setMoveTarget(o)} title="Move stage">
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              Stage
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setCloseTarget({ opp: o, outcome: 'win' })} title="Mark won">
              <Trophy className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              Win
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setCloseTarget({ opp: o, outcome: 'lose' })} title="Mark lost">
              <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
              Lose
            </Button>
          </div>
        ) : null,
    },
  ];

  if (!canView) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">You do not have permission to view opportunities.</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Forecast & Pipeline Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Open deals</p>
            {forecast.isPending ? <Skeleton className="mt-2 h-7 w-20" /> : <p className="mt-1 text-2xl font-semibold">{forecast.data?.count ?? 0}</p>}
            <p className="mt-1 text-xs text-muted-foreground">Total value {formatDecimal(forecast.data?.value ?? '0')}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Weighted forecast</p>
            {forecast.isPending ? (
              <Skeleton className="mt-2 h-7 w-28" />
            ) : (
              <p className="mt-1 font-mono text-xl font-semibold text-primary">{formatDecimal(forecast.data?.weightedValue ?? '0')}</p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">{forecast.data?.byMonth.length ?? 0} forecast buckets</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Won deals</p>
            {report.isPending ? <Skeleton className="mt-2 h-7 w-24" /> : <p className="mt-1 font-mono text-xl font-semibold text-success">{formatDecimal(report.data?.won.value ?? '0')}</p>}
            <p className="mt-1 text-xs text-muted-foreground">
              {report.data?.won.count ?? 0} won · {report.data?.lost.count ?? 0} lost
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Win rate / Cycle</p>
            {report.isPending ? (
              <Skeleton className="mt-2 h-7 w-24" />
            ) : (
              <p className="mt-1 text-xl font-semibold">
                {report.data?.winRatePercent ? `${report.data.winRatePercent}%` : '-'}
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Avg cycle: {report.data?.averageCycleDays ? `${report.data.averageCycleDays} days` : '-'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Stage Funnel Breakdown */}
      {report.data && report.data.stages.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Pipeline stages — {report.data.pipeline.name}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {report.data.stages.map((s) => (
                <div key={s.stageId} className="rounded-md border border-border bg-muted/20 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{s.name}</span>
                    <Badge tone="neutral">{s.probability}%</Badge>
                  </div>
                  <p className="mt-2 font-mono text-sm font-semibold">{formatDecimal(s.value)}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.count} open · weighted {formatDecimal(s.weightedValue)}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Opportunities Table */}
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <SearchBox
              value={q}
              onChange={(v) => {
                setQ(v);
                setQuery((prev) => ({ ...prev, page: 1 }));
              }}
              placeholder="Search opportunities..."
              label="Search opportunities"
            />
            <Select
              aria-label="Filter by status"
              className="sm:w-36"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setQuery((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="won">Won</option>
              <option value="lost">Lost</option>
            </Select>
            <Select
              aria-label="Filter by pipeline"
              className="sm:w-44"
              value={pipelineFilter}
              onChange={(e) => {
                setPipelineFilter(e.target.value);
                setQuery((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <option value="">All pipelines</option>
              {(pipelines.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          {canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New opportunity
            </Button>
          ) : null}
        </div>

        <DataTable
          caption="CRM Opportunities"
          columns={columns}
          rows={opps.data?.data}
          meta={opps.data?.meta}
          query={query}
          onQueryChange={(patch) => setQuery((prev) => ({ ...prev, ...patch }))}
          loading={opps.isFetching}
          error={opps.error}
          onRetry={() => void opps.refetch()}
          rowKey={(o) => o.id}
          emptyTitle="No opportunities found"
          emptyDescription="Create an opportunity or convert a lead."
        />
      </Card>

      {createOpen ? (
        <CreateOpportunityDialog
          open
          onOpenChange={setCreateOpen}
          pipelines={pipelines.data ?? []}
          customers={customers.data ?? []}
        />
      ) : null}
      {moveTarget ? (
        <MoveStageDialog
          key={moveTarget.id}
          opp={moveTarget}
          pipelines={pipelines.data ?? []}
          open
          onOpenChange={(o) => !o && setMoveTarget(null)}
        />
      ) : null}
      {closeTarget ? (
        <CloseOppDialog
          key={`${closeTarget.opp.id}-${closeTarget.outcome}`}
          opp={closeTarget.opp}
          outcome={closeTarget.outcome}
          open
          onOpenChange={(o) => !o && setCloseTarget(null)}
        />
      ) : null}
    </div>
  );
}
