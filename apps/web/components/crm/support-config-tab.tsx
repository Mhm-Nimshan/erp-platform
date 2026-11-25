'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, Plus } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDateTime } from '@/lib/utils';
import type { CrmCodeName, CrmCustomerBrief, CrmPipeline, CrmTicket, CrmTicketComment, TicketPriority, TicketStatus } from './types';

const TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  open: ['in_progress', 'waiting', 'resolved'],
  in_progress: ['open', 'waiting', 'resolved'],
  waiting: ['open', 'in_progress', 'resolved'],
  resolved: ['open', 'in_progress', 'closed'],
  closed: [],
};

function CreateTicketDialog({
  open,
  onOpenChange,
  customers,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  customers: CrmCustomerBrief[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [customerId, setCustomerId] = React.useState('');
  const [subject, setSubject] = React.useState('');
  const [priority, setPriority] = React.useState<TicketPriority>('medium');
  const [isComplaint, setIsComplaint] = React.useState(false);
  const [description, setDescription] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!customerId || !subject.trim()) {
      setError('Customer and subject are required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/crm/tickets', {
        customerId,
        subject: subject.trim(),
        priority,
        isComplaint,
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      toast.success('Support ticket created');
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
      <DialogContent title="New support ticket" description="Log a customer issue or complaint with automatic SLA tracking.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="Customer" htmlFor="tk-cust" required>
            <Select id="tk-cust" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
              <option value="">Select customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.customerCode} — {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Subject" htmlFor="tk-subj" required>
            <Input id="tk-subj" value={subject} onChange={(e) => setSubject(e.target.value)} required />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Priority" htmlFor="tk-prio" required>
              <Select id="tk-prio" value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </Select>
            </Field>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={isComplaint} onChange={(e) => setIsComplaint(e.target.checked)} />
                Formal complaint
              </label>
            </div>
          </div>
          <Field label="Description" htmlFor="tk-desc">
            <Textarea id="tk-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create ticket
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TicketDetailDialog({
  ticket,
  open,
  onOpenChange,
  canManage,
}: {
  ticket: CrmTicket;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const nextStatuses = TICKET_TRANSITIONS[ticket.status] ?? [];
  const [targetStatus, setTargetStatus] = React.useState<TicketStatus>(nextStatuses[0] ?? 'in_progress');
  const [resolution, setResolution] = React.useState('');
  const [updatingStatus, setUpdatingStatus] = React.useState(false);

  const [commentBody, setCommentBody] = React.useState('');
  const [isInternal, setIsInternal] = React.useState(false);
  const [postingComment, setPostingComment] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const comments = useQuery({
    queryKey: ['crm', 'tickets', ticket.id, 'comments'],
    queryFn: async () => (await api.get<CrmTicketComment[]>(`/crm/tickets/${ticket.id}/comments`)).data,
  });

  const handleStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (targetStatus === 'resolved' && resolution.trim().length < 2) {
      setError('Resolution notes (min 2 chars) are required to resolve a ticket.');
      return;
    }
    setUpdatingStatus(true);
    try {
      await api.post(`/crm/tickets/${ticket.id}/status`, {
        version: ticket.version,
        status: targetStatus,
        ...(targetStatus === 'resolved' ? { resolution: resolution.trim() } : {}),
      });
      toast.success(`Ticket ${ticket.ticketNo} moved to ${targetStatus}`);
      await qc.invalidateQueries({ queryKey: ['crm'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setPostingComment(true);
    try {
      await api.post(`/crm/tickets/${ticket.id}/comments`, {
        body: commentBody.trim(),
        isInternal,
      });
      toast.success('Comment added');
      setCommentBody('');
      await qc.invalidateQueries({ queryKey: ['crm', 'tickets', ticket.id, 'comments'] });
    } catch (err) {
      toast.error(err);
    } finally {
      setPostingComment(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={`${ticket.ticketNo} — ${ticket.subject}`}
        description={`${ticket.customer.customerCode} · ${ticket.customer.name}`}
        className="max-w-2xl"
      >
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={ticket.status} />
            <Badge tone={ticket.priority === 'urgent' || ticket.priority === 'high' ? 'danger' : 'neutral'}>{ticket.priority}</Badge>
            {ticket.isComplaint ? <Badge tone="warning">Complaint</Badge> : null}
            {ticket.slaBreached ? <Badge tone="danger">SLA Breached</Badge> : <Badge tone="info">SLA Due {formatDateTime(ticket.slaDueAt)}</Badge>}
          </div>

          {ticket.description ? <p className="rounded-md border border-border bg-muted/30 p-3 text-xs">{ticket.description}</p> : null}
          {ticket.resolution ? (
            <div className="rounded-md border border-success/40 bg-success/10 p-3 text-xs">
              <p className="font-semibold text-success">Resolution</p>
              <p className="mt-1">{ticket.resolution}</p>
            </div>
          ) : null}

          {canManage && nextStatuses.length > 0 ? (
            <form onSubmit={(e) => void handleStatusChange(e)} className="grid gap-2 rounded-md border border-border p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Transition status</p>
              <div className="flex flex-wrap items-center gap-2">
                <Select className="w-44" value={targetStatus} onChange={(e) => setTargetStatus(e.target.value as TicketStatus)}>
                  {nextStatuses.map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, ' ')}
                    </option>
                  ))}
                </Select>
                <Button type="submit" size="sm" loading={updatingStatus}>
                  Update status
                </Button>
              </div>
              {targetStatus === 'resolved' ? (
                <Textarea placeholder="Resolution summary *" value={resolution} onChange={(e) => setResolution(e.target.value)} />
              ) : null}
              <FormError message={error} />
            </form>
          ) : null}

          <div className="space-y-2">
            <h3 className="text-sm font-semibold">Comments ({comments.data?.length ?? 0})</h3>
            <div className="max-h-52 space-y-2 overflow-y-auto">
              {(comments.data ?? []).map((cm) => (
                <div key={cm.id} className="rounded-md border border-border p-2.5 text-xs">
                  <div className="mb-1 flex items-center justify-between text-muted-foreground">
                    <span>{formatDateTime(cm.createdAt)}</span>
                    {cm.isInternal ? <Badge tone="warning">Internal</Badge> : null}
                  </div>
                  <p className="whitespace-pre-wrap">{cm.body}</p>
                </div>
              ))}
              {!comments.isPending && (comments.data?.length ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground">No comments yet.</p>
              ) : null}
            </div>

            {canManage && ticket.status !== 'closed' ? (
              <form onSubmit={(e) => void handleAddComment(e)} className="grid gap-2 pt-2">
                <Textarea placeholder="Write a comment..." value={commentBody} onChange={(e) => setCommentBody(e.target.value)} />
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs">
                    <Checkbox checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
                    Internal note
                  </label>
                  <Button type="submit" size="sm" loading={postingComment} disabled={!commentBody.trim()}>
                    Post comment
                  </Button>
                </div>
              </form>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CreatePipelineDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = React.useState('');
  const [isDefault, setIsDefault] = React.useState(false);
  const [stages, setStages] = React.useState<{ name: string; probability: string }[]>([
    { name: 'Qualification', probability: '20' },
    { name: 'Proposal', probability: '50' },
    { name: 'Negotiation', probability: '80' },
  ]);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = stages.filter((s) => s.name.trim().length > 0);
    if (!name.trim() || cleaned.length === 0) {
      setError('Pipeline name and at least one stage are required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/crm/pipelines', {
        name: name.trim(),
        isDefault,
        stages: cleaned.map((s) => ({ name: s.name.trim(), probability: Number(s.probability) || 0 })),
      });
      toast.success('Pipeline created');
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
      <DialogContent title="New sales pipeline" description="Define pipeline stages and default win probabilities.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="Pipeline name" htmlFor="pl-name" required>
            <Input id="pl-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
            Set as default pipeline
          </label>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Stages</p>
              <Button type="button" size="sm" variant="ghost" onClick={() => setStages((cur) => [...cur, { name: '', probability: '50' }])}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add stage
              </Button>
            </div>
            {stages.map((s, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_5.5rem_auto] gap-2">
                <Input
                  placeholder={`Stage ${idx + 1} name`}
                  value={s.name}
                  onChange={(e) => setStages((cur) => cur.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                />
                <Input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="%"
                  value={s.probability}
                  onChange={(e) => setStages((cur) => cur.map((x, i) => (i === idx ? { ...x, probability: e.target.value } : x)))}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={stages.length <= 1}
                  onClick={() => setStages((cur) => cur.filter((_, i) => i !== idx))}
                >
                  ×
                </Button>
              </div>
            ))}
          </div>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create pipeline
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SupportConfigTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canSupportView = can('crm.support.view');
  const canSupportManage = can('crm.support.manage');
  const canLeadsView = can('crm.leads.view');
  const canOppsView = can('crm.opportunities.view');
  const canConfigManage = can('crm.config.manage');
  const canCustomers = can('crm.customers.view');

  const [tkQuery, setTkQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [tkQ, setTkQ] = React.useState('');
  const [tkStatus, setTkStatus] = React.useState('');
  const [tkPriority, setTkPriority] = React.useState('');
  const [tkOverdue, setTkOverdue] = React.useState(false);
  const [createTicketOpen, setCreateTicketOpen] = React.useState(false);
  const [activeTicket, setActiveTicket] = React.useState<CrmTicket | null>(null);

  // Lead source quick form
  const [srcCode, setSrcCode] = React.useState('');
  const [srcName, setSrcName] = React.useState('');
  const [savingSrc, setSavingSrc] = React.useState(false);

  // Pipeline modal
  const [createPipeOpen, setCreatePipeOpen] = React.useState(false);

  const customers = useQuery({
    queryKey: ['crm', 'customers', 'active-lookup'],
    enabled: canSupportManage && canCustomers,
    queryFn: async () => (await listOf<CrmCustomerBrief>('/crm/customers', { status: 'active', pageSize: 100 })).items,
  });

  const tickets = useQuery({
    queryKey: ['crm', 'tickets', tkQuery, tkQ, tkStatus, tkPriority, tkOverdue],
    enabled: canSupportView,
    queryFn: () =>
      apiRequest<CrmTicket[], PageMeta>('/crm/tickets', {
        query: {
          page: tkQuery.page,
          pageSize: tkQuery.pageSize,
          sort: tkQuery.sort,
          q: tkQ || undefined,
          status: tkStatus || undefined,
          priority: tkPriority || undefined,
          overdue: tkOverdue ? 'true' : undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  const leadSources = useQuery({
    queryKey: ['crm', 'lead-sources', 'all'],
    enabled: canLeadsView,
    queryFn: async () => (await listOf<CrmCodeName>('/crm/lead-sources', { includeInactive: 'true', pageSize: 100 })).items,
  });

  const pipelines = useQuery({
    queryKey: ['crm', 'pipelines', 'all'],
    enabled: canOppsView,
    queryFn: async () => (await api.get<CrmPipeline[]>('/crm/pipelines', { includeInactive: 'true' })).data,
  });

  const handleCreateSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srcCode.trim() || !srcName.trim()) return;
    setSavingSrc(true);
    try {
      await api.post('/crm/lead-sources', { code: srcCode.trim().toUpperCase(), name: srcName.trim() });
      toast.success('Lead source added');
      setSrcCode('');
      setSrcName('');
      await qc.invalidateQueries({ queryKey: ['crm', 'lead-sources'] });
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingSrc(false);
    }
  };

  const handleToggleSource = async (s: CrmCodeName) => {
    try {
      await api.patch(`/crm/lead-sources/${s.id}`, { version: s.version, isActive: !s.isActive });
      toast.success(`Lead source ${s.isActive ? 'deactivated' : 'activated'}`);
      await qc.invalidateQueries({ queryKey: ['crm', 'lead-sources'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const ticketColumns: Column<CrmTicket>[] = [
    { key: 'ticketNo', header: 'Ticket #', sortKey: 'ticketNo', cell: (t) => <span className="font-mono text-xs">{t.ticketNo}</span> },
    {
      key: 'subject',
      header: 'Subject / Customer',
      cell: (t) => (
        <div>
          <p className="font-medium">{t.subject}</p>
          <p className="text-xs text-muted-foreground">
            {t.customer.customerCode} · {t.customer.name}
          </p>
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      sortKey: 'priority',
      cell: (t) => <Badge tone={t.priority === 'urgent' || t.priority === 'high' ? 'danger' : 'neutral'}>{t.priority}</Badge>,
    },
    {
      key: 'sla',
      header: 'SLA Due',
      sortKey: 'slaDueAt',
      cell: (t) => (
        <div className="text-xs">
          <p>{formatDateTime(t.slaDueAt)}</p>
          {t.slaBreached ? <Badge tone="danger">Breached</Badge> : null}
        </div>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (t) => <StatusBadge status={t.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (t) => (
        <Button size="sm" variant="ghost" onClick={() => setActiveTicket(t)}>
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          Open
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Support Tickets */}
      {canSupportView ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>Support Tickets</CardTitle>
            {canSupportManage ? (
              <Button size="sm" onClick={() => setCreateTicketOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New ticket
              </Button>
            ) : null}
          </CardHeader>
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            <SearchBox
              value={tkQ}
              onChange={(v) => {
                setTkQ(v);
                setTkQuery((p) => ({ ...p, page: 1 }));
              }}
              placeholder="Search tickets..."
              label="Search tickets"
            />
            <Select
              aria-label="Filter by ticket status"
              className="sm:w-36"
              value={tkStatus}
              onChange={(e) => {
                setTkStatus(e.target.value);
                setTkQuery((p) => ({ ...p, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In progress</option>
              <option value="waiting">Waiting</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </Select>
            <Select
              aria-label="Filter by priority"
              className="sm:w-32"
              value={tkPriority}
              onChange={(e) => {
                setTkPriority(e.target.value);
                setTkQuery((p) => ({ ...p, page: 1 }));
              }}
            >
              <option value="">All priorities</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </Select>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Checkbox
                checked={tkOverdue}
                onChange={(e) => {
                  setTkOverdue(e.target.checked);
                  setTkQuery((p) => ({ ...p, page: 1 }));
                }}
              />
              Overdue SLA only
            </label>
          </div>
          <DataTable
            caption="Support Tickets"
            columns={ticketColumns}
            rows={tickets.data?.data}
            meta={tickets.data?.meta}
            query={tkQuery}
            onQueryChange={(patch) => setTkQuery((p) => ({ ...p, ...patch }))}
            loading={tickets.isFetching}
            error={tickets.error}
            onRetry={() => void tickets.refetch()}
            rowKey={(t) => t.id}
            emptyTitle="No support tickets"
          />
        </Card>
      ) : null}

      {/* CRM Configuration: Lead Sources & Pipelines */}
      <div className="grid gap-4 lg:grid-cols-2">
        {canLeadsView ? (
          <Card>
            <CardHeader>
              <CardTitle>Lead Sources</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {canConfigManage ? (
                <form onSubmit={(e) => void handleCreateSource(e)} className="flex flex-wrap gap-2">
                  <Input
                    placeholder="Code (e.g. WEB)"
                    className="w-32"
                    value={srcCode}
                    onChange={(e) => setSrcCode(e.target.value.toUpperCase())}
                    required
                  />
                  <Input placeholder="Source name" className="flex-1" value={srcName} onChange={(e) => setSrcName(e.target.value)} required />
                  <Button type="submit" size="sm" loading={savingSrc}>
                    Add
                  </Button>
                </form>
              ) : null}
              <div className="divide-y divide-border rounded-md border border-border text-sm">
                {(leadSources.data ?? []).map((s) => (
                  <div key={s.id} className="flex items-center justify-between px-3 py-2">
                    <div>
                      <span className="font-mono text-xs text-muted-foreground">{s.code}</span>
                      <span className="ml-2 font-medium">{s.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={s.isActive ? 'active' : 'inactive'} />
                      {canConfigManage ? (
                        <Button size="sm" variant="ghost" onClick={() => void handleToggleSource(s)}>
                          {s.isActive ? 'Disable' : 'Enable'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
                {!leadSources.isPending && (leadSources.data?.length ?? 0) === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground">No lead sources configured.</p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ) : null}

        {canOppsView ? (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>Sales Pipelines</CardTitle>
              {canConfigManage ? (
                <Button size="sm" onClick={() => setCreatePipeOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New pipeline
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3">
              {(pipelines.data ?? []).map((p) => (
                <div key={p.id} className="rounded-md border border-border p-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{p.name}</span>
                      {p.isDefault ? <Badge tone="info">Default</Badge> : null}
                    </div>
                    <StatusBadge status={p.isActive ? 'active' : 'inactive'} />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {p.stages.map((st) => (
                      <Badge key={st.id} tone={st.isActive ? 'neutral' : 'danger'}>
                        {st.position}. {st.name} ({st.probability}%)
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
              {!pipelines.isPending && (pipelines.data?.length ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground">No pipelines configured yet.</p>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>

      {createTicketOpen ? <CreateTicketDialog open onOpenChange={setCreateTicketOpen} customers={customers.data ?? []} /> : null}
      {activeTicket ? (
        <TicketDetailDialog
          key={`${activeTicket.id}-${activeTicket.version}`}
          ticket={activeTicket}
          open
          onOpenChange={(o) => !o && setActiveTicket(null)}
          canManage={canSupportManage}
        />
      ) : null}
      {createPipeOpen ? <CreatePipelineDialog open onOpenChange={setCreatePipeOpen} /> : null}
    </div>
  );
}
