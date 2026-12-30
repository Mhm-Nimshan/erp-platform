'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { PermissionPicker } from '@/components/access/permission-picker';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { FormError } from '@/components/ui/form';
import { ErrorState, PageSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Permission, UserPermissions, UserRow } from '@/lib/types';

/** Turns the ticked permissions into exceptions on top of the roles, keeping earlier exceptions that still apply. */
export function toOverrides(selected: ReadonlySet<string>, access: Pick<UserPermissions, 'rolePermissionKeys' | 'grant' | 'deny'>) {
  const fromRoles = new Set(access.rolePermissionKeys);
  const hadGrant = new Set(access.grant);
  return {
    grant: [...selected].filter((k) => !fromRoles.has(k) || hadGrant.has(k)).sort(),
    deny: [...new Set([...access.rolePermissionKeys, ...access.deny])].filter((k) => !selected.has(k)).sort(),
  };
}

export function UserPermissionsDialog({ user, onClose }: { user: UserRow; onClose: () => void }) {
  // Always fetched fresh: the editor starts from this snapshot and its version.
  const access = useQuery({
    queryKey: ['user-permissions', user.id],
    queryFn: async () => (await api.get<UserPermissions>(`/users/${user.id}/permissions`)).data,
    staleTime: Infinity,
    gcTime: 0,
  });
  const perms = useQuery({ queryKey: ['permissions'], queryFn: async () => (await api.get<Permission[]>('/permissions')).data });
  const failed = access.error ?? perms.error;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="xl" title={`Permissions for ${user.fullName}`} description="Tick or untick to customise this person in the current company. Their roles, and other users, are not changed.">
        {failed ? <ErrorState error={failed} onRetry={() => { void access.refetch(); void perms.refetch(); }} /> : null}
        {!failed && access.data && perms.data ? <Editor access={access.data} permissions={perms.data} onClose={onClose} /> : null}
        {!failed && !(access.data && perms.data) ? <PageSkeleton /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Editor({ access, permissions, onClose }: { access: UserPermissions; permissions: Permission[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const baseline = React.useMemo(() => new Set(access.rolePermissionKeys), [access.rolePermissionKeys]);
  const [selected, setSelected] = React.useState<Set<string>>(() => {
    const s = new Set([...access.rolePermissionKeys, ...access.grant]);
    for (const k of access.deny) s.delete(k);
    return s;
  });
  const [error, setError] = React.useState<string | null>(null);
  const save = useMutation({
    mutationFn: (body: { grant: string[]; deny: string[] }) => api.put(`/users/${access.userId}/permissions`, { version: access.version, ...body }),
    onMutate: () => setError(null),
    onSuccess: async () => {
      toast.success('Permissions updated');
      await qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.displayMessage : 'Failed to save'),
  });
  const added = [...selected].filter((k) => !baseline.has(k)).length;
  const removed = access.rolePermissionKeys.filter((k) => !selected.has(k)).length;
  const customised = access.grant.length + access.deny.length > 0;
  return (
    <>
      <p className="mb-2 text-sm">
        <span className="font-semibold">{selected.size} permission{selected.size === 1 ? '' : 's'}</span>
        <span className="text-muted-foreground"> · {added} added, {removed} removed compared with their roles</span>
      </p>
      <PermissionPicker permissions={permissions} selected={selected} onChange={setSelected} canGrant={can} baseline={baseline} />
      <div className="mt-3"><FormError message={error} /></div>
      <DialogFooter>
        {customised ? <Button variant="ghost" className="sm:mr-auto" disabled={save.isPending} onClick={() => save.mutate({ grant: [], deny: [] })}>Reset to roles</Button> : null}
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button loading={save.isPending} onClick={() => save.mutate(toOverrides(selected, access))}>Save permissions</Button>
      </DialogFooter>
    </>
  );
}
