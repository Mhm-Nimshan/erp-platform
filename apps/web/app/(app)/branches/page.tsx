'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { Suspense } from 'react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiError, api, apiRequest, type PageMeta } from '@/lib/api';
import { LOOKUP_KEY } from '@/lib/queries';
import type { Branch } from '@/lib/types';
import { useUrlTable } from '@/lib/use-table-query';

const schema = z.object({
  code: z.string(),
  name: z.string().trim().min(1, 'Name is required').max(120),
});
type Values = z.infer<typeof schema>;

function BranchDialog({ row, open, onOpenChange }: { row: Branch | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const [active, setActive] = React.useState(row?.isActive ?? true);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema.refine((v) => !!row || /^[A-Z0-9_-]{1,20}$/.test(v.code), { path: ['code'], message: 'Use 1-20 upper-case letters, digits, - or _' })),
    defaultValues: { code: row?.code ?? '', name: row?.name ?? '' },
  });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      if (row) await api.patch(`/branches/${row.id}`, { version: row.version, name: v.name, isActive: active });
      else await api.post('/branches', { code: v.code, name: v.name });
      toast.success(`Branch ${row ? 'updated' : 'created'}`);
      await qc.invalidateQueries({ queryKey: ['branches'] });
      await qc.invalidateQueries({ queryKey: LOOKUP_KEY });
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VERSION_MISMATCH') {
        await qc.invalidateQueries({ queryKey: ['branches'] });
        setError('Someone else changed this branch. Close this window and open it again.');
        return;
      }
      setError(applyServerErrors(e, setField, ['code', 'name']));
    }
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={row ? `Edit ${row.name}` : 'New branch'}>
        <form onSubmit={submit} noValidate className="grid gap-3">
          <Field label="Code" htmlFor="b-code" error={errors.code} required hint={row ? 'The code cannot be changed.' : 'Upper-case letters, digits, - or _.'}><Input readOnly={!!row} {...fieldAria('b-code', errors.code)} {...register('code')} /></Field>
          <Field label="Name" htmlFor="b-name" error={errors.name} required><Input {...fieldAria('b-name', errors.name)} {...register('name')} /></Field>
          {row ? <label className="flex items-center gap-2 text-sm"><Checkbox checked={active} onChange={(e) => setActive(e.target.checked)} /> Active</label> : null}
          <FormError message={error} />
          <DialogFooter><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={isSubmitting}>{row ? 'Save changes' : 'Create branch'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function BranchList() {
  const t = useUrlTable(['isActive'] as const, { sort: 'code' });
  const [dialog, setDialog] = React.useState<{ row: Branch | null } | null>(null);
  const list = useQuery({ queryKey: ['branches', t.apiParams], queryFn: () => apiRequest<Branch[], PageMeta>('/branches', { query: t.apiParams as Record<string, string | number> }), placeholderData: (p) => p });
  const columns: Column<Branch>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (b) => <span className="font-mono text-xs">{b.code}</span> },
    { key: 'name', header: 'Name', sortKey: 'name', cell: (b) => b.name },
    { key: 'status', header: 'Status', cell: (b) => <StatusBadge status={b.isActive ? 'active' : 'inactive'} /> },
    { key: 'edit', header: '', className: 'w-12', cell: (b) => <Button size="sm" variant="ghost" aria-label={`Edit ${b.name}`} onClick={() => setDialog({ row: b })}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></Button> },
  ];
  return (
    <>
      <PageHeader title="Branches" description="Locations of the company. Users and employees can be limited to branches." actions={<Button onClick={() => setDialog({ row: null })}><Plus className="h-4 w-4" aria-hidden="true" /> New branch</Button>} />
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center">
          <SearchBox value={t.q} onChange={t.setQ} label="Search branches" />
          <Select aria-label="Filter by active state" className="sm:w-44" value={t.filters.isActive} onChange={(e) => t.setFilter('isActive', e.target.value)}><option value="">Active and inactive</option><option value="true">Active only</option><option value="false">Inactive only</option></Select>
        </div>
        <DataTable caption="Branches" columns={columns} rows={list.data?.data} meta={list.data?.meta} query={t.query} onQueryChange={t.setQuery} loading={list.isFetching} error={list.error} onRetry={() => void list.refetch()} rowKey={(b) => b.id} emptyTitle="No branches" />
      </Card>
      {dialog ? <BranchDialog row={dialog.row} open onOpenChange={(o) => !o && setDialog(null)} /> : null}
    </>
  );
}

export default function BranchesPage() {
  return (
    <RequirePermission anyOf={['branches.manage']}>
      <Suspense><BranchList /></Suspense>
    </RequirePermission>
  );
}
