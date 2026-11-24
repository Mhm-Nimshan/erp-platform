'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import * as React from 'react';
import { Controller, useForm, type FieldValues, type Resolver } from 'react-hook-form';
import type { ZodType } from 'zod';
import { DataTable, type Column } from '@/components/data/data-table';
import { EmployeePicker } from '@/components/data/pickers';
import { SearchBox } from '@/components/data/search-box';
import { PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiError, api, apiRequest, type PageMeta } from '@/lib/api';
import { LOOKUP_KEY } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { useUrlTable } from '@/lib/use-table-query';

export interface FieldDef {
  name: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'employee';
  options?: { value: string; label: string }[];
  emptyLabel?: string;
  required?: boolean;
  /** Only editable when creating (codes and parents that the API fixes after creation). */
  createOnly?: boolean;
  hint?: string;
}

export interface CrudConfig<T extends { id: string; version: number; isActive: boolean }> {
  title: string;
  singular: string;
  description: string;
  path: string;
  queryKey: string;
  schema: ZodType<Record<string, string>>;
  fields: (ctx: { editing: T | null }) => FieldDef[];
  defaults: (row: T | null) => Record<string, string>;
  /** Body for create (no version) or update (version added by the caller). */
  toBody: (values: Record<string, string>, row: T | null) => Record<string, unknown>;
  columns: (onEdit: (row: T) => void, canManage: boolean) => Column<T>[];
  sort?: string;
}

function CrudDialog<T extends { id: string; version: number; isActive: boolean }>({ config, row, open, onOpenChange }: { config: CrudConfig<T>; row: T | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const [isActive, setIsActive] = React.useState(true);
  const configRef = React.useRef(config);
  configRef.current = config;
  const fields = config.fields({ editing: row });
  const { register, control, handleSubmit, reset, setError: setFieldError, formState: { errors, isSubmitting } } = useForm<FieldValues>({
    resolver: zodResolver(config.schema) as Resolver<FieldValues>,
    defaultValues: config.defaults(row),
  });
  React.useEffect(() => {
    if (open) {
      reset(configRef.current.defaults(row));
      setIsActive(row?.isActive ?? true);
      setError(null);
    }
  }, [open, row, reset]);

  const submit = handleSubmit(async (values) => {
    setError(null);
    try {
      const body = config.toBody(values as Record<string, string>, row);
      if (row) await api.patch(`${config.path}/${row.id}`, { ...body, version: row.version, isActive });
      else await api.post(config.path, body);
      toast.success(`${config.singular} ${row ? 'updated' : 'created'}`);
      await qc.invalidateQueries({ queryKey: [config.queryKey] });
      await qc.invalidateQueries({ queryKey: LOOKUP_KEY });
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VERSION_MISMATCH') {
        await qc.invalidateQueries({ queryKey: [config.queryKey] });
        setError('Someone else changed this record. The list has been refreshed; close this window and open it again.');
        return;
      }
      setError(applyServerErrors(e, setFieldError, fields.map((f) => f.name)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={row ? `Edit ${config.singular.toLowerCase()}` : `New ${config.singular.toLowerCase()}`}>
        <form onSubmit={submit} noValidate className="grid gap-3">
          {fields.filter((f) => !(f.createOnly && row)).map((f) => {
            const id = `crud-${f.name}`;
            const err = errors[f.name] as { message?: string } | undefined;
            return (
              <Field key={f.name} label={f.label} htmlFor={id} error={err?.message} hint={f.hint} required={f.required}>
                {f.type === 'select' ? (
                  <Select {...fieldAria(id, err?.message)} {...register(f.name)}>
                    <option value="">{f.emptyLabel ?? 'None'}</option>
                    {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                ) : f.type === 'employee' ? (
                  <Controller control={control} name={f.name} render={({ field }) => <EmployeePicker id={id} value={field.value ?? ''} onChange={(v) => field.onChange(v)} />} />
                ) : (
                  <Input type={f.type === 'number' ? 'number' : 'text'} {...fieldAria(id, err?.message)} {...register(f.name)} />
                )}
              </Field>
            );
          })}
          {row ? (
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active</label>
          ) : null}
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>{row ? 'Save changes' : `Create ${config.singular.toLowerCase()}`}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CrudPage<T extends { id: string; version: number; isActive: boolean }>({ config, extra }: { config: CrudConfig<T>; extra?: React.ReactNode }) {
  const { can } = useSession();
  const canManage = can('organization.manage');
  const t = useUrlTable(['active'] as const, { sort: config.sort });
  const [dialog, setDialog] = React.useState<{ row: T | null } | null>(null);
  const params: Record<string, string | number | undefined> = { ...t.apiParams };
  delete params.active;
  if (t.filters.active) params.isActive = t.filters.active;
  const list = useQuery({
    queryKey: [config.queryKey, params],
    queryFn: () => apiRequest<T[], PageMeta>(config.path, { query: params as Record<string, string | number> }),
    placeholderData: (prev) => prev,
  });
  const columns = config.columns((row) => setDialog({ row }), canManage);

  return (
    <>
      <PageHeader title={config.title} description={config.description} actions={canManage ? <Button onClick={() => setDialog({ row: null })}><Plus className="h-4 w-4" aria-hidden="true" /> New {config.singular.toLowerCase()}</Button> : null} />
      {extra}
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center">
          <SearchBox value={t.q} onChange={t.setQ} label={`Search ${config.title.toLowerCase()}`} />
          <Select aria-label="Filter by active state" className="sm:w-40" value={t.filters.active} onChange={(e) => t.setFilter('active', e.target.value)}>
            <option value="">Active and inactive</option>
            <option value="true">Active only</option>
            <option value="false">Inactive only</option>
          </Select>
        </div>
        <DataTable caption={config.title} columns={columns} rows={list.data?.data} meta={list.data?.meta} query={t.query} onQueryChange={t.setQuery} loading={list.isFetching} error={list.error} onRetry={() => void list.refetch()} rowKey={(r) => r.id} emptyTitle={`No ${config.title.toLowerCase()} yet`} />
      </Card>
      {dialog ? <CrudDialog config={config} row={dialog.row} open onOpenChange={(o) => !o && setDialog(null)} /> : null}
    </>
  );
}

export function activeBadge(isActive: boolean) {
  return <StatusBadge status={isActive ? 'active' : 'inactive'} />;
}

export function editButton<T>(row: T, label: string, onEdit: (row: T) => void) {
  return (
    <Button size="sm" variant="ghost" aria-label={`Edit ${label}`} onClick={() => onEdit(row)}>
      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
    </Button>
  );
}
