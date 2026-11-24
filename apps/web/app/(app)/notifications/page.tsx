'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense } from 'react';
import * as React from 'react';
import { DataTable, type Column } from '@/components/data/data-table';
import { PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent } from '@/components/ui/card';
import { Checkbox, Select } from '@/components/ui/input';
import { ErrorState, PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, type PageMeta } from '@/lib/api';
import type { NotificationItem, NotificationPreferences } from '@/lib/types';
import { useUrlTable } from '@/lib/use-table-query';
import { formatDateTime } from '@/lib/utils';

function Inbox() {
  const qc = useQueryClient();
  const toast = useToast();
  const t = useUrlTable(['unread'] as const);
  const list = useQuery({
    queryKey: ['notifications', 'list', t.apiParams],
    queryFn: () => apiRequest<NotificationItem[], PageMeta>('/notifications', { query: { page: t.query.page, pageSize: t.query.pageSize, ...(t.filters.unread ? { unread: t.filters.unread } : {}) } }),
    placeholderData: (p) => p,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const read = useMutation({ mutationFn: (id: string) => api.post(`/notifications/${id}/read`), onSuccess: refresh, onError: toast.error });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: async () => { toast.success('All notifications marked as read'); await refresh(); }, onError: toast.error });
  const columns: Column<NotificationItem>[] = [
    { key: 'n', header: 'Notification', cell: (n) => <div><p className={n.read ? '' : 'font-semibold'}>{!n.read ? <span className="mr-2 inline-block h-2 w-2 rounded-full bg-primary align-middle" aria-label="Unread" /> : null}{n.title}</p><p className="text-muted-foreground">{n.body}</p></div> },
    { key: 'when', header: 'When', cell: (n) => <span className="whitespace-nowrap">{formatDateTime(n.createdAt)}</span> },
    { key: 'act', header: '', cell: (n) => (n.read ? <Badge>Read</Badge> : <Button size="sm" variant="secondary" aria-label={`Mark "${n.title}" as read`} onClick={() => read.mutate(n.id)}>Mark read</Button>) },
  ];
  return (
    <Card>
      <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
        <Select aria-label="Filter notifications" className="sm:w-44" value={t.filters.unread} onChange={(e) => t.setFilter('unread', e.target.value)}><option value="">All</option><option value="true">Unread only</option></Select>
        <Button variant="secondary" size="sm" loading={readAll.isPending} onClick={() => readAll.mutate()}>Mark all as read</Button>
      </div>
      <DataTable caption="Notifications" columns={columns} rows={list.data?.data} meta={list.data?.meta} query={t.query} onQueryChange={t.setQuery} loading={list.isFetching} error={list.error} onRetry={() => void list.refetch()} rowKey={(n) => n.id} emptyTitle="No notifications" emptyDescription="Approvals and updates addressed to you show up here." />
    </Card>
  );
}

function Preferences() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['notification-preferences'], queryFn: async () => (await api.get<NotificationPreferences>('/notification-preferences')).data });
  const set = useMutation({
    mutationFn: (v: { type: string; channel: 'in_app' | 'email'; enabled: boolean }) => api.put('/notification-preferences', v),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['notification-preferences'] }); toast.success('Preference saved'); },
    onError: toast.error,
  });
  if (q.isPending) return <PageSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const enabled = (type: string, channel: 'in_app' | 'email') => {
    const specific = q.data.preferences.find((p) => p.type === type && p.channel === channel);
    if (specific) return specific.enabled;
    return q.data.preferences.find((p) => p.type === '*' && p.channel === channel)?.enabled ?? true;
  };
  const rows = ['*', ...q.data.knownTypes];
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[28rem] text-sm">
          <caption className="sr-only">Notification preferences</caption>
          <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground"><th scope="col" className="px-4 py-2">Notification</th><th scope="col" className="px-4 py-2">In the app</th><th scope="col" className="px-4 py-2">Email</th></tr></thead>
          <tbody>
            {rows.map((type) => (
              <tr key={type} className="border-b border-border last:border-0">
                <th scope="row" className="px-4 py-2.5 text-left font-normal">{type === '*' ? <span className="font-medium">All notifications (default)</span> : <span className="font-mono text-xs">{type}</span>}</th>
                {(['in_app', 'email'] as const).map((ch) => (
                  <td key={ch} className="px-4 py-2.5"><Checkbox aria-label={`${type === '*' ? 'All notifications' : type} by ${ch === 'in_app' ? 'in-app' : 'email'}`} checked={enabled(type, ch)} disabled={set.isPending} onChange={(e) => set.mutate({ type, channel: ch, enabled: e.target.checked })} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

export default function NotificationsPage() {
  const [tab, setTab] = React.useState('inbox');
  return (
    <>
      <PageHeader title="Notifications" description="Your inbox and how you want to be told." />
      <Tabs label="Notification sections" value={tab} onChange={setTab} tabs={[{ id: 'inbox', label: 'Inbox' }, { id: 'prefs', label: 'Preferences' }]} />
      {tab === 'inbox' ? <div {...panelProps('inbox')}><Suspense><Inbox /></Suspense></div> : <div {...panelProps('prefs')}><Preferences /></div>}
    </>
  );
}
