'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ShieldOff } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, humanize } from '@/lib/utils';
import { CANDIDATE_SOURCES, type Candidate } from './types';

const candidateSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required').max(80),
  lastName: z.string().trim().min(1, 'Last name is required').max(80),
  email: z.string().trim().refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email'),
  phone: z.string().trim().refine((v) => v === '' || /^\+?[0-9 ()-]{7,20}$/.test(v), 'Enter a valid phone number'),
  source: z.enum(CANDIDATE_SOURCES),
  sourceDetail: z.string().max(200),
  currentEmployer: z.string().max(160),
  notes: z.string().max(5000),
  consentGiven: z.boolean(),
});
type CandidateValues = z.infer<typeof candidateSchema>;

function CreateCandidateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<CandidateValues>({
    resolver: zodResolver(candidateSchema),
    defaultValues: {
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
      source: 'job_board',
      sourceDetail: '',
      currentEmployer: '',
      notes: '',
      consentGiven: true,
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/recruitment/candidates', {
        firstName: v.firstName,
        lastName: v.lastName,
        ...(v.email ? { email: v.email } : {}),
        ...(v.phone ? { phone: v.phone } : {}),
        source: v.source,
        ...(v.sourceDetail.trim() ? { sourceDetail: v.sourceDetail.trim() } : {}),
        ...(v.currentEmployer.trim() ? { currentEmployer: v.currentEmployer.trim() } : {}),
        ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
        consentGiven: v.consentGiven,
      });
      toast.success('Candidate added');
      await qc.invalidateQueries({ queryKey: ['recruitment', 'candidates'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" title="New candidate" description="Add a candidate profile with PDPA consent tracking.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="First name" htmlFor="cand-fn" error={errors.firstName} required>
            <Input {...fieldAria('cand-fn', errors.firstName)} {...register('firstName')} />
          </Field>
          <Field label="Last name" htmlFor="cand-ln" error={errors.lastName} required>
            <Input {...fieldAria('cand-ln', errors.lastName)} {...register('lastName')} />
          </Field>
          <Field label="Email" htmlFor="cand-email" error={errors.email}>
            <Input type="email" {...fieldAria('cand-email', errors.email)} {...register('email')} />
          </Field>
          <Field label="Phone" htmlFor="cand-phone" error={errors.phone}>
            <Input placeholder="+94 77 123 4567" {...fieldAria('cand-phone', errors.phone)} {...register('phone')} />
          </Field>
          <Field label="Source" htmlFor="cand-source" error={errors.source} required>
            <Select {...fieldAria('cand-source', errors.source)} {...register('source')}>
              {CANDIDATE_SOURCES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </Select>
          </Field>
          <Field label="Current employer" htmlFor="cand-emp" error={errors.currentEmployer}>
            <Input {...fieldAria('cand-emp', errors.currentEmployer)} {...register('currentEmployer')} />
          </Field>
          <Field label="Source detail" htmlFor="cand-sd" error={errors.sourceDetail} className="sm:col-span-2">
            <Input placeholder="e.g. LinkedIn or referrer name" {...fieldAria('cand-sd', errors.sourceDetail)} {...register('sourceDetail')} />
          </Field>
          <Field label="Notes" htmlFor="cand-notes" error={errors.notes} className="sm:col-span-2">
            <Textarea rows={3} {...fieldAria('cand-notes', errors.notes)} {...register('notes')} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox {...register('consentGiven')} />
            Candidate provided data retention consent (PDPA)
          </label>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create candidate</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CandidatesTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const canManage = can('recruitment.manage');

  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [sourceFilter, setSourceFilter] = React.useState('');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [createOpen, setCreateOpen] = React.useState(false);
  const [anonTarget, setAnonTarget] = React.useState<Candidate | null>(null);

  const candidatesQuery = useQuery({
    queryKey: ['recruitment', 'candidates', tableQuery, search, statusFilter, sourceFilter],
    queryFn: async () =>
      listOf<Candidate>('/recruitment/candidates', {
        ...tableQuery,
        q: search.trim() || undefined,
        status: statusFilter || undefined,
        source: sourceFilter || undefined,
      }),
  });

  const anonymiseMutation = useMutation({
    mutationFn: async (c: Candidate) => api.post(`/recruitment/candidates/${c.id}/anonymise`, { version: c.version }),
    onSuccess: async () => {
      toast.success('Candidate personal data anonymised');
      setAnonTarget(null);
      await qc.invalidateQueries({ queryKey: ['recruitment'] });
    },
    onError: (e) => toast.error(e),
  });

  const columns: Column<Candidate>[] = [
    {
      key: 'name',
      header: 'Candidate',
      sortKey: 'firstName',
      cell: (c) => (
        <div>
          <p className="font-medium">{c.fullName}</p>
          <p className="text-xs text-muted-foreground">{c.currentEmployer ?? '-'}</p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      cell: (c) => (
        <div className="text-xs">
          <p>{c.email ?? '-'}</p>
          <p className="text-muted-foreground">{c.phone ?? '-'}</p>
        </div>
      ),
    },
    { key: 'source', header: 'Source', cell: (c) => <Badge>{humanize(c.source)}</Badge> },
    {
      key: 'pdpa',
      header: 'PDPA / Retention',
      cell: (c) => (
        <div className="text-xs">
          <Badge tone={c.consentGiven ? 'success' : 'warning'}>{c.consentGiven ? 'Consent given' : 'No consent'}</Badge>
          {c.retentionUntil ? <p className="mt-0.5 text-muted-foreground">Until {formatDate(c.retentionUntil)}</p> : null}
        </div>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (c) => <StatusBadge status={c.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: '',
            className: 'w-32 text-right',
            cell: (c: Candidate) =>
              c.status === 'active' ? (
                <Button size="sm" variant="ghost" onClick={() => setAnonTarget(c)}>
                  <ShieldOff className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                  Anonymise
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Candidates</CardTitle>
            <CardDescription>Candidate talent pool with PDPA retention tracking and irreversible anonymisation.</CardDescription>
          </div>
          {canManage ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Candidate
            </Button>
          ) : null}
        </CardHeader>

        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-5">
          <Input
            aria-label="Search candidates"
            placeholder="Search name, email, employer..."
            className="h-8 w-56"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setTableQuery((q) => ({ ...q, page: 1 }));
            }}
          />
          <Select
            aria-label="Filter by source"
            className="h-8 w-40"
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setTableQuery((q) => ({ ...q, page: 1 }));
            }}
          >
            <option value="">All sources</option>
            {CANDIDATE_SOURCES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
          </Select>
          <Select
            aria-label="Filter by status"
            className="h-8 w-36"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setTableQuery((q) => ({ ...q, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="anonymised">Anonymised</option>
          </Select>
        </div>

        <DataTable
          columns={columns}
          rows={candidatesQuery.data?.items}
          meta={candidatesQuery.data?.meta}
          query={tableQuery}
          onQueryChange={(p) => setTableQuery((q) => ({ ...q, ...p }))}
          loading={candidatesQuery.isPending}
          error={candidatesQuery.error}
          onRetry={() => void candidatesQuery.refetch()}
          rowKey={(c) => c.id}
          caption="Candidates"
          emptyTitle="No candidates found"
        />
      </Card>

      {createOpen ? <CreateCandidateDialog open onOpenChange={setCreateOpen} /> : null}

      <ConfirmDialog
        open={!!anonTarget}
        onOpenChange={(o) => !o && setAnonTarget(null)}
        title={`Anonymise ${anonTarget?.fullName ?? 'candidate'}?`}
        description="This permanently removes personally identifiable information (name, email, phone, notes) under PDPA compliance while preserving anonymised recruitment metrics. This cannot be undone."
        confirmLabel="Anonymise permanently"
        destructive
        loading={anonymiseMutation.isPending}
        onConfirm={() => {
          if (anonTarget) anonymiseMutation.mutate(anonTarget);
        }}
      />
    </div>
  );
}
