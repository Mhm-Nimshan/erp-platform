'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import * as React from 'react';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { SequencesPanel } from '@/components/settings/sequences-panel';
import { TemplatesPanel } from '@/components/settings/templates-panel';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent } from '@/components/ui/card';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ErrorState, PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { Setting } from '@/lib/types';

/** Allowed values the API validates against (see settings.definitions.ts); the server stays the authority. */
const ENUMS: Record<string, string[]> = {
  'regional.dateFormat': ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'],
  'regional.numberFormat': ['1,234.56', '1.234,56', '1 234,56'],
  'regional.weekStartsOn': ['monday', 'sunday', 'saturday'],
};
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

function SettingRow({ s }: { s: Setting }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [value, setValue] = React.useState<unknown>(s.value);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => setValue(s.value), [s.value]);
  const save = useMutation({
    mutationFn: () => api.put(`/settings/${s.key}`, { value }),
    onSuccess: async () => { setError(null); toast.success('Setting saved'); await qc.invalidateQueries({ queryKey: ['settings'] }); },
    onError: (e) => setError(e instanceof Error ? e.message : 'Failed'),
  });
  const reset = useMutation({
    mutationFn: () => api.delete(`/settings/${s.key}`),
    onSuccess: async () => { toast.success('Reset to default'); await qc.invalidateQueries({ queryKey: ['settings'] }); },
    onError: toast.error,
  });
  const id = `set-${s.key}`;
  const dirty = JSON.stringify(value) !== JSON.stringify(s.value);
  let control: React.ReactNode;
  if (ENUMS[s.key]) control = <Select id={id} className="w-56" value={String(value)} onChange={(e) => setValue(e.target.value)}>{ENUMS[s.key]!.map((o) => <option key={o} value={o}>{o}</option>)}</Select>;
  else if (typeof s.default === 'boolean') control = <Checkbox id={id} checked={value === true} onChange={(e) => setValue(e.target.checked)} />;
  else if (typeof s.default === 'number') control = <Input id={id} className="w-32" inputMode="decimal" value={String(value ?? '')} onChange={(e) => setValue(e.target.value === '' || Number.isNaN(Number(e.target.value)) ? e.target.value : Number(e.target.value))} />;
  else if (s.key === 'leave.weekendDays') {
    const sel = new Set(Array.isArray(value) ? (value as string[]) : []);
    control = (
      <div role="group" aria-label="Weekend days" className="flex flex-wrap gap-3">
        {DAYS.map((d) => <label key={d} className="flex items-center gap-1.5 text-sm capitalize"><Checkbox checked={sel.has(d)} onChange={(e) => setValue(DAYS.filter((x) => (x === d ? e.target.checked : sel.has(x))))} /> {d.slice(0, 3)}</label>)}
      </div>
    );
  } else control = <Input id={id} value={typeof value === 'string' ? value : JSON.stringify(value)} onChange={(e) => setValue(e.target.value)} />;

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">{s.description}</label>
        <p className="font-mono text-xs text-muted-foreground">{s.key} {s.customized ? <Badge tone="info" className="ml-1">customised</Badge> : null}</p>
        {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {control}
        <Button size="sm" loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>Save</Button>
        <Button size="sm" variant="ghost" aria-label={`Reset ${s.key} to default`} disabled={!s.customized} loading={reset.isPending} onClick={() => reset.mutate()}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /></Button>
      </div>
    </li>
  );
}

function SettingsPanel() {
  const q = useQuery({ queryKey: ['settings'], queryFn: async () => (await api.get<Setting[]>('/settings')).data });
  if (q.isPending) return <PageSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <Card><CardContent><ul className="divide-y divide-border">{q.data.map((s) => <SettingRow key={s.key} s={s} />)}</ul></CardContent></Card>
  );
}

export default function SettingsPage() {
  const [tab, setTab] = React.useState('settings');
  return (
    <RequirePermission anyOf={['settings.manage']}>
      <PageHeader title="Settings" description="Company-wide configuration. Statutory rates are not settings; they belong to the payroll and finance modules." />
      <Tabs label="Settings sections" value={tab} onChange={setTab} tabs={[{ id: 'settings', label: 'Settings' }, { id: 'sequences', label: 'Document numbers' }, { id: 'templates', label: 'Notification templates' }]} />
      {tab === 'settings' ? <div {...panelProps('settings')}><SettingsPanel /></div> : null}
      {tab === 'sequences' ? <div {...panelProps('sequences')}><SequencesPanel /></div> : null}
      {tab === 'templates' ? <div {...panelProps('templates')}><TemplatesPanel /></div> : null}
    </RequirePermission>
  );
}
