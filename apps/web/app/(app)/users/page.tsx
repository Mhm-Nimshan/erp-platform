'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus, Trash2, UserCog, UserX } from 'lucide-react';
import { Suspense } from 'react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { UserPermissionsDialog } from '@/components/access/user-permissions-dialog';
import { DataTable, type Column } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Badge, Card, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiError, api, apiRequest, listOf, type PageMeta } from '@/lib/api';
import { useBranches } from '@/lib/queries';
import { useSession } from '@/lib/session';
import type { Role, UserRow } from '@/lib/types';
import { useUrlTable } from '@/lib/use-table-query';
import { formatDate } from '@/lib/utils';

const createSchema = z.object({
  email: z.string().min(1, 'Email is required').email('Enter a valid email address'),
  fullName: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  password: z.string().min(12, 'At least 12 characters').max(128),
  roleId: z.string().min(1, 'Choose a role'),
  branchId: z.string(),
});
type CreateValues = z.infer<typeof createSchema>;

function useRoles() {
  return useQuery({ queryKey: ['roles', 'all'], queryFn: async () => (await listOf<Role>('/roles', { pageSize: 100 })).items });
}

function CreateUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return open ? <CreateUserDialogBody onOpenChange={onOpenChange} /> : null;
}

function CreateUserDialogBody({ onOpenChange }: { onOpenChange: (o: boolean) => void }) {
  const open = true;
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const roles = useRoles();
  const branches = useBranches(can('branches.manage') && open);
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<CreateValues>({ resolver: zodResolver(createSchema), defaultValues: { email: '', fullName: '', password: '', roleId: '', branchId: '' } });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/users', { email: v.email, fullName: v.fullName, password: v.password, roleId: v.roleId, ...(v.branchId ? { branchId: v.branchId } : {}) });
      toast.success('User created');
      await qc.invalidateQueries({ queryKey: ['users'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New user" description="The user can sign in straight away. Share the password through a secure channel.">
        <form onSubmit={submit} noValidate className="grid gap-3">
          <Field label="Email" htmlFor="u-email" error={errors.email} required><Input type="email" autoComplete="off" {...fieldAria('u-email', errors.email)} {...register('email')} /></Field>
          <Field label="Full name" htmlFor="u-name" error={errors.fullName} required><Input {...fieldAria('u-name', errors.fullName)} {...register('fullName')} /></Field>
          <Field label="Initial password" htmlFor="u-pass" error={errors.password} required hint="At least 12 characters; not a common password."><Input type="password" autoComplete="new-password" {...fieldAria('u-pass', errors.password)} {...register('password')} /></Field>
          <Field label="Role" htmlFor="u-role" error={errors.roleId} required>
            <Select {...fieldAria('u-role', errors.roleId)} {...register('roleId')}><option value="">Select a role</option>{roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
          </Field>
          {can('branches.manage') ? (
            <Field label="Restrict to branch" htmlFor="u-branch" error={errors.branchId} hint="Leave empty for all branches.">
              <Select {...fieldAria('u-branch', errors.branchId)} {...register('branchId')}><option value="">All branches</option>{branches.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
            </Field>
          ) : null}
          <FormError message={error} />
          <DialogFooter><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={isSubmitting}>Create user</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ManageDialog({ user, open, onOpenChange }: { user: UserRow; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { can, profile } = useSession();
  const roles = useRoles();
  const [name, setName] = React.useState(user.fullName);
  const [roleId, setRoleId] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const live = useQuery({ queryKey: ['users', user.id], queryFn: async () => (await api.get<UserRow>(`/users/${user.id}`)).data, initialData: user });
  const u = live.data;
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['users'] }); };
  const rename = useMutation({
    mutationFn: () => api.patch(`/users/${u.id}`, { version: u.version, fullName: name }),
    onSuccess: async () => { toast.success('Name updated'); await refresh(); },
    onError: (e) => { setError(e instanceof ApiError ? e.displayMessage : 'Failed'); },
  });
  const assign = useMutation({
    mutationFn: () => api.post(`/users/${u.id}/assignments`, { roleId }),
    onSuccess: async () => { toast.success('Role assigned'); setRoleId(''); await refresh(); },
    onError: toast.error,
  });
  const unassign = useMutation({
    mutationFn: (assignmentId: string) => api.delete(`/users/${u.id}/assignments/${assignmentId}`),
    onSuccess: async () => { toast.success('Role removed'); await refresh(); },
    onError: toast.error,
  });
  const self = u.id === profile.user.id;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Manage ${u.fullName}`} description={u.email}>
        <div className="space-y-5">
          {can('users.update') ? (
            <div className="flex items-end gap-2">
              <Field label="Full name" htmlFor="m-name" className="flex-1"><Input id="m-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Button variant="secondary" loading={rename.isPending} disabled={name.trim().length < 2 || name === u.fullName} onClick={() => rename.mutate()}>Save</Button>
            </div>
          ) : null}
          <div>
            <h3 className="mb-1 text-sm font-semibold">Roles in this company</h3>
            {u.roles.length === 0 ? <p className="text-sm text-muted-foreground">No roles: this user cannot access the company.</p> : (
              <ul className="divide-y divide-border text-sm">
                {u.roles.map((r) => (
                  <li key={r.assignmentId} className="flex items-center justify-between py-1.5">
                    <span>{r.roleName}{r.branchId ? <Badge className="ml-2">branch restricted</Badge> : null}</span>
                    {can('roles.manage') && !self ? <Button size="sm" variant="ghost" aria-label={`Remove role ${r.roleName}`} loading={unassign.isPending} onClick={() => unassign.mutate(r.assignmentId)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}
                  </li>
                ))}
              </ul>
            )}
            {can('roles.manage') && !self ? (
              <div className="mt-3 flex items-end gap-2">
                <Field label="Add a role" htmlFor="m-role" className="flex-1"><Select id="m-role" value={roleId} onChange={(e) => setRoleId(e.target.value)}><option value="">Select a role</option>{roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
                <Button variant="secondary" loading={assign.isPending} disabled={!roleId} onClick={() => assign.mutate()}>Assign</Button>
              </div>
            ) : null}
          </div>
          <FormError message={error} />
        </div>
        <DialogFooter><Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UsersList() {
  const { can, profile } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const t = useUrlTable(['roleId', 'status'] as const, { sort: 'fullName' });
  const roles = useRoles();
  const [creating, setCreating] = React.useState(false);
  const [managing, setManaging] = React.useState<UserRow | null>(null);
  const [removing, setRemoving] = React.useState<UserRow | null>(null);
  const [customising, setCustomising] = React.useState<UserRow | null>(null);
  const list = useQuery({ queryKey: ['users', t.apiParams], queryFn: () => apiRequest<UserRow[], PageMeta>('/users', { query: t.apiParams as Record<string, string | number> }), placeholderData: (p) => p });
  const removeAccess = useMutation({
    mutationFn: (id: string) => api.post(`/users/${id}/remove-access`, {}),
    onSuccess: async () => { toast.success('Access removed and sessions ended'); setRemoving(null); await qc.invalidateQueries({ queryKey: ['users'] }); },
    onError: (e) => { toast.error(e); setRemoving(null); },
  });
  const columns: Column<UserRow>[] = [
    { key: 'name', header: 'Name', sortKey: 'fullName', cell: (u) => <span className="font-medium">{u.fullName}</span> },
    { key: 'email', header: 'Email', sortKey: 'email', cell: (u) => u.email },
    { key: 'roles', header: 'Roles', cell: (u) => (
      <>
        {u.roles.length ? u.roles.map((r) => r.roleName).join(', ') : <span className="text-muted-foreground">none</span>}
        {u.customPermissions > 0 ? <Badge className="ml-2" tone="warning">Custom permissions</Badge> : null}
      </>
    ) },
    { key: 'status', header: 'Status', cell: (u) => <StatusBadge status={u.status} /> },
    { key: 'created', header: 'Created', sortKey: 'createdAt', cell: (u) => formatDate(u.createdAt) },
    { key: 'act', header: '', cell: (u) => (
      <span className="flex gap-1">
        {can('users.update') || can('roles.manage') ? <Button size="sm" variant="ghost" aria-label={`Manage ${u.fullName}`} onClick={() => setManaging(u)}><UserCog className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}
        {can('platform.access.manage') && u.id !== profile.user.id ? <Button size="sm" variant="ghost" aria-label={`Permissions for ${u.fullName}`} title="Customise permissions" onClick={() => setCustomising(u)}><KeyRound className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}
        {can('users.deactivate') && u.id !== profile.user.id && u.roles.length > 0 ? <Button size="sm" variant="ghost" aria-label={`Remove access for ${u.fullName}`} onClick={() => setRemoving(u)}><UserX className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title="Users" description="People who can sign in to this company." actions={can('users.create') ? <Button onClick={() => setCreating(true)}><Plus className="h-4 w-4" aria-hidden="true" /> New user</Button> : null} />
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center">
          <SearchBox value={t.q} onChange={t.setQ} label="Search users" placeholder="Search name or email" />
          <Select aria-label="Filter by role" className="sm:w-48" value={t.filters.roleId} onChange={(e) => t.setFilter('roleId', e.target.value)}><option value="">All roles</option>{roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
          <Select aria-label="Filter by status" className="sm:w-40" value={t.filters.status} onChange={(e) => t.setFilter('status', e.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option></Select>
        </div>
        <DataTable caption="Users" columns={columns} rows={list.data?.data} meta={list.data?.meta} query={t.query} onQueryChange={t.setQuery} loading={list.isFetching} error={list.error} onRetry={() => void list.refetch()} rowKey={(u) => u.id} exportFilename="users" emptyTitle="No users match" />
      </Card>
      <CreateUserDialog open={creating} onOpenChange={setCreating} />
      {managing ? <ManageDialog user={managing} open onOpenChange={(o) => !o && setManaging(null)} /> : null}
      {customising ? <UserPermissionsDialog key={customising.id} user={customising} onClose={() => setCustomising(null)} /> : null}
      <ConfirmDialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)} title="Remove access" description={`${removing?.fullName ?? ''} will lose all roles in this company and be signed out of it. Their other companies are not affected.`} confirmLabel="Remove access" destructive loading={removeAccess.isPending} onConfirm={() => removeAccess.mutate(removing!.id)} />
    </>
  );
}

export default function UsersPage() {
  return (
    <RequirePermission anyOf={['users.view']}>
      <Suspense><UsersList /></Suspense>
    </RequirePermission>
  );
}
