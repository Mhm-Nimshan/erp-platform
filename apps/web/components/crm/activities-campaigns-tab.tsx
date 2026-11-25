'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDateTime, formatDecimal } from '@/lib/utils';
import type { ActivityType, CampaignChannel, CampaignStatus, CrmActivity, CrmCampaign, CrmCustomerBrief } from './types';

const CAMPAIGN_TRANSITIONS: Record<CampaignStatus, CampaignStatus[]> = {
  draft: ['active', 'cancelled'],
  active: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

function CreateActivityDialog({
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
  const [type, setType] = React.useState<ActivityType>('task');
  const [subject, setSubject] = React.useState('');
  const [body, setBody] = React.useState('');
  const [customerId, setCustomerId] = React.useState('');
  const [dueAt, setDueAt] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!subject.trim()) {
      setError('Subject is required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/crm/activities', {
        type,
        subject: subject.trim(),
        ...(body.trim() ? { body: body.trim() } : {}),
        ...(customerId ? { customerId } : {}),
        ...(type === 'task' && dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}),
      });
      toast.success('Activity logged');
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
      <DialogContent title="Log activity / task" description="Record a call, email, meeting, note, or follow-up task.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type" htmlFor="act-type" required>
              <Select id="act-type" value={type} onChange={(e) => setType(e.target.value as ActivityType)}>
                <option value="task">Task</option>
                <option value="call">Call</option>
                <option value="email">Email</option>
                <option value="meeting">Meeting</option>
                <option value="note">Note</option>
              </Select>
            </Field>
            <Field label="Customer (optional)" htmlFor="act-cust">
              <Select id="act-cust" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">None</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customerCode} — {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Subject" htmlFor="act-subj" required>
            <Input id="act-subj" value={subject} onChange={(e) => setSubject(e.target.value)} required />
          </Field>
          {type === 'task' ? (
            <Field label="Due date & time" htmlFor="act-due">
              <Input id="act-due" type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
            </Field>
          ) : null}
          <Field label="Details" htmlFor="act-body">
            <Textarea id="act-body" value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Save activity
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateCampaignDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = React.useState('');
  const [channel, setChannel] = React.useState<CampaignChannel>('email');
  const [budget, setBudget] = React.useState('0.00');
  const [startDate, setStartDate] = React.useState('');
  const [endDate, setEndDate] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Campaign name is required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/crm/campaigns', {
        name: name.trim(),
        channel,
        ...(budget.trim() ? { budget: budget.trim() } : {}),
        ...(startDate ? { startDate } : {}),
        ...(endDate ? { endDate } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      toast.success('Campaign created');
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
      <DialogContent title="New campaign" description="Create a marketing campaign to attribute leads and track performance.">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <Field label="Campaign name" htmlFor="camp-name" required>
            <Input id="camp-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Channel" htmlFor="camp-ch" required>
              <Select id="camp-ch" value={channel} onChange={(e) => setChannel(e.target.value as CampaignChannel)}>
                <option value="email">Email</option>
                <option value="sms">SMS</option>
                <option value="social">Social</option>
                <option value="event">Event</option>
                <option value="print">Print</option>
                <option value="web">Web</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="Budget" htmlFor="camp-bud">
              <Input id="camp-bud" value={budget} onChange={(e) => setBudget(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Start date" htmlFor="camp-sd">
              <Input id="camp-sd" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            <Field label="End date" htmlFor="camp-ed">
              <Input id="camp-ed" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </Field>
          </div>
          <Field label="Description" htmlFor="camp-desc">
            <Textarea id="camp-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create campaign
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ActivitiesCampaignsTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canActivities = can('crm.activities.manage');
  const canCampaignsView = can('crm.campaigns.view');
  const canCampaignsManage = can('crm.campaigns.manage');
  const canCustomers = can('crm.customers.view');

  const [actQuery, setActQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-occurredAt' });
  const [actQ, setActQ] = React.useState('');
  const [actType, setActType] = React.useState('');
  const [actCompleted, setActCompleted] = React.useState('');
  const [createActOpen, setCreateActOpen] = React.useState(false);

  const [campQuery, setCampQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [campQ, setCampQ] = React.useState('');
  const [campStatus, setCampStatus] = React.useState('');
  const [createCampOpen, setCreateCampOpen] = React.useState(false);

  const customers = useQuery({
    queryKey: ['crm', 'customers', 'active-lookup'],
    enabled: canActivities && canCustomers,
    queryFn: async () => (await listOf<CrmCustomerBrief>('/crm/customers', { status: 'active', pageSize: 100 })).items,
  });

  const activities = useQuery({
    queryKey: ['crm', 'activities', actQuery, actQ, actType, actCompleted],
    enabled: canActivities,
    queryFn: () =>
      apiRequest<CrmActivity[], PageMeta>('/crm/activities', {
        query: {
          page: actQuery.page,
          pageSize: actQuery.pageSize,
          sort: actQuery.sort,
          q: actQ || undefined,
          type: actType || undefined,
          completed: actCompleted || undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  const campaigns = useQuery({
    queryKey: ['crm', 'campaigns', campQuery, campQ, campStatus],
    enabled: canCampaignsView,
    queryFn: () =>
      apiRequest<CrmCampaign[], PageMeta>('/crm/campaigns', {
        query: {
          page: campQuery.page,
          pageSize: campQuery.pageSize,
          sort: campQuery.sort,
          q: campQ || undefined,
          status: campStatus || undefined,
        },
      }),
    placeholderData: (p) => p,
  });

  const handleCompleteTask = async (a: CrmActivity) => {
    try {
      await api.post(`/crm/activities/${a.id}/complete`, { version: a.version });
      toast.success('Task completed');
      await qc.invalidateQueries({ queryKey: ['crm'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const handleDeleteActivity = async (a: CrmActivity) => {
    try {
      await api.delete(`/crm/activities/${a.id}`);
      toast.success('Activity deleted');
      await qc.invalidateQueries({ queryKey: ['crm'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const handleCampaignStatus = async (c: CrmCampaign, status: CampaignStatus) => {
    try {
      await api.post(`/crm/campaigns/${c.id}/status`, { version: c.version, status });
      toast.success(`Campaign marked ${status}`);
      await qc.invalidateQueries({ queryKey: ['crm'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const actColumns: Column<CrmActivity>[] = [
    { key: 'type', header: 'Type', cell: (a) => <Badge tone={a.type === 'task' ? 'info' : 'neutral'}>{a.type}</Badge> },
    {
      key: 'subject',
      header: 'Subject',
      sortKey: 'subject',
      cell: (a) => (
        <div>
          <p className="font-medium">{a.subject}</p>
          {a.body ? <p className="line-clamp-1 text-xs text-muted-foreground">{a.body}</p> : null}
        </div>
      ),
    },
    { key: 'occurred', header: 'Occurred', sortKey: 'occurredAt', cell: (a) => <span className="text-xs">{formatDateTime(a.occurredAt)}</span> },
    { key: 'due', header: 'Due', sortKey: 'dueAt', cell: (a) => <span className="text-xs">{a.dueAt ? formatDateTime(a.dueAt) : '-'}</span> },
    {
      key: 'status',
      header: 'State',
      cell: (a) =>
        a.type === 'task' ? (
          <StatusBadge status={a.completedAt ? 'completed' : 'open'} />
        ) : (
          <Badge tone="neutral">logged</Badge>
        ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (a) => (
        <div className="flex justify-end gap-1">
          {a.type === 'task' && !a.completedAt ? (
            <Button size="sm" variant="secondary" onClick={() => void handleCompleteTask(a)}>
              <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              Complete
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => void handleDeleteActivity(a)} title="Delete activity">
            <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  const campColumns: Column<CrmCampaign>[] = [
    { key: 'name', header: 'Campaign', sortKey: 'name', cell: (c) => <span className="font-medium">{c.name}</span> },
    { key: 'channel', header: 'Channel', cell: (c) => <Badge tone="neutral">{c.channel}</Badge> },
    {
      key: 'budget',
      header: 'Budget / Actual',
      className: 'text-right',
      cell: (c) => (
        <div className="font-mono text-xs">
          <p>{formatDecimal(c.budget)}</p>
          <p className="text-muted-foreground">Spent {formatDecimal(c.actualCost)}</p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Window',
      sortKey: 'startDate',
      cell: (c) => (
        <span className="text-xs">
          {formatDate(c.startDate)} – {formatDate(c.endDate)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (c) => <StatusBadge status={c.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (c) => {
        const nexts = CAMPAIGN_TRANSITIONS[c.status] ?? [];
        if (!canCampaignsManage || nexts.length === 0) return null;
        return (
          <div className="flex justify-end gap-1">
            {nexts.map((st) => (
              <Button key={st} size="sm" variant={st === 'cancelled' ? 'ghost' : 'secondary'} onClick={() => void handleCampaignStatus(c, st)}>
                {st === 'active' ? 'Launch' : st === 'completed' ? 'Complete' : 'Cancel'}
              </Button>
            ))}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {/* Activities Section */}
      {canActivities ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>Activities & Tasks</CardTitle>
            <Button size="sm" onClick={() => setCreateActOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Log activity
            </Button>
          </CardHeader>
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            <SearchBox
              value={actQ}
              onChange={(v) => {
                setActQ(v);
                setActQuery((p) => ({ ...p, page: 1 }));
              }}
              placeholder="Search activities..."
              label="Search activities"
            />
            <Select
              aria-label="Filter by activity type"
              className="sm:w-36"
              value={actType}
              onChange={(e) => {
                setActType(e.target.value);
                setActQuery((p) => ({ ...p, page: 1 }));
              }}
            >
              <option value="">All types</option>
              <option value="task">Task</option>
              <option value="call">Call</option>
              <option value="email">Email</option>
              <option value="meeting">Meeting</option>
              <option value="note">Note</option>
            </Select>
            <Select
              aria-label="Filter by completion"
              className="sm:w-36"
              value={actCompleted}
              onChange={(e) => {
                setActCompleted(e.target.value);
                setActQuery((p) => ({ ...p, page: 1 }));
              }}
            >
              <option value="">All states</option>
              <option value="false">Open</option>
              <option value="true">Completed</option>
            </Select>
          </div>
          <DataTable
            caption="CRM Activities"
            columns={actColumns}
            rows={activities.data?.data}
            meta={activities.data?.meta}
            query={actQuery}
            onQueryChange={(patch) => setActQuery((p) => ({ ...p, ...patch }))}
            loading={activities.isFetching}
            error={activities.error}
            onRetry={() => void activities.refetch()}
            rowKey={(a) => a.id}
            emptyTitle="No activities logged"
          />
        </Card>
      ) : null}

      {/* Campaigns Section */}
      {canCampaignsView ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>Marketing Campaigns</CardTitle>
            {canCampaignsManage ? (
              <Button size="sm" onClick={() => setCreateCampOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New campaign
              </Button>
            ) : null}
          </CardHeader>
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            <SearchBox
              value={campQ}
              onChange={(v) => {
                setCampQ(v);
                setCampQuery((p) => ({ ...p, page: 1 }));
              }}
              placeholder="Search campaigns..."
              label="Search campaigns"
            />
            <Select
              aria-label="Filter by campaign status"
              className="sm:w-40"
              value={campStatus}
              onChange={(e) => {
                setCampStatus(e.target.value);
                setCampQuery((p) => ({ ...p, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              <option value="draft">Draft</option>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
          <DataTable
            caption="CRM Campaigns"
            columns={campColumns}
            rows={campaigns.data?.data}
            meta={campaigns.data?.meta}
            query={campQuery}
            onQueryChange={(patch) => setCampQuery((p) => ({ ...p, ...patch }))}
            loading={campaigns.isFetching}
            error={campaigns.error}
            onRetry={() => void campaigns.refetch()}
            rowKey={(c) => c.id}
            emptyTitle="No campaigns found"
          />
        </Card>
      ) : null}

      {createActOpen ? <CreateActivityDialog open onOpenChange={setCreateActOpen} customers={customers.data ?? []} /> : null}
      {createCampOpen ? <CreateCampaignDialog open onOpenChange={setCreateCampOpen} /> : null}
    </div>
  );
}
