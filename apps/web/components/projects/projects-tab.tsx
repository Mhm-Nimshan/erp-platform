'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useBranchChoices } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, humanize } from '@/lib/utils';
import {
  MEMBER_ROLES,
  PROJECT_STATUSES,
  PROJECT_TRANSITIONS,
  useEmployeesLookup,
  type MemberRole,
  type Project,
  type ProjectCostReport,
  type ProjectDetail,
  type ProjectMember,
  type ProjectMilestone,
  type ProjectStatus,
} from './types';

export function ProjectsTab() {
  const { can } = useSession();
  const canManage = can('projects.manage');
  const canViewAll = can('projects.view') || canManage;
  const canSeeEmployees = can('employees.view');
  const qc = useQueryClient();
  const toast = useToast();

  const employees = useEmployeesLookup(canSeeEmployees);
  const branches = useBranchChoices(can('branches.manage'));

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [q, setQ] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  // Create / Edit Project modal
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Project | null>(null);
  const [name, setName] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [clientName, setClientName] = React.useState('');
  const [startDate, setStartDate] = React.useState('');
  const [endDate, setEndDate] = React.useState('');
  const [managerId, setManagerId] = React.useState('');
  const [branchId, setBranchId] = React.useState('');
  const [isBillable, setIsBillable] = React.useState(true);
  const [budgetHours, setBudgetHours] = React.useState('');
  const [formError, setFormError] = React.useState<string | null>(null);

  // Project Detail / Cost Report modal
  const [detailId, setDetailId] = React.useState<string | null>(null);
  const [detailSubtab, setDetailSubtab] = React.useState<'overview' | 'members' | 'milestones' | 'cost'>('overview');

  // Add member form
  const [memEmpId, setMemEmpId] = React.useState('');
  const [memRole, setMemRole] = React.useState<MemberRole>('member');
  const [memRate, setMemRate] = React.useState('');
  const [memAlloc, setMemAlloc] = React.useState('100');

  // Add milestone form
  const [msName, setMsName] = React.useState('');
  const [msDue, setMsDue] = React.useState('');

  const list = useQuery({
    queryKey: ['projects', 'list', query, q, statusFilter],
    queryFn: () =>
      apiRequest<Project[], PageMeta>('/projects', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          q: q || undefined,
          status: statusFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const detail = useQuery({
    queryKey: ['projects', 'detail', detailId],
    enabled: !!detailId,
    queryFn: async () => (await api.get<ProjectDetail>(`/projects/${detailId}`)).data,
  });

  const members = useQuery({
    queryKey: ['projects', detailId, 'members'],
    enabled: !!detailId && detailSubtab === 'members',
    queryFn: async () => (await api.get<ProjectMember[]>(`/projects/${detailId}/members`)).data,
  });

  const milestones = useQuery({
    queryKey: ['projects', detailId, 'milestones'],
    enabled: !!detailId && detailSubtab === 'milestones',
    queryFn: async () => (await api.get<ProjectMilestone[]>(`/projects/${detailId}/milestones`)).data,
  });

  const costReport = useQuery({
    queryKey: ['projects', detailId, 'cost-report'],
    enabled: !!detailId && detailSubtab === 'cost' && canViewAll,
    queryFn: async () => (await api.get<ProjectCostReport>(`/projects/${detailId}/cost-report`)).data,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['projects'] });
  };

  const saveProject = useMutation({
    mutationFn: () => {
      if (editing) {
        return api.patch<Project>(`/projects/${editing.id}`, {
          version: editing.version,
          name: name.trim(),
          description: description.trim() || null,
          clientName: clientName.trim() || null,
          startDate: startDate || null,
          endDate: endDate || null,
          managerId: managerId || null,
          branchId: branchId || null,
          isBillable,
          budgetHours: budgetHours.trim() || null,
        });
      }
      return api.post<Project>('/projects', {
        name: name.trim(),
        description: description.trim() || undefined,
        clientName: clientName.trim() || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        managerId: managerId || undefined,
        branchId: branchId || undefined,
        isBillable,
        budgetHours: budgetHours.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setFormOpen(false);
      setEditing(null);
      setFormError(null);
      invalidate();
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const transitionStatus = useMutation({
    mutationFn: ({ id, version, status }: { id: string; version: number; status: ProjectStatus }) =>
      api.post<Project>(`/projects/${id}/status`, { version, status }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const addMemberMut = useMutation({
    mutationFn: () => {
      if (!detailId) throw new Error('No project selected');
      return api.post<ProjectMember>(`/projects/${detailId}/members`, {
        employeeId: memEmpId,
        role: memRole,
        costRate: memRate.trim() || undefined,
        allocationPct: memAlloc.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setMemEmpId('');
      setMemRate('');
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const removeMemberMut = useMutation({
    mutationFn: (memberId: string) => api.delete(`/projects/${detailId}/members/${memberId}`),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const addMilestoneMut = useMutation({
    mutationFn: () => {
      if (!detailId) throw new Error('No project selected');
      return api.post<ProjectMilestone>(`/projects/${detailId}/milestones`, {
        name: msName.trim(),
        dueDate: msDue,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setMsName('');
      setMsDue('');
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const toggleMilestoneMut = useMutation({
    mutationFn: (m: ProjectMilestone) =>
      api.patch<ProjectMilestone>(`/projects/${detailId}/milestones/${m.id}`, {
        version: m.version,
        status: m.status === 'achieved' ? 'pending' : 'achieved',
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setClientName('');
    setStartDate('');
    setEndDate('');
    setManagerId('');
    setBranchId('');
    setIsBillable(true);
    setBudgetHours('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (p: Project) => {
    setEditing(p);
    setName(p.name);
    setDescription(p.description ?? '');
    setClientName(p.clientName ?? '');
    setStartDate(p.startDate ?? '');
    setEndDate(p.endDate ?? '');
    setManagerId(p.manager?.id ?? '');
    setBranchId(p.branch?.id ?? '');
    setIsBillable(p.isBillable);
    setBudgetHours(p.budgetHours ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const columns: Column<Project>[] = [
    { key: 'no', header: 'Project #', sortKey: 'projectNo', cell: (p) => <span className="font-mono text-xs">{p.projectNo}</span> },
    {
      key: 'name',
      header: 'Project',
      sortKey: 'name',
      cell: (p) => (
        <div>
          <p className="font-medium">{p.name}</p>
          {p.clientName ? <p className="text-xs text-muted-foreground">{p.clientName}</p> : null}
        </div>
      ),
    },
    { key: 'manager', header: 'Manager', cell: (p) => p.manager?.fullName ?? '-' },
    {
      key: 'dates',
      header: 'Schedule',
      sortKey: 'startDate',
      cell: (p) => (
        <span className="text-xs text-muted-foreground">
          {formatDate(p.startDate)} → {formatDate(p.endDate)}
        </span>
      ),
    },
    {
      key: 'billable',
      header: 'Billing',
      cell: (p) => (p.isBillable ? <Badge tone="info">Billable</Badge> : <Badge>Internal</Badge>),
    },
    { key: 'hours', header: 'Budget hrs', cell: (p) => (p.budgetHours ? <span className="font-mono">{formatDecimal(p.budgetHours)} h</span> : '-') },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (p) => <StatusBadge status={p.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (p) => {
        const nextStatuses = PROJECT_TRANSITIONS[p.status];
        return (
          <div className="flex justify-end gap-1">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDetailId(p.id);
                setDetailSubtab('overview');
              }}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Details
            </Button>
            {canViewAll ? (
              <Button
                variant="ghost"
                size="sm"
                title="Cost report"
                onClick={() => {
                  setDetailId(p.id);
                  setDetailSubtab('cost');
                }}
              >
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            ) : null}
            {canManage && p.status !== 'completed' && p.status !== 'cancelled' ? (
              <Button variant="ghost" size="sm" aria-label={`Edit ${p.name}`} onClick={() => openEdit(p)}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            ) : null}
            {canManage && nextStatuses.length > 0 ? (
              <Select
                aria-label={`Change status for ${p.name}`}
                className="h-8 w-28 text-xs"
                value=""
                onChange={(e) => {
                  if (e.target.value) {
                    transitionStatus.mutate({ id: p.id, version: p.version, status: e.target.value as ProjectStatus });
                  }
                }}
              >
                <option value="">Move to...</option>
                {nextStatuses.map((ns) => (
                  <option key={ns} value={ns}>
                    {humanize(ns)}
                  </option>
                ))}
              </Select>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <SearchBox
              value={q}
              onChange={(v) => {
                setQ(v);
                setQuery((c) => ({ ...c, page: 1 }));
              }}
              label="Search projects"
              placeholder="Search project #, name, client"
            />
            <Select
              aria-label="Filter projects by status"
              className="sm:w-40"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setQuery((c) => ({ ...c, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
          </div>
          {canManage ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New project
            </Button>
          ) : null}
        </div>
        <DataTable
          caption="Projects"
          columns={columns}
          rows={list.data?.data}
          meta={list.data?.meta}
          query={query}
          onQueryChange={(p) => setQuery((c) => ({ ...c, ...p }))}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => void list.refetch()}
          rowKey={(p) => p.id}
          emptyTitle="No projects found"
          emptyDescription="Create a project to organize tasks, milestones, timesheets, and budgets."
        />
      </Card>

      {/* Create/Edit Project Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent title={editing ? `Edit ${editing.projectNo}` : 'New project'} description="Define schedule, client, manager, and hour budget." className="max-w-xl">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveProject.mutate();
            }}
          >
            <FormError message={formError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Project name" htmlFor="pr-name" required>
                <Input id="pr-name" required value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Client name" htmlFor="pr-client">
                <Input id="pr-client" placeholder="Optional client" value={clientName} onChange={(e) => setClientName(e.target.value)} />
              </Field>
              <Field label="Start date" htmlFor="pr-start">
                <Input id="pr-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </Field>
              <Field label="End date" htmlFor="pr-end">
                <Input id="pr-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </Field>
              {canSeeEmployees ? (
                <Field label="Project manager" htmlFor="pr-mgr">
                  <Select id="pr-mgr" value={managerId} onChange={(e) => setManagerId(e.target.value)}>
                    <option value="">Unassigned</option>
                    {(employees.data ?? []).map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.employeeNo} — {e.fullName}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <Field label="Branch" htmlFor="pr-branch">
                <Select id="pr-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                  <option value="">Company-wide</option>
                  {(branches.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Budget hours" htmlFor="pr-hrs">
                <Input id="pr-hrs" placeholder="e.g. 200" value={budgetHours} onChange={(e) => setBudgetHours(e.target.value)} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={isBillable} onChange={(e) => setIsBillable(e.target.checked)} />
              Billable client project
            </label>
            <Field label="Description" htmlFor="pr-desc">
              <Textarea id="pr-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saveProject.isPending}>
                {editing ? 'Save changes' : 'Create project'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Project Detail + Members + Milestones + Cost Report Dialog */}
      <Dialog open={!!detailId} onOpenChange={(o) => !o && setDetailId(null)}>
        <DialogContent
          title={detail.data ? `${detail.data.projectNo} — ${detail.data.name}` : 'Project details'}
          description={detail.data?.clientName ? `Client: ${detail.data.clientName}` : 'Overview, team members, milestones, and financial cost report.'}
          className="max-w-2xl"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1 border-b border-border pb-2">
              {(
                [
                  { id: 'overview', label: 'Overview' },
                  { id: 'members', label: 'Members' },
                  { id: 'milestones', label: 'Milestones' },
                  ...(canViewAll ? [{ id: 'cost' as const, label: 'Cost Report' }] : []),
                ] as const
              ).map((t) => (
                <Button
                  key={t.id}
                  size="sm"
                  variant={detailSubtab === t.id ? 'default' : 'ghost'}
                  onClick={() => setDetailSubtab(t.id)}
                >
                  {t.label}
                </Button>
              ))}
            </div>

            {detailSubtab === 'overview' && detail.data ? (
              <div className="space-y-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={detail.data.status} />
                  {detail.data.isBillable ? <Badge tone="info">Billable</Badge> : <Badge>Internal</Badge>}
                  <span className="text-xs text-muted-foreground">
                    {formatDate(detail.data.startDate)} → {formatDate(detail.data.endDate)}
                  </span>
                </div>
                {detail.data.description ? <p className="text-muted-foreground">{detail.data.description}</p> : null}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-md border border-border p-3">
                    <p className="text-xs text-muted-foreground">Task progress</p>
                    <p className="font-mono text-lg font-semibold">{detail.data.progress.progressPct}%</p>
                    <p className="text-xs text-muted-foreground">
                      {detail.data.progress.doneTasks} / {detail.data.progress.activeTasks} active tasks
                    </p>
                  </div>
                  <div className="rounded-md border border-border p-3">
                    <p className="text-xs text-muted-foreground">Active members</p>
                    <p className="font-mono text-lg font-semibold">{detail.data.activeMembers}</p>
                    <p className="text-xs text-muted-foreground">Manager: {detail.data.manager?.fullName ?? 'None'}</p>
                  </div>
                  <div className="rounded-md border border-border p-3">
                    <p className="text-xs text-muted-foreground">Milestones</p>
                    <p className="font-mono text-lg font-semibold">{detail.data.milestones}</p>
                    <p className="text-xs text-muted-foreground">
                      Budget: {detail.data.budgetHours ? `${formatDecimal(detail.data.budgetHours)} hrs` : 'No cap'}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {detailSubtab === 'members' ? (
              <div className="space-y-3">
                {(members.data ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No members assigned yet.</p>
                ) : (
                  <div className="divide-y divide-border rounded-md border border-border">
                    {(members.data ?? []).map((m) => (
                      <div key={m.id} className="flex items-center justify-between p-2.5 text-sm">
                        <div>
                          <span className="font-medium">{m.employee?.fullName ?? m.id}</span>{' '}
                          <Badge tone={m.role === 'lead' ? 'info' : 'neutral'}>{humanize(m.role)}</Badge>
                          <p className="text-xs text-muted-foreground">
                            Allocation: {formatDecimal(m.allocationPct)}%
                            {m.costRate ? ` · Rate override: ${formatDecimal(m.costRate)}/hr` : ''}
                          </p>
                        </div>
                        {canManage ? (
                          <Button variant="ghost" size="sm" aria-label="Remove member" onClick={() => removeMemberMut.mutate(m.id)}>
                            <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
                {canManage && canSeeEmployees ? (
                  <form
                    className="space-y-2 rounded-md border border-border bg-muted/30 p-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addMemberMut.mutate();
                    }}
                  >
                    <p className="text-sm font-medium">Add team member</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Select required aria-label="Member employee" value={memEmpId} onChange={(e) => setMemEmpId(e.target.value)}>
                        <option value="">Select employee...</option>
                        {(employees.data ?? []).map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.employeeNo} — {e.fullName}
                          </option>
                        ))}
                      </Select>
                      <Select aria-label="Member role" value={memRole} onChange={(e) => setMemRole(e.target.value as MemberRole)}>
                        {MEMBER_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {humanize(r)}
                          </option>
                        ))}
                      </Select>
                      <Input placeholder="Cost rate override (opt)" value={memRate} onChange={(e) => setMemRate(e.target.value)} />
                      <Input placeholder="Allocation %" value={memAlloc} onChange={(e) => setMemAlloc(e.target.value)} />
                    </div>
                    <div className="flex justify-end">
                      <Button type="submit" size="sm" loading={addMemberMut.isPending}>
                        Add member
                      </Button>
                    </div>
                  </form>
                ) : null}
              </div>
            ) : null}

            {detailSubtab === 'milestones' ? (
              <div className="space-y-3">
                {(milestones.data ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No milestones defined.</p>
                ) : (
                  <div className="divide-y divide-border rounded-md border border-border">
                    {(milestones.data ?? []).map((ms) => (
                      <div key={ms.id} className="flex items-center justify-between p-2.5 text-sm">
                        <div>
                          <p className="font-medium">{ms.name}</p>
                          <p className="text-xs text-muted-foreground">Due {formatDate(ms.dueDate)}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={ms.status} />
                          {canManage ? (
                            <Button variant="secondary" size="sm" onClick={() => toggleMilestoneMut.mutate(ms)}>
                              {ms.status === 'achieved' ? 'Reopen' : 'Mark achieved'}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {canManage ? (
                  <form
                    className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-muted/30 p-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addMilestoneMut.mutate();
                    }}
                  >
                    <Field label="Milestone name" htmlFor="ms-name" required className="flex-1">
                      <Input id="ms-name" required value={msName} onChange={(e) => setMsName(e.target.value)} />
                    </Field>
                    <Field label="Due date" htmlFor="ms-due" required>
                      <Input id="ms-due" type="date" required value={msDue} onChange={(e) => setMsDue(e.target.value)} />
                    </Field>
                    <Button type="submit" size="sm" loading={addMilestoneMut.isPending}>
                      Add
                    </Button>
                  </form>
                ) : null}
              </div>
            ) : null}

            {detailSubtab === 'cost' ? (
              costReport.isLoading ? (
                <p className="text-sm text-muted-foreground">Loading cost report...</p>
              ) : costReport.data ? (
                <div className="space-y-4 text-sm">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-md border border-border p-3">
                      <p className="text-xs text-muted-foreground">Total Budget vs Actual</p>
                      <p className="font-mono text-base font-semibold">
                        {formatDecimal(costReport.data.budget.actual)} / {formatDecimal(costReport.data.budget.total)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Variance: {formatDecimal(costReport.data.budget.variance)}
                        {costReport.data.budget.burnPct ? ` (${costReport.data.budget.burnPct}% burn)` : ''}
                      </p>
                    </div>
                    <div className="rounded-md border border-border p-3">
                      <p className="text-xs text-muted-foreground">Labour vs Expenses</p>
                      <p className="font-mono text-sm">Labour: {formatDecimal(costReport.data.budget.labourCost)}</p>
                      <p className="font-mono text-sm">Expenses: {formatDecimal(costReport.data.budget.expenseCost)}</p>
                    </div>
                    <div className="rounded-md border border-border p-3">
                      <p className="text-xs text-muted-foreground">Logged Hours</p>
                      <p className="font-mono text-base font-semibold">{formatDecimal(costReport.data.hours.loggedHours)} h</p>
                      <p className="text-xs text-muted-foreground">
                        Billable: {formatDecimal(costReport.data.hours.billableHours)} h · Non-bill:{' '}
                        {formatDecimal(costReport.data.hours.nonBillableHours)} h
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                          <th className="px-2.5 py-2">Category</th>
                          <th className="px-2.5 py-2">Budget</th>
                          <th className="px-2.5 py-2">Actual</th>
                          <th className="px-2.5 py-2">Variance</th>
                          <th className="px-2.5 py-2">Burn %</th>
                        </tr>
                      </thead>
                      <tbody>
                        {costReport.data.budget.byCategory.map((c) => (
                          <tr key={c.category} className="border-b border-border last:border-0">
                            <td className="px-2.5 py-2 font-medium">{humanize(c.category)}</td>
                            <td className="px-2.5 py-2 font-mono">{formatDecimal(c.budget)}</td>
                            <td className="px-2.5 py-2 font-mono">{formatDecimal(c.actual)}</td>
                            <td className={`px-2.5 py-2 font-mono ${c.variance.startsWith('-') ? 'text-destructive' : 'text-success'}`}>
                              {formatDecimal(c.variance)}
                            </td>
                            <td className="px-2.5 py-2 font-mono">{c.burnPct ? `${c.burnPct}%` : '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Cost report unavailable.</p>
              )
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
