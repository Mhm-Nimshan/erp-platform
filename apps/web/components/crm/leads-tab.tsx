'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightCircle, CheckSquare, Plus, RefreshCw, Target, Ticket, Users } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, Skeleton, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiError, api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal } from '@/lib/utils';
import type { CrmCodeName, CrmDashboardSummary, CrmLead, CrmPipeline, LeadStatus } from './types';

const LEAD_TRANSITIONS: Record<LeadStatus, ('new' | 'contacted' | 'qualified' | 'unqualified')[]> = {
  new: ['contacted', 'qualified', 'unqualified'],
  contacted: ['new', 'qualified', 'unqualified'],
  qualified: ['contacted', 'unqualified'],
  unqualified: ['new', 'contacted', 'qualified'],
  converted: [],
};

function CreateLeadDialog({
  open,
  onOpenChange,
  sources,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  sources: CrmCodeName[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [companyName, setCompanyName] = React.useState('');
  const [jobTitle, setJobTitle] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [sourceId, setSourceId] = React.useState('');
  const [industry, setIndustry] = React.useState('');
  const [city, setCity] = React.useState('');
  const [estimatedValue, setEstimatedValue] = React.useState('');
  const [notes, setNotes] = React.useState('');
  const [allowDuplicate, setAllowDuplicate] = React.useState(false);
  const [duplicateWarning, setDuplicateWarning] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!firstName.trim() || !lastName.trim()) {
      setError('First name and last name are required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/crm/leads', {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        ...(companyName.trim() ? { companyName: companyName.trim() } : {}),
        ...(jobTitle.trim() ? { jobTitle: jobTitle.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(sourceId ? { sourceId } : {}),
        ...(industry.trim() ? { industry: industry.trim() } : {}),
        ...(city.trim() ? { city: city.trim() } : {}),
        ...(estimatedValue.trim() ? { estimatedValue: estimatedValue.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(allowDuplicate ? { allowDuplicate: true } : {}),
      });
      toast.success('Lead created');
      await qc.invalidateQueries({ queryKey: ['crm'] });
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DUPLICATE_LEAD') {
        const list = err.details.map((d) => d.message).join('; ');
        setDuplicateWarning(list || err.displayMessage);
        setError('Potential duplicate detected. Check the override box below to create anyway.');
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New lead" description="Capture a prospective customer or business inquiry." className="max-w-xl">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="First name" htmlFor="lead-fn" required>
              <Input id="lead-fn" value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
            </Field>
            <Field label="Last name" htmlFor="lead-ln" required>
              <Input id="lead-ln" value={lastName} onChange={(e) => setLastName(e.target.value)} required />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Company" htmlFor="lead-co">
              <Input id="lead-co" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
            </Field>
            <Field label="Job title" htmlFor="lead-jt">
              <Input id="lead-jt" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Email" htmlFor="lead-em">
              <Input id="lead-em" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Phone" htmlFor="lead-ph">
              <Input id="lead-ph" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+94771234567" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Lead source" htmlFor="lead-src">
              <Select id="lead-src" value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                <option value="">None</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Industry" htmlFor="lead-ind">
              <Input id="lead-ind" value={industry} onChange={(e) => setIndustry(e.target.value)} />
            </Field>
            <Field label="City" htmlFor="lead-city">
              <Input id="lead-city" value={city} onChange={(e) => setCity(e.target.value)} />
            </Field>
          </div>
          <Field label="Estimated value" htmlFor="lead-val" hint="Decimal amount, e.g. 125000.00">
            <Input id="lead-val" value={estimatedValue} onChange={(e) => setEstimatedValue(e.target.value)} placeholder="0.00" />
          </Field>
          <Field label="Notes" htmlFor="lead-notes">
            <Textarea id="lead-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {duplicateWarning ? (
            <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs">
              <p className="font-medium text-warning">Matching records found:</p>
              <p className="mt-1 text-foreground">{duplicateWarning}</p>
              <label className="mt-2 flex items-center gap-2 font-medium">
                <Checkbox checked={allowDuplicate} onChange={(e) => setAllowDuplicate(e.target.checked)} />
                Create lead anyway (override duplicate check)
              </label>
            </div>
          ) : null}
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create lead
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LeadStatusDialog({
  lead,
  open,
  onOpenChange,
}: {
  lead: CrmLead;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const allowed = LEAD_TRANSITIONS[lead.status] ?? [];
  const [status, setStatus] = React.useState<'new' | 'contacted' | 'qualified' | 'unqualified'>(allowed[0] ?? 'contacted');
  const [reason, setReason] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (status === 'unqualified' && reason.trim().length < 2) {
      setError('A reason (at least 2 characters) is required when marking a lead unqualified.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(`/crm/leads/${lead.id}/status`, {
        version: lead.version,
        status,
        ...(status === 'unqualified' ? { reason: reason.trim() } : {}),
      });
      toast.success(`Lead ${lead.leadNo} marked ${status}`);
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
      <DialogContent title={`Change status — ${lead.leadNo}`} description={`${lead.fullName}${lead.companyName ? ` (${lead.companyName})` : ''}`}>
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="New status" htmlFor="ls-status" required>
            <Select id="ls-status" value={status} onChange={(e) => setStatus(e.target.value as 'new' | 'contacted' | 'qualified' | 'unqualified')}>
              {allowed.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          {status === 'unqualified' ? (
            <Field label="Reason" htmlFor="ls-reason" required>
              <Textarea id="ls-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this lead unqualified?" />
            </Field>
          ) : null}
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Update status
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ConvertLeadDialog({
  lead,
  open,
  onOpenChange,
  pipelines,
}: {
  lead: CrmLead;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  pipelines: CrmPipeline[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const defaultType = lead.companyName ? 'business' : 'individual';
  const [customerType, setCustomerType] = React.useState<'individual' | 'business'>(defaultType);
  const [customerName, setCustomerName] = React.useState(lead.companyName || lead.fullName);
  const [creditLimit, setCreditLimit] = React.useState('0.00');
  const [paymentTermsDays, setPaymentTermsDays] = React.useState('30');
  const [createOpp, setCreateOpp] = React.useState(true);
  const [oppName, setOppName] = React.useState(`${lead.companyName || lead.fullName} Deal`);
  const defaultPipe = pipelines.find((p) => p.isDefault) ?? pipelines[0];
  const [pipelineId, setPipelineId] = React.useState(defaultPipe?.id ?? '');
  const [stageId, setStageId] = React.useState('');
  const [oppValue, setOppValue] = React.useState(lead.estimatedValue ?? '10000.00');
  const [expectedCloseDate, setExpectedCloseDate] = React.useState('');
  const [allowDuplicate, setAllowDuplicate] = React.useState(false);
  const [dupMsg, setDupMsg] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const selectedPipe = pipelines.find((p) => p.id === pipelineId) ?? defaultPipe;
  const activeStages = (selectedPipe?.stages ?? []).filter((s) => s.isActive);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!customerName.trim()) {
      setError('Customer name is required.');
      return;
    }
    if (createOpp && (!oppName.trim() || !oppValue.trim())) {
      setError('Opportunity name and value are required.');
      return;
    }
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        version: lead.version,
        customer: {
          type: customerType,
          name: customerName.trim(),
          ...(creditLimit.trim() ? { creditLimit: creditLimit.trim() } : {}),
          ...(paymentTermsDays.trim() ? { paymentTermsDays: Number(paymentTermsDays) } : {}),
        },
        ...(allowDuplicate ? { allowDuplicate: true } : {}),
      };
      if (createOpp) {
        payload.opportunity = {
          name: oppName.trim(),
          value: oppValue.trim(),
          ...(pipelineId ? { pipelineId } : {}),
          ...(stageId ? { stageId } : {}),
          ...(expectedCloseDate ? { expectedCloseDate } : {}),
        };
      }
      await api.post(`/crm/leads/${lead.id}/convert`, payload);
      toast.success(`Lead ${lead.leadNo} converted to customer${createOpp ? ' and opportunity' : ''}`);
      await qc.invalidateQueries({ queryKey: ['crm'] });
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DUPLICATE_LEAD') {
        setDupMsg(err.details.map((d) => d.message).join('; ') || err.displayMessage);
        setError('Matching customer found. Check the override box to proceed.');
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Convert lead — ${lead.leadNo}`} description={`Convert ${lead.fullName} into a customer and optionally create an opportunity.`} className="max-w-xl">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Customer details</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Customer type" htmlFor="conv-type">
              <Select id="conv-type" value={customerType} onChange={(e) => setCustomerType(e.target.value as 'individual' | 'business')}>
                <option value="business">Business</option>
                <option value="individual">Individual</option>
              </Select>
            </Field>
            <Field label="Customer name" htmlFor="conv-name" required>
              <Input id="conv-name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Credit limit" htmlFor="conv-cl">
              <Input id="conv-cl" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} />
            </Field>
            <Field label="Payment terms (days)" htmlFor="conv-pt">
              <Input id="conv-pt" type="number" min={0} max={3650} value={paymentTermsDays} onChange={(e) => setPaymentTermsDays(e.target.value)} />
            </Field>
          </div>

          <div className="mt-1 border-t border-border pt-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <Checkbox checked={createOpp} onChange={(e) => setCreateOpp(e.target.checked)} />
              Also create a sales opportunity
            </label>
          </div>

          {createOpp ? (
            <div className="grid gap-3 rounded-md border border-border bg-muted/30 p-3">
              <Field label="Opportunity name" htmlFor="conv-opp-name" required>
                <Input id="conv-opp-name" value={oppName} onChange={(e) => setOppName(e.target.value)} required />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Pipeline" htmlFor="conv-pipe">
                  <Select
                    id="conv-pipe"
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
                <Field label="Initial stage" htmlFor="conv-stage">
                  <Select id="conv-stage" value={stageId} onChange={(e) => setStageId(e.target.value)}>
                    <option value="">First active stage</option>
                    {activeStages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.probability}%)
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Deal value" htmlFor="conv-val" required>
                  <Input id="conv-val" value={oppValue} onChange={(e) => setOppValue(e.target.value)} required />
                </Field>
                <Field label="Expected close date" htmlFor="conv-close">
                  <Input id="conv-close" type="date" value={expectedCloseDate} onChange={(e) => setExpectedCloseDate(e.target.value)} />
                </Field>
              </div>
            </div>
          ) : null}

          {dupMsg ? (
            <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs">
              <p className="font-medium text-warning">Matching customer found: {dupMsg}</p>
              <label className="mt-2 flex items-center gap-2 font-medium">
                <Checkbox checked={allowDuplicate} onChange={(e) => setAllowDuplicate(e.target.checked)} />
                Override duplicate check
              </label>
            </div>
          ) : null}

          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Convert lead
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LeadsTab() {
  const { can } = useSession();
  const canDashboard = can('crm.dashboard.view');
  const canLeads = can('crm.leads.view');
  const canCreate = can('crm.leads.create');
  const canUpdate = can('crm.leads.update');
  const canConvert = can('crm.leads.convert');
  const canOpps = can('crm.opportunities.view');

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [q, setQ] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [sourceFilter, setSourceFilter] = React.useState('');
  const [createOpen, setCreateOpen] = React.useState(false);
  const [statusLead, setStatusLead] = React.useState<CrmLead | null>(null);
  const [convertLead, setConvertLead] = React.useState<CrmLead | null>(null);

  const dashboard = useQuery({
    queryKey: ['crm', 'dashboard'],
    enabled: canDashboard,
    queryFn: async () => (await api.get<CrmDashboardSummary>('/crm/dashboard')).data,
  });

  const sources = useQuery({
    queryKey: ['crm', 'lead-sources', 'lookup'],
    enabled: canLeads,
    queryFn: async () => (await listOf<CrmCodeName>('/crm/lead-sources', { pageSize: 100 })).items,
  });

  const pipelines = useQuery({
    queryKey: ['crm', 'pipelines', 'lookup'],
    enabled: canOpps || canConvert,
    queryFn: async () => (await api.get<CrmPipeline[]>('/crm/pipelines')).data,
  });

  const leads = useQuery({
    queryKey: ['crm', 'leads', query, q, statusFilter, sourceFilter],
    enabled: canLeads,
    queryFn: () =>
      apiRequest<CrmLead[], PageMeta>('/crm/leads', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          q: q || undefined,
          status: statusFilter || undefined,
          sourceId: sourceFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const totalLeads = dashboard.data ? Object.values(dashboard.data.leadsByStatus).reduce((acc, n) => acc + n, 0) : 0;

  const columns: Column<CrmLead>[] = [
    { key: 'leadNo', header: 'Lead #', sortKey: 'leadNo', cell: (l) => <span className="font-mono text-xs">{l.leadNo}</span> },
    {
      key: 'name',
      header: 'Lead / Company',
      sortKey: 'firstName',
      cell: (l) => (
        <div>
          <p className="font-medium">{l.fullName}</p>
          <p className="text-xs text-muted-foreground">{[l.companyName, l.jobTitle].filter(Boolean).join(' · ') || '-'}</p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      cell: (l) => (
        <div className="text-xs">
          <p>{l.email ?? '-'}</p>
          <p className="text-muted-foreground">{l.phone ?? ''}</p>
        </div>
      ),
    },
    { key: 'source', header: 'Source', cell: (l) => (l.source ? <Badge tone="neutral">{l.source.name}</Badge> : '-') },
    {
      key: 'score',
      header: 'Score',
      sortKey: 'score',
      className: 'text-right',
      cell: (l) => <span className="font-mono font-medium">{l.score}</span>,
    },
    {
      key: 'value',
      header: 'Est. value',
      className: 'text-right',
      cell: (l) => <span className="font-mono text-xs">{l.estimatedValue ? formatDecimal(l.estimatedValue) : '-'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      cell: (l) => (
        <div>
          <StatusBadge status={l.status} />
          {l.convertedCustomer ? <p className="mt-0.5 text-xs text-muted-foreground">{l.convertedCustomer.customerCode}</p> : null}
        </div>
      ),
    },
    { key: 'createdAt', header: 'Created', sortKey: 'createdAt', cell: (l) => <span className="text-xs text-muted-foreground">{formatDate(l.createdAt)}</span> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (l) => (
        <div className="flex justify-end gap-1">
          {canUpdate && l.status !== 'converted' ? (
            <Button size="sm" variant="ghost" onClick={() => setStatusLead(l)} title="Change status">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Status
            </Button>
          ) : null}
          {canConvert && l.status !== 'converted' && l.status !== 'unqualified' ? (
            <Button size="sm" variant="secondary" onClick={() => setConvertLead(l)} title="Convert to customer">
              <ArrowRightCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Convert
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {canDashboard ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Active customers</p>
                {dashboard.isPending ? (
                  <Skeleton className="mt-2 h-7 w-16" />
                ) : (
                  <p className="mt-1 text-2xl font-semibold">{dashboard.data?.activeCustomers ?? 0}</p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">{totalLeads} total leads</p>
              </div>
              <Users className="h-5 w-5 text-primary" aria-hidden="true" />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Open pipeline</p>
                {dashboard.isPending ? (
                  <Skeleton className="mt-2 h-7 w-28" />
                ) : (
                  <p className="mt-1 font-mono text-xl font-semibold">{formatDecimal(dashboard.data?.openOpportunities.value ?? '0')}</p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  {dashboard.data?.openOpportunities.count ?? 0} deals · weighted {formatDecimal(dashboard.data?.openOpportunities.weightedValue ?? '0')}
                </p>
              </div>
              <Target className="h-5 w-5 text-success" aria-hidden="true" />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Open tickets</p>
                {dashboard.isPending ? (
                  <Skeleton className="mt-2 h-7 w-16" />
                ) : (
                  <p className="mt-1 text-2xl font-semibold">{dashboard.data?.openTickets ?? 0}</p>
                )}
                <p className="mt-1 text-xs text-destructive">{dashboard.data?.overdueTickets ?? 0} SLA overdue</p>
              </div>
              <Ticket className="h-5 w-5 text-warning" aria-hidden="true" />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">My open tasks</p>
                {dashboard.isPending ? (
                  <Skeleton className="mt-2 h-7 w-16" />
                ) : (
                  <p className="mt-1 text-2xl font-semibold">{dashboard.data?.myOpenTasks ?? 0}</p>
                )}
                <p className="mt-1 text-xs text-destructive">{dashboard.data?.myOverdueTasks ?? 0} overdue</p>
              </div>
              <CheckSquare className="h-5 w-5 text-info" aria-hidden="true" />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {dashboard.data && Object.keys(dashboard.data.leadsByStatus).length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-muted-foreground">Leads by status:</span>
          {Object.entries(dashboard.data.leadsByStatus).map(([st, count]) => (
            <Badge key={st} tone="neutral">
              {st}: {count}
            </Badge>
          ))}
        </div>
      ) : null}

      {canLeads ? (
        <Card>
          <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
              <SearchBox
                value={q}
                onChange={(v) => {
                  setQ(v);
                  setQuery((prev) => ({ ...prev, page: 1 }));
                }}
                placeholder="Search leads by name, company, email..."
                label="Search leads"
              />
              <Select
                aria-label="Filter by lead status"
                className="sm:w-40"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setQuery((prev) => ({ ...prev, page: 1 }));
                }}
              >
                <option value="">All statuses</option>
                <option value="new">New</option>
                <option value="contacted">Contacted</option>
                <option value="qualified">Qualified</option>
                <option value="unqualified">Unqualified</option>
                <option value="converted">Converted</option>
              </Select>
              <Select
                aria-label="Filter by lead source"
                className="sm:w-44"
                value={sourceFilter}
                onChange={(e) => {
                  setSourceFilter(e.target.value);
                  setQuery((prev) => ({ ...prev, page: 1 }));
                }}
              >
                <option value="">All sources</option>
                {(sources.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
            {canCreate ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New lead
              </Button>
            ) : null}
          </div>

          <DataTable
            caption="CRM Leads"
            columns={columns}
            rows={leads.data?.data}
            meta={leads.data?.meta}
            query={query}
            onQueryChange={(patch) => setQuery((prev) => ({ ...prev, ...patch }))}
            loading={leads.isFetching}
            error={leads.error}
            onRetry={() => void leads.refetch()}
            rowKey={(l) => l.id}
            emptyTitle="No leads found"
            emptyDescription="Create a new lead or adjust your filters."
          />
        </Card>
      ) : (
        <Card>
          <CardContent className="text-sm text-muted-foreground">You do not have permission to view leads.</CardContent>
        </Card>
      )}

      {createOpen ? <CreateLeadDialog open onOpenChange={setCreateOpen} sources={sources.data ?? []} /> : null}
      {statusLead ? <LeadStatusDialog key={statusLead.id} lead={statusLead} open onOpenChange={(o) => !o && setStatusLead(null)} /> : null}
      {convertLead ? (
        <ConvertLeadDialog
          key={convertLead.id}
          lead={convertLead}
          open
          onOpenChange={(o) => !o && setConvertLead(null)}
          pipelines={pipelines.data ?? []}
        />
      ) : null}
    </div>
  );
}
