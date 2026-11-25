'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ErrorState, PageSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Role, UserRow, WorkflowDefinition } from '@/lib/types';
import { formatDateTime, humanize } from '@/lib/utils';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const stepSchema = z.object({
  name: z.string().trim().min(1, 'Step name is required').max(100),
  approverType: z.enum(['manager', 'user', 'role']),
  approverId: z.string(),
  slaHours: z.string().refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 720), '1 to 720 hours'),
  escalateToUserId: z.string().refine((v) => v === '' || UUID.test(v), 'Choose a valid user'),
  allowSelfApproval: z.boolean(),
}).superRefine((s, ctx) => {
  if (s.approverType !== 'manager' && !UUID.test(s.approverId)) ctx.addIssue({ code: 'custom', path: ['approverId'], message: s.approverType === 'user' ? 'Choose a user' : 'Choose a role' });
  if (!!s.slaHours !== !!s.escalateToUserId) ctx.addIssue({ code: 'custom', path: [s.slaHours ? 'escalateToUserId' : 'slaHours'], message: 'SLA hours and an escalation user go together' });
});
const schema = z.object({
  entityType: z.string().regex(/^[a-z][a-z0-9_.]{1,60}$/, 'Lower-case letters, digits, "_" or "."'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  steps: z.array(stepSchema).min(1, 'Add at least one step').max(10),
});
type Values = z.infer<typeof schema>;

const emptyStep = { name: '', approverType: 'manager' as const, approverId: '', slaHours: '', escalateToUserId: '', allowSelfApproval: false };

function UserSelect({ id, value, onChange, invalid }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const { can } = useSession();
  const users = useQuery({ queryKey: ['users', 'pick'], enabled: can('users.view'), queryFn: async () => (await listOf<UserRow>('/users', { pageSize: 100, sort: 'fullName' })).items });
  if (!can('users.view')) return <Input id={id} placeholder="User id (UUID)" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined} />;
  return <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined}><option value="">Select a user</option>{users.data?.filter((u) => u.status === 'active').map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.email})</option>)}</Select>;
}

function DefinitionDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return open ? <DefinitionDialogBody onOpenChange={onOpenChange} /> : null;
}

