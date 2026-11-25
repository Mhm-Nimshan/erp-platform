'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, MessageSquare, Plus } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDateTime, formatDecimal, humanize } from '@/lib/utils';
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  useEmployeesLookup,
  useProjectsLookup,
  type ProjectMilestone,
  type ProjectTask,
  type TaskComment,
  type TaskPriority,
  type TaskStatus,
} from './types';

export function TasksTab() {
  const { can } = useSession();
  const canManageTasks = can('projects.tasks.manage');
  const canManageProject = can('projects.manage');
  const canSeeEmployees = can('employees.view');
  const qc = useQueryClient();
  const toast = useToast();

  const projects = useProjectsLookup();
  const employees = useEmployeesLookup(canSeeEmployees);

  const [selectedProjectId, setSelectedProjectId] = React.useState('');
  const activeProjectId = selectedProjectId || projects.data?.[0]?.id || '';

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [statusFilter, setStatusFilter] = React.useState('');
  const [priorityFilter, setPriorityFilter] = React.useState('');

  // Create task modal
  const [taskOpen, setTaskOpen] = React.useState(false);
  const [tTitle, setTTitle] = React.useState('');
  const [tDesc, setTDesc] = React.useState('');
  const [tPriority, setTPriority] = React.useState<TaskPriority>('medium');
  const [tMilestoneId, setTMilestoneId] = React.useState('');
  const [tAssigneeId, setTAssigneeId] = React.useState('');
  const [tEstHours, setTEstHours] = React.useState('');
  const [tDueDate, setTDueDate] = React.useState('');
  const [tError, setTError] = React.useState<string | null>(null);

  // Create milestone modal
  const [msOpen, setMsOpen] = React.useState(false);
  const [msName, setMsName] = React.useState('');
  const [msDue, setMsDue] = React.useState('');
  const [msDesc, setMsDesc] = React.useState('');
  const [msError, setMsError] = React.useState<string | null>(null);

  // Task comments dialog
  const [commentTask, setCommentTask] = React.useState<ProjectTask | null>(null);
  const [commentBody, setCommentBody] = React.useState('');

  const milestones = useQuery({
    queryKey: ['projects', activeProjectId, 'milestones'],
    enabled: !!activeProjectId,
    queryFn: async () => (await api.get<ProjectMilestone[]>(`/projects/${activeProjectId}/milestones`)).data,
  });

  const tasks = useQuery({
    queryKey: ['projects', activeProjectId, 'tasks', query, statusFilter, priorityFilter],
    enabled: !!activeProjectId,
    queryFn: () =>
      apiRequest<ProjectTask[], PageMeta>(`/projects/${activeProjectId}/tasks`, {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          status: statusFilter || undefined,
          priority: priorityFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const comments = useQuery({
    queryKey: ['projects', activeProjectId, 'tasks', commentTask?.id, 'comments'],
    enabled: !!activeProjectId && !!commentTask,
    queryFn: () => apiRequest<TaskComment[], PageMeta>(`/projects/${activeProjectId}/tasks/${commentTask!.id}/comments`, { query: { pageSize: 50 } }),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['projects', activeProjectId] });
  };

  const createTask = useMutation({
    mutationFn: () =>
      api.post<ProjectTask>(`/projects/${activeProjectId}/tasks`, {
        title: tTitle.trim(),
        description: tDesc.trim() || undefined,
        priority: tPriority,
        milestoneId: tMilestoneId || undefined,
        assigneeId: tAssigneeId || undefined,
        estimateHours: tEstHours.trim() || undefined,
        dueDate: tDueDate || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setTaskOpen(false);
      setTTitle('');
      setTDesc('');
      setTEstHours('');
      setTDueDate('');
      setTError(null);
      invalidate();
    },
    onError: (err) => setTError(errorMessage(err)),
  });

  const transitionTask = useMutation({
    mutationFn: ({ taskId, version, status }: { taskId: string; version: number; status: TaskStatus }) =>
      api.post<ProjectTask>(`/projects/${activeProjectId}/tasks/${taskId}/status`, { version, status }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const createMilestone = useMutation({
    mutationFn: () =>
      api.post<ProjectMilestone>(`/projects/${activeProjectId}/milestones`, {
        name: msName.trim(),
        dueDate: msDue,
        description: msDesc.trim() || undefined,
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setMsOpen(false);
      setMsName('');
      setMsDue('');
      setMsDesc('');
      setMsError(null);
      invalidate();
    },
    onError: (err) => setMsError(errorMessage(err)),
  });

  const toggleMilestone = useMutation({
    mutationFn: (m: ProjectMilestone) =>
      api.patch<ProjectMilestone>(`/projects/${activeProjectId}/milestones/${m.id}`, {
        version: m.version,
        status: m.status === 'achieved' ? 'pending' : 'achieved',
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const addComment = useMutation({
    mutationFn: () => {
      if (!commentTask) throw new Error('No task selected');
      return api.post(`/projects/${activeProjectId}/tasks/${commentTask.id}/comments`, { body: commentBody.trim() });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setCommentBody('');
      void qc.invalidateQueries({ queryKey: ['projects', activeProjectId, 'tasks', commentTask?.id, 'comments'] });
    },
    onError: (err) => toast.error(err),
  });

  const columns: Column<ProjectTask>[] = [
    { key: 'no', header: 'Task #', sortKey: 'taskNo', cell: (t) => <span className="font-mono text-xs">{t.taskNo}</span> },
    {
      key: 'title',
      header: 'Task',
      sortKey: 'title',
      cell: (t) => (
        <div>
          <p className="font-medium">{t.title}</p>
          {t.milestone ? <p className="text-xs text-muted-foreground">Milestone: {t.milestone.name}</p> : null}
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      sortKey: 'priority',
      cell: (t) => (
        <Badge tone={t.priority === 'urgent' ? 'danger' : t.priority === 'high' ? 'warning' : t.priority === 'medium' ? 'info' : 'neutral'}>
          {humanize(t.priority)}
        </Badge>
      ),
    },
    { key: 'assignee', header: 'Assignee', cell: (t) => t.assignee?.fullName ?? 'Unassigned' },
    { key: 'est', header: 'Est. hrs', cell: (t) => (t.estimateHours ? <span className="font-mono">{formatDecimal(t.estimateHours)} h</span> : '-') },
    { key: 'due', header: 'Due date', sortKey: 'dueDate', cell: (t) => formatDate(t.dueDate) },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      cell: (t) =>
        canManageTasks ? (
          <Select
            aria-label={`Status for ${t.taskNo}`}
            className="h-8 w-32 text-xs"
            value={t.status}
            onChange={(e) => transitionTask.mutate({ taskId: t.id, version: t.version, status: e.target.value as TaskStatus })}
          >
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        ) : (
          <StatusBadge status={t.status} />
        ),
    },
    {
      key: 'actions',
      header: 'Comments',
      className: 'text-right',
      cell: (t) => (
        <Button variant="ghost" size="sm" onClick={() => setCommentTask(t)}>
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      ),
    },
  ];

  if (!projects.isLoading && (projects.data ?? []).length === 0) {
    return (
      <Card>
        <EmptyState title="No projects available" description="Create a project first in the Projects tab to manage milestones and tasks." />
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Project Picker */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label htmlFor="task-proj-sel" className="text-sm font-medium">
            Project:
          </label>
          <Select
            id="task-proj-sel"
            className="w-72"
            value={activeProjectId}
            onChange={(e) => {
              setSelectedProjectId(e.target.value);
              setQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            {(projects.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.projectNo} — {p.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManageProject && activeProjectId ? (
            <Button variant="secondary" onClick={() => { setMsError(null); setMsOpen(true); }}>
              <Flag className="h-4 w-4" aria-hidden="true" /> Add milestone
            </Button>
          ) : null}
          {canManageTasks && activeProjectId ? (
            <Button onClick={() => { setTError(null); setTaskOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New task
            </Button>
          ) : null}
        </div>
      </div>

      {/* Milestones Strip */}
      {(milestones.data ?? []).length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Milestones</CardTitle>
            <CardDescription>Key delivery checkpoints for the selected project.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {(milestones.data ?? []).map((m) => (
                <div key={m.id} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs">
                  <div>
                    <p className="font-medium">{m.name}</p>
                    <p className="text-muted-foreground">Due {formatDate(m.dueDate)}</p>
                  </div>
                  <StatusBadge status={m.status} />
                  {canManageProject ? (
                    <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => toggleMilestone.mutate(m)}>
                      {m.status === 'achieved' ? 'Reopen' : 'Achieve'}
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Tasks Table */}
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <Select
            aria-label="Filter tasks by status"
            className="w-40"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter tasks by priority"
            className="w-40"
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All priorities</option>
            {TASK_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {humanize(p)}
              </option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Project tasks"
          columns={columns}
          rows={tasks.data?.data}
          meta={tasks.data?.meta}
          query={query}
          onQueryChange={(p) => setQuery((c) => ({ ...c, ...p }))}
          loading={tasks.isFetching}
          error={tasks.error}
          onRetry={() => void tasks.refetch()}
          rowKey={(t) => t.id}
          emptyTitle="No tasks yet"
          emptyDescription="Create a task to track work items under this project."
        />
      </Card>

      {/* New Task Dialog */}
      <Dialog open={taskOpen} onOpenChange={setTaskOpen}>
        <DialogContent title="New task" description="Assign a work item, estimate hours, and optionally link a milestone." className="max-w-lg">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              createTask.mutate();
            }}
          >
            <FormError message={tError} />
            <Field label="Title" htmlFor="tk-title" required>
              <Input id="tk-title" required value={tTitle} onChange={(e) => setTTitle(e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Priority" htmlFor="tk-prio">
                <Select id="tk-prio" value={tPriority} onChange={(e) => setTPriority(e.target.value as TaskPriority)}>
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {humanize(p)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Milestone" htmlFor="tk-ms">
                <Select id="tk-ms" value={tMilestoneId} onChange={(e) => setTMilestoneId(e.target.value)}>
                  <option value="">None</option>
                  {(milestones.data ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {canSeeEmployees ? (
                <Field label="Assignee" htmlFor="tk-emp">
                  <Select id="tk-emp" value={tAssigneeId} onChange={(e) => setTAssigneeId(e.target.value)}>
                    <option value="">Unassigned</option>
                    {(employees.data ?? []).map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.employeeNo} — {e.fullName}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <Field label="Estimate hours" htmlFor="tk-est">
                <Input id="tk-est" placeholder="e.g. 8" value={tEstHours} onChange={(e) => setTEstHours(e.target.value)} />
              </Field>
              <Field label="Due date" htmlFor="tk-due">
                <Input id="tk-due" type="date" value={tDueDate} onChange={(e) => setTDueDate(e.target.value)} />
              </Field>
            </div>
            <Field label="Description" htmlFor="tk-desc">
              <Textarea id="tk-desc" rows={2} value={tDesc} onChange={(e) => setTDesc(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setTaskOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createTask.isPending}>
                Create task
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* New Milestone Dialog */}
      <Dialog open={msOpen} onOpenChange={setMsOpen}>
        <DialogContent title="New milestone" description="Add a target milestone to this project.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              createMilestone.mutate();
            }}
          >
            <FormError message={msError} />
            <Field label="Milestone name" htmlFor="m-name" required>
              <Input id="m-name" required value={msName} onChange={(e) => setMsName(e.target.value)} />
            </Field>
            <Field label="Due date" htmlFor="m-due" required>
              <Input id="m-due" type="date" required value={msDue} onChange={(e) => setMsDue(e.target.value)} />
            </Field>
            <Field label="Description" htmlFor="m-desc">
              <Textarea id="m-desc" rows={2} value={msDesc} onChange={(e) => setMsDesc(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setMsOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createMilestone.isPending}>
                Create milestone
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Task Comments Dialog */}
      <Dialog open={!!commentTask} onOpenChange={(o) => !o && setCommentTask(null)}>
        <DialogContent title={commentTask ? `Comments — ${commentTask.taskNo}` : 'Task comments'} description={commentTask?.title}>
          <div className="space-y-4">
            {(comments.data?.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No comments yet.</p>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {(comments.data?.data ?? []).map((c) => (
                  <div key={c.id} className="rounded-md border border-border p-2.5 text-sm">
                    <p>{c.body}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{formatDateTime(c.createdAt)}</p>
                  </div>
                ))}
              </div>
            )}
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (commentBody.trim()) addComment.mutate();
              }}
            >
              <Textarea rows={2} required placeholder="Write a comment..." value={commentBody} onChange={(e) => setCommentBody(e.target.value)} />
              <div className="flex justify-end">
                <Button type="submit" size="sm" loading={addComment.isPending}>
                  Post comment
                </Button>
              </div>
            </form>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
