'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, RotateCcw } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Textarea } from '@/components/ui/input';
import { ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { NotificationTemplate } from '@/lib/types';

const schema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  body: z.string().trim().min(1, 'Body is required').max(4000),
  emailSubject: z.string().max(200),
});
type Values = z.infer<typeof schema>;

function TemplateDialog({ row, open, onOpenChange }: { row: NotificationTemplate; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { title: row.title, body: row.body, emailSubject: row.emailSubject ?? '' } });
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.put(`/notification-templates/${row.type}`, { title: v.title, body: v.body, ...(v.emailSubject ? { emailSubject: v.emailSubject } : {}) });
      toast.success('Template saved');
      await qc.invalidateQueries({ queryKey: ['templates'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Template: ${row.type}`} description="Placeholders such as {{entityLabel}} are filled in when the notification is sent. Unknown placeholders render empty.">
        <form onSubmit={submit} noValidate className="grid gap-3">
          <Field label="Title" htmlFor="tpl-title" error={errors.title} required><Input {...fieldAria('tpl-title', errors.title)} {...register('title')} /></Field>
          <Field label="Body" htmlFor="tpl-body" error={errors.body} required><Textarea rows={5} {...fieldAria('tpl-body', errors.body)} {...register('body')} /></Field>
          <Field label="Email subject" htmlFor="tpl-subject" error={errors.emailSubject} hint="Leave empty to use the title."><Input {...fieldAria('tpl-subject', errors.emailSubject)} {...register('emailSubject')} /></Field>
          <FormError message={error} />
          <DialogFooter><Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" loading={isSubmitting}>Save template</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function TemplatesPanel() {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = React.useState<NotificationTemplate | null>(null);
  const q = useQuery({ queryKey: ['templates'], queryFn: async () => (await api.get<NotificationTemplate[]>('/notification-templates')).data });
  const reset = useMutation({
    mutationFn: (type: string) => api.delete(`/notification-templates/${type}`),
    onSuccess: async () => { toast.success('Template reset to the default'); await qc.invalidateQueries({ queryKey: ['templates'] }); },
    onError: toast.error,
  });
  return (
    <Card>
      {q.isPending ? <TableSkeleton cols={3} /> : null}
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.data ? (
        <ul className="divide-y divide-border">
          {q.data.map((t) => (
            <li key={t.type} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="font-mono text-xs text-muted-foreground">{t.type} {t.customized ? <Badge tone="info" className="ml-1">customised</Badge> : null}</p>
                <p className="text-sm font-medium">{t.title}</p>
                <p className="text-sm text-muted-foreground">{t.body}</p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="sm" variant="secondary" aria-label={`Edit template ${t.type}`} onClick={() => setEditing(t)}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit</Button>
                <Button size="sm" variant="ghost" aria-label={`Reset template ${t.type}`} disabled={!t.customized} onClick={() => reset.mutate(t.type)}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /></Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {editing ? <TemplateDialog row={editing} open onOpenChange={(o) => !o && setEditing(null)} /> : null}
    </Card>
  );
}