function DefinitionDialogBody({ onOpenChange }: { onOpenChange: (o: boolean) => void }) {
  const open = true;
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const roles = useQuery({ queryKey: ['roles', 'all'], enabled: can('roles.view') && open, queryFn: async () => (await listOf<Role>('/roles', { pageSize: 100 })).items });
  const [error, setError] = React.useState<string | null>(null);
  const { register, control, handleSubmit, setValue, setError: setField, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { entityType: 'leave_request', name: '', steps: [emptyStep] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'steps' });
  const watched = useWatch({ control, name: 'steps' });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/workflows/definitions', {
        entityType: v.entityType, name: v.name,
        steps: v.steps.map((s) => ({
          name: s.name, approverType: s.approverType, allowSelfApproval: s.allowSelfApproval,
          ...(s.approverType !== 'manager' ? { approverId: s.approverId } : {}),
          ...(s.slaHours ? { slaHours: Number(s.slaHours), escalateToUserId: s.escalateToUserId } : {}),
        })),
      });
      toast.success('Workflow published. It now applies to new requests.');
      await qc.invalidateQueries({ queryKey: ['workflows', 'definitions'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, ['entityType', 'name', 'steps']));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" title="New approval workflow" description="Publishing creates a new version and replaces the active one for the same document type. Requests already in progress keep their original chain.">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Applies to" htmlFor="wf-entity" error={errors.entityType} required hint="Document type key. Leave requests use leave_request."><Input {...fieldAria('wf-entity', errors.entityType)} {...register('entityType')} /></Field>
            <Field label="Name" htmlFor="wf-name" error={errors.name} required><Input {...fieldAria('wf-name', errors.name)} {...register('name')} /></Field>
          </div>
          <div className="space-y-3">
            {fields.map((f, i) => {
              const type = watched?.[i]?.approverType;
              const se = errors.steps?.[i];
              return (
                <fieldset key={f.id} className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-2">
                  <legend className="px-1 text-sm font-semibold">Step {i + 1}</legend>
                  <Field label="Step name" htmlFor={`wf-s${i}-name`} error={se?.name} required><Input {...fieldAria(`wf-s${i}-name`, se?.name)} {...register(`steps.${i}.name`)} /></Field>
                  <Field label="Approver" htmlFor={`wf-s${i}-type`} error={se?.approverType}>
                    <Select {...fieldAria(`wf-s${i}-type`, se?.approverType)} {...register(`steps.${i}.approverType`, { onChange: () => setValue(`steps.${i}.approverId`, '') })}>
                      <option value="manager">Line manager of the employee</option><option value="user">A specific user</option><option value="role">Anyone with a role</option>
                    </Select>
                  </Field>
                  {type === 'user' ? <Field label="User" htmlFor={`wf-s${i}-approver`} error={se?.approverId} required className="sm:col-span-2"><UserSelect id={`wf-s${i}-approver`} value={watched?.[i]?.approverId ?? ''} onChange={(v) => setValue(`steps.${i}.approverId`, v, { shouldValidate: true })} invalid={!!se?.approverId} /></Field> : null}
                  {type === 'role' ? (
                    <Field label="Role" htmlFor={`wf-s${i}-approver`} error={se?.approverId} required className="sm:col-span-2">
                      {can('roles.view') ? <Select id={`wf-s${i}-approver`} value={watched?.[i]?.approverId ?? ''} onChange={(e) => setValue(`steps.${i}.approverId`, e.target.value, { shouldValidate: true })}><option value="">Select a role</option>{roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select> : <Input id={`wf-s${i}-approver`} placeholder="Role id (UUID)" {...register(`steps.${i}.approverId`)} />}
                    </Field>
                  ) : null}
                  <Field label="Escalate after (hours)" htmlFor={`wf-s${i}-sla`} error={se?.slaHours} hint="Optional."><Input inputMode="numeric" {...fieldAria(`wf-s${i}-sla`, se?.slaHours)} {...register(`steps.${i}.slaHours`)} /></Field>
                  <Field label="Escalate to" htmlFor={`wf-s${i}-esc`} error={se?.escalateToUserId}><UserSelect id={`wf-s${i}-esc`} value={watched?.[i]?.escalateToUserId ?? ''} onChange={(v) => setValue(`steps.${i}.escalateToUserId`, v, { shouldValidate: true })} invalid={!!se?.escalateToUserId} /></Field>
                  <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox {...register(`steps.${i}.allowSelfApproval`)} /> The requester may approve their own request at this step</label>
                  {fields.length > 1 ? <div className="sm:col-span-2"><Button variant="ghost" size="sm" onClick={() => remove(i)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove step {i + 1}</Button></div> : null}
                </fieldset>
              );
            })}
            {fields.length < 10 ? <Button variant="secondary" size="sm" onClick={() => append(emptyStep)}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add step</Button> : null}
            {typeof errors.steps?.message === 'string' ? <p role="alert" className="text-xs text-destructive">{errors.steps.message}</p> : null}
          </div>
          <FormError message={error} />
          <DialogFooter><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={isSubmitting}>Publish workflow</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function WorkflowsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [creating, setCreating] = React.useState(false);
  const [deactivating, setDeactivating] = React.useState<WorkflowDefinition | null>(null);
  const q = useQuery({ queryKey: ['workflows', 'definitions'], queryFn: async () => (await api.get<WorkflowDefinition[]>('/workflows/definitions')).data });
  const deactivate = useMutation({
    mutationFn: (id: string) => api.post(`/workflows/definitions/${id}/deactivate`, {}),
    onSuccess: async () => { toast.success('Workflow deactivated'); setDeactivating(null); await qc.invalidateQueries({ queryKey: ['workflows', 'definitions'] }); },
    onError: (e) => { toast.error(e); setDeactivating(null); },
  });
  return (
    <RequirePermission anyOf={['workflows.manage']}>
      <PageHeader title="Workflows" description="Approval chains. Without an active workflow, leave requests cannot be submitted." actions={<Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" aria-hidden="true" /> New workflow</Button>} />
      {q.isPending ? <PageSkeleton /> : null}
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.data?.length === 0 ? <Card><CardContent><p className="text-sm">No workflows yet. Create one for <span className="font-mono">leave_request</span> so employees can apply for leave.</p></CardContent></Card> : null}
      <div className="grid gap-3 lg:grid-cols-2">
        {q.data?.map((d) => (
          <Card key={d.id}>
            <CardHeader className="flex-row items-start justify-between">
              <div><CardTitle>{d.name}</CardTitle><p className="font-mono text-xs text-muted-foreground">{d.entityType} | version {d.version} | {formatDateTime(d.createdAt)}</p></div>
              <Badge tone={d.isActive ? 'success' : 'neutral'}>{d.isActive ? 'Active' : 'Inactive'}</Badge>
            </CardHeader>
            <CardContent>
              <ol className="space-y-1 text-sm">
                {d.steps.map((s) => <li key={s.order}>{s.order}. <span className="font-medium">{s.name}</span> <span className="text-muted-foreground">({s.approverType === 'manager' ? 'line manager' : s.approverType}{s.slaHours ? `, escalates after ${s.slaHours}h` : ''}{s.allowSelfApproval ? ', self-approval allowed' : ''})</span></li>)}
              </ol>
              {d.isActive ? <Button className="mt-3" size="sm" variant="secondary" onClick={() => setDeactivating(d)}>Deactivate</Button> : null}
            </CardContent>
          </Card>
        ))}
      </div>
      <DefinitionDialog open={creating} onOpenChange={setCreating} />
      <ConfirmDialog open={deactivating !== null} onOpenChange={(o) => !o && setDeactivating(null)} title="Deactivate workflow" description={`New ${humanize(deactivating?.entityType ?? '')} requests will fail until another workflow is published. Requests in progress are not affected.`} confirmLabel="Deactivate" destructive loading={deactivate.isPending} onConfirm={() => deactivate.mutate(deactivating!.id)} />
    </RequirePermission>
  );
}
