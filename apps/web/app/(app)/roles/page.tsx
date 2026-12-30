'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import * as React from 'react';
import { PermissionPicker } from '@/components/access/permission-picker';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ErrorState, PageSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Permission, Role } from '@/lib/types';

function describe(role: Role | null, readOnly: boolean): string {
  if (role?.isLocked) return 'Super Admin always has every permission and cannot be changed.';
  if (readOnly) return role?.isSystem ? 'Only a Super Admin can change system roles. Create a company role to customise permissions.' : 'You can view this role but not change it.';
  if (role?.isSystem) return 'This system role is shared: changes apply to everyone who has it, in every company.';
  return 'You can only grant permissions that you hold yourself.';
}

function RoleDialog({ role, permissions, open, onOpenChange, readOnly }: { role: Role | null; permissions: Permission[]; open: boolean; onOpenChange: (o: boolean) => void; readOnly: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const [name, setName] = React.useState(role?.name ?? '');
  const [selected, setSelected] = React.useState<Set<string>>(new Set(role?.permissionKeys ?? []));
  const [error, setError] = React.useState<string | null>(null);
  const [nameError, setNameError] = React.useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const permissionKeys = [...selected].sort();
      const body = role?.isSystem ? { permissionKeys } : { name: name.trim(), permissionKeys };
      return role ? api.patch(`/roles/${role.id}`, body) : api.post('/roles', body);
    },
    onSuccess: async () => {
      toast.success(role ? 'Role updated' : 'Role created');
      await qc.invalidateQueries({ queryKey: ['roles'] });
      onOpenChange(false);
    },
    onError: (e) => setError(e instanceof ApiError ? e.displayMessage : 'Failed to save'),
  });
  const submit = () => {
    if (name.trim().length < 2) { setNameError('Name must be at least 2 characters'); return; }
    setNameError(null);
    setError(null);
    save.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" title={role ? (readOnly ? `${role.name} (read-only)` : `Edit ${role.name}`) : 'New role'} description={describe(role, readOnly)}>
        <Field label="Role name" htmlFor="role-name" error={nameError ?? undefined} required>
          <Input id="role-name" value={name} readOnly={readOnly || role?.isSystem} onChange={(e) => setName(e.target.value)} aria-invalid={nameError ? true : undefined} />
        </Field>
        <p className="mb-2 mt-4 text-sm font-semibold">Permissions ({selected.size})</p>
        <PermissionPicker permissions={permissions} selected={selected} onChange={setSelected} canGrant={can} readOnly={readOnly} />
        <div className="mt-3"><FormError message={error} /></div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>{readOnly ? 'Close' : 'Cancel'}</Button>
          {!readOnly ? <Button loading={save.isPending} onClick={submit}>{role ? 'Save changes' : 'Create role'}</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function RolesPage() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = React.useState<{ role: Role | null } | null>(null);
  const [removing, setRemoving] = React.useState<Role | null>(null);
  const [resetting, setResetting] = React.useState<Role | null>(null);
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: async () => (await listOf<Role>('/roles', { pageSize: 100 })).items });
  const perms = useQuery({ queryKey: ['permissions'], queryFn: async () => (await api.get<Permission[]>('/permissions')).data });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/roles/${id}`),
    onSuccess: async () => { toast.success('Role deleted'); setRemoving(null); await qc.invalidateQueries({ queryKey: ['roles'] }); },
    onError: (e) => { toast.error(e); setRemoving(null); },
  });
  const reset = useMutation({
    mutationFn: (id: string) => api.post(`/roles/${id}/reset`),
    onSuccess: async () => { toast.success('Role reset to its default permissions'); setResetting(null); await qc.invalidateQueries({ queryKey: ['roles'] }); },
    onError: (e) => { toast.error(e); setResetting(null); },
  });
  const manage = can('roles.manage');
  const platform = can('platform.access.manage');
  const editable = (r: Role) => manage && !r.isLocked && (!r.isSystem || platform);
  return (
    <RequirePermission anyOf={['roles.view']}>
      <PageHeader title="Roles & permissions" description={platform ? 'Roles are bundles of permissions. You can edit system roles and company roles.' : 'Roles are bundles of permissions. System roles are fixed; company roles can be edited.'} actions={manage ? <Button onClick={() => setDialog({ role: null })} disabled={!perms.data}><Plus className="h-4 w-4" aria-hidden="true" /> New role</Button> : null} />
      {roles.isPending || perms.isPending ? <PageSkeleton /> : null}
      {roles.isError ? <ErrorState error={roles.error} onRetry={() => void roles.refetch()} /> : null}
      {perms.isError ? <ErrorState error={perms.error} onRetry={() => void perms.refetch()} /> : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {roles.data?.map((r) => (
          <Card key={r.id}>
            <CardContent>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{r.name}</h2>
                  <p className="text-sm text-muted-foreground">{r.permissionKeys.length} permission{r.permissionKeys.length === 1 ? '' : 's'}</p>
                </div>
                <span className="flex gap-1">
                  {r.isCustomized ? <Badge tone="warning">Customised</Badge> : null}
                  <Badge tone={r.isSystem ? 'info' : 'neutral'}>{r.isSystem ? 'System' : 'Company'}</Badge>
                </span>
              </div>
              <div className="mt-3 flex gap-1">
                <Button size="sm" variant="secondary" disabled={!perms.data} onClick={() => setDialog({ role: r })} aria-label={`${editable(r) ? 'Edit' : 'View'} ${r.name}`}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> {editable(r) ? 'Edit' : 'View'}</Button>
                {r.isCustomized && editable(r) ? <Button size="sm" variant="ghost" aria-label={`Reset ${r.name} to default`} title="Reset to default" onClick={() => setResetting(r)}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}
                {manage && !r.isSystem ? <Button size="sm" variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => setRemoving(r)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      {dialog && perms.data ? <RoleDialog key={dialog.role?.id ?? 'new'} role={dialog.role} permissions={perms.data} open onOpenChange={(o) => !o && setDialog(null)} readOnly={dialog.role ? !editable(dialog.role) : !manage} /> : null}
      <ConfirmDialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)} title="Delete role" description={`Delete ${removing?.name ?? ''}? It must not be assigned to anyone.`} confirmLabel="Delete" destructive loading={remove.isPending} onConfirm={() => remove.mutate(removing!.id)} />
      <ConfirmDialog open={resetting !== null} onOpenChange={(o) => !o && setResetting(null)} title="Reset role" description={`Put ${resetting?.name ?? ''} back to its default permissions? This applies to everyone who has it, in every company.`} confirmLabel="Reset" loading={reset.isPending} onConfirm={() => reset.mutate(resetting!.id)} />
    </RequirePermission>
  );
}
