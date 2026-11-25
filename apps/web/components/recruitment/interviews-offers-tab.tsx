'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, MessageSquarePlus, Plus, Send, UserCheck, XCircle } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { toLocalOffsetIso } from '@/components/attendance/types';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { formatMoney } from '@/components/payroll/types';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { EmployeeBrief } from '@/lib/types';
import { formatDate, formatDateTime, humanize, todayIso } from '@/lib/utils';
import {
  FEEDBACK_RECOMMENDATIONS,
  INTERVIEW_MODES,
  type Application,
  type FeedbackRecommendation,
  type Interview,
  type JobOffer,
} from './types';

const interviewSchema = z.object({
  applicationId: z.string().uuid('Select an application'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time'),
  durationMinutes: z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= 5 && Number(v) <= 720, '5 to 720 minutes'),
  mode: z.enum(INTERVIEW_MODES),
  location: z.string().max(300),
});
type InterviewValues = z.infer<typeof interviewSchema>;

function ScheduleInterviewDialog({
  open,
  onOpenChange,
  applications,
  employees,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  applications: Application[];
  employees: EmployeeBrief[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const [panelIds, setPanelIds] = React.useState<string[]>([]);
  const activeApps = applications.filter((a) => a.status === 'active');

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<InterviewValues>({
    resolver: zodResolver(interviewSchema),
    defaultValues: {
      applicationId: activeApps[0]?.id ?? '',
      date: todayIso(),
      time: '10:00',
      durationMinutes: '45',
      mode: 'video',
      location: '',
    },
  });

  const togglePanel = (id: string) => {
    setPanelIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = handleSubmit(async (v) => {
    setError(null);
    if (panelIds.length === 0) {
      setError('Select at least one panel interviewer.');
      return;
    }
    try {
      await api.post('/recruitment/interviews', {
        applicationId: v.applicationId,
        scheduledAt: toLocalOffsetIso(v.date, v.time),
        durationMinutes: Number(v.durationMinutes),
        mode: v.mode,
        ...(v.location.trim() ? { location: v.location.trim() } : {}),
        panelEmployeeIds: panelIds,
      });
      toast.success('Interview scheduled');
      await qc.invalidateQueries({ queryKey: ['recruitment', 'interviews'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" title="Schedule interview" description="Schedule an interview session and assign the interviewer panel.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Application" htmlFor="int-app" error={errors.applicationId} required className="sm:col-span-2">
            <Select {...fieldAria('int-app', errors.applicationId)} {...register('applicationId')}>
              <option value="">Select active application...</option>
              {activeApps.map((a) => (
                <option key={a.id} value={a.id}>{a.candidate.fullName} — {a.vacancy.title} ({a.stage.name})</option>
              ))}
            </Select>
          </Field>
          <Field label="Date" htmlFor="int-date" error={errors.date} required>
            <Input type="date" {...fieldAria('int-date', errors.date)} {...register('date')} />
          </Field>
          <Field label="Time" htmlFor="int-time" error={errors.time} required>
            <Input type="time" {...fieldAria('int-time', errors.time)} {...register('time')} />
          </Field>
          <Field label="Duration (minutes)" htmlFor="int-dur" error={errors.durationMinutes} required>
            <Input inputMode="numeric" {...fieldAria('int-dur', errors.durationMinutes)} {...register('durationMinutes')} />
          </Field>
          <Field label="Mode" htmlFor="int-mode" error={errors.mode} required>
            <Select {...fieldAria('int-mode', errors.mode)} {...register('mode')}>
              {INTERVIEW_MODES.map((m) => <option key={m} value={m}>{humanize(m)}</option>)}
            </Select>
          </Field>
          <Field label="Location / Meeting link" htmlFor="int-loc" error={errors.location} className="sm:col-span-2">
            <Input placeholder="Meeting room or video call link" {...fieldAria('int-loc', errors.location)} {...register('location')} />
          </Field>
          <div className="sm:col-span-2">
            <p className="mb-1.5 text-sm font-medium">Interview Panel <span className="text-destructive">*</span></p>
            <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {employees.map((e) => (
                <label key={e.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={panelIds.includes(e.id)} onChange={() => togglePanel(e.id)} />
                  <span>{e.fullName} <span className="font-mono text-xs text-muted-foreground">({e.employeeNo})</span></span>
                </label>
              ))}
              {employees.length === 0 ? <p className="text-xs text-muted-foreground">No active employees loaded.</p> : null}
            </div>
          </div>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Schedule interview</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const offerSchema = z.object({
  applicationId: z.string().uuid('Select an application'),
  offeredSalary: z.string().regex(/^\d+(\.\d{1,4})?$/, 'Enter a valid salary amount'),
  currency: z.string().refine((v) => v === '' || /^[A-Za-z]{3}$/.test(v.trim()), 'Use a 3-letter currency code'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid start date'),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid expiry date'),
  notes: z.string().max(2000),
});
type OfferValues = z.infer<typeof offerSchema>;

function CreateOfferDialog({
  open,
  onOpenChange,
  applications,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  applications: Application[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const activeApps = applications.filter((a) => a.status === 'active');

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<OfferValues>({
    resolver: zodResolver(offerSchema),
    defaultValues: {
      applicationId: activeApps[0]?.id ?? '',
      offeredSalary: '',
      currency: '',
      startDate: todayIso(),
      expiryDate: todayIso(),
      notes: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/recruitment/offers', {
        applicationId: v.applicationId,
        offeredSalary: v.offeredSalary,
        ...(v.currency.trim() ? { currency: v.currency.trim().toUpperCase() } : {}),
        startDate: v.startDate,
        expiryDate: v.expiryDate,
        ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
      });
      toast.success('Job offer created');
      await qc.invalidateQueries({ queryKey: ['recruitment', 'offers'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Create job offer" description="Draft a job offer for an active application.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Application" htmlFor="off-app" error={errors.applicationId} required className="sm:col-span-2">
            <Select {...fieldAria('off-app', errors.applicationId)} {...register('applicationId')}>
              <option value="">Select active application...</option>
              {activeApps.map((a) => (
                <option key={a.id} value={a.id}>{a.candidate.fullName} — {a.vacancy.title}</option>
              ))}
            </Select>
          </Field>
          <Field label="Offered salary" htmlFor="off-sal" error={errors.offeredSalary} required>
            <Input inputMode="decimal" placeholder="180000.00" {...fieldAria('off-sal', errors.offeredSalary)} {...register('offeredSalary')} />
          </Field>
          <Field label="Currency (optional)" htmlFor="off-cur" error={errors.currency} hint="Defaults to company currency">
            <Input maxLength={3} placeholder="LKR" {...fieldAria('off-cur', errors.currency)} {...register('currency')} />
          </Field>
          <Field label="Proposed start date" htmlFor="off-start" error={errors.startDate} required>
            <Input type="date" {...fieldAria('off-start', errors.startDate)} {...register('startDate')} />
          </Field>
          <Field label="Offer expiry date" htmlFor="off-exp" error={errors.expiryDate} required>
            <Input type="date" {...fieldAria('off-exp', errors.expiryDate)} {...register('expiryDate')} />
          </Field>
          <Field label="Notes" htmlFor="off-notes" error={errors.notes} className="sm:col-span-2">
            <Textarea rows={3} {...fieldAria('off-notes', errors.notes)} {...register('notes')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create offer</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const hireSchema = z.object({
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth is required'),
  hireDate: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid date'),
  gender: z.enum(['', 'male', 'female', 'other']),
  nationalId: z.string().refine((v) => v === '' || /^[A-Za-z0-9 -]{5,20}$/.test(v), '5-20 letters or digits'),
  workEmail: z.string().refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email'),
});
type HireValues = z.infer<typeof hireSchema>;

function HireOfferDialog({ offer, open, onOpenChange }: { offer: JobOffer; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<HireValues>({
    resolver: zodResolver(hireSchema),
    defaultValues: {
      dateOfBirth: '1995-01-01',
      hireDate: offer.startDate ?? todayIso(),
      gender: '',
      nationalId: '',
      workEmail: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post(`/recruitment/offers/${offer.id}/hire`, {
        version: offer.version,
        dateOfBirth: v.dateOfBirth,
        ...(v.hireDate ? { hireDate: v.hireDate } : {}),
        ...(v.gender ? { gender: v.gender } : {}),
        ...(v.nationalId.trim() ? { nationalId: v.nationalId.trim() } : {}),
        ...(v.workEmail.trim() ? { workEmail: v.workEmail.trim() } : {}),
      });
      toast.success(`Hired ${offer.candidate.fullName} and created employee record`);
      await qc.invalidateQueries({ queryKey: ['recruitment'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Hire ${offer.candidate.fullName}`} description={`Creates an employee record for ${offer.vacancy.title} from this accepted offer.`}>
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Date of birth" htmlFor="hire-dob" error={errors.dateOfBirth} required>
            <Input type="date" {...fieldAria('hire-dob', errors.dateOfBirth)} {...register('dateOfBirth')} />
          </Field>
          <Field label="Hire date" htmlFor="hire-date" error={errors.hireDate}>
            <Input type="date" {...fieldAria('hire-date', errors.hireDate)} {...register('hireDate')} />
          </Field>
          <Field label="Gender" htmlFor="hire-gender" error={errors.gender}>
            <Select {...fieldAria('hire-gender', errors.gender)} {...register('gender')}>
              <option value="">Not specified</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label="National ID" htmlFor="hire-nid" error={errors.nationalId}>
            <Input {...fieldAria('hire-nid', errors.nationalId)} {...register('nationalId')} />
          </Field>
          <Field label="Work email" htmlFor="hire-email" error={errors.workEmail} className="sm:col-span-2">
            <Input type="email" {...fieldAria('hire-email', errors.workEmail)} {...register('workEmail')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Confirm Hire</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function InterviewsOffersTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canView = can('recruitment.view');
  const canManage = can('recruitment.manage');
  const canInterview = can('recruitment.interview');
  const canListEmployees = can('employees.view');

  const [intQuery, setIntQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-scheduledAt' });
  const [offQuery, setOffQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });

  const [scheduleOpen, setScheduleOpen] = React.useState(false);
  const [offerOpen, setOfferOpen] = React.useState(false);
  const [feedbackTarget, setFeedbackTarget] = React.useState<Interview | null>(null);
  const [fbRating, setFbRating] = React.useState('4');
  const [fbRec, setFbRec] = React.useState<FeedbackRecommendation>('yes');
  const [fbComments, setFbComments] = React.useState('');

  const [declineTarget, setDeclineTarget] = React.useState<JobOffer | null>(null);
  const [declineReason, setDeclineReason] = React.useState('');
  const [hireTarget, setHireTarget] = React.useState<JobOffer | null>(null);

  const interviewsQuery = useQuery({
    queryKey: ['recruitment', 'interviews', canView ? 'all' : 'mine', intQuery],
    queryFn: async () => listOf<Interview>(canView ? '/recruitment/interviews' : '/recruitment/interviews/mine', { ...intQuery }),
  });

  const offersQuery = useQuery({
    queryKey: ['recruitment', 'offers', offQuery],
    enabled: canView,
    queryFn: async () => listOf<JobOffer>('/recruitment/offers', { ...offQuery }),
  });

  const appsLookup = useQuery({
    queryKey: ['recruitment', 'applications-active-lookup'],
    enabled: canManage,
    queryFn: async () => (await listOf<Application>('/recruitment/applications', { pageSize: 100, status: 'active' })).items,
  });

  const employeesLookup = useQuery({
    queryKey: ['lookup', 'employees-active-100'],
    enabled: canManage && canListEmployees,
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 100, status: 'active', sort: 'firstName' })).items,
  });

  const feedbackMutation = useMutation({
    mutationFn: async (interviewId: string) =>
      api.post(`/recruitment/interviews/${interviewId}/feedback/submit`, {
        rating: Number(fbRating),
        recommendation: fbRec,
        ...(fbComments.trim() ? { comments: fbComments.trim() } : {}),
      }),
    onSuccess: async () => {
      toast.success('Interview feedback submitted');
      setFeedbackTarget(null);
      setFbComments('');
      await qc.invalidateQueries({ queryKey: ['recruitment', 'interviews'] });
    },
    onError: (e) => toast.error(e),
  });

  const interviewAction = useMutation({
    mutationFn: async ({ path, version }: { path: string; version: number }) => api.post(path, { version }),
    onSuccess: async (_, vars) => {
      toast.success(vars.path.endsWith('/complete') ? 'Interview marked completed' : 'Interview cancelled');
      await qc.invalidateQueries({ queryKey: ['recruitment', 'interviews'] });
    },
    onError: (e) => toast.error(e),
  });

  const offerAction = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: Record<string, unknown> }) => api.post(path, body),
    onSuccess: async (_, vars) => {
      const msg = vars.path.endsWith('/send')
        ? 'Offer sent to candidate'
        : vars.path.endsWith('/accept')
          ? 'Offer accepted'
          : vars.path.endsWith('/decline')
            ? 'Offer marked declined'
            : 'Offer updated';
      toast.success(msg);
      setDeclineTarget(null);
      setDeclineReason('');
      await qc.invalidateQueries({ queryKey: ['recruitment'] });
    },
    onError: (e) => toast.error(e),
  });

  const interviewCols: Column<Interview>[] = [
    {
      key: 'candidate',
      header: 'Candidate / Vacancy',
      cell: (i) => (
        <div>
          <p className="font-medium">{i.candidate.fullName}</p>
          <p className="text-xs text-muted-foreground">{i.vacancy.vacancyNo} — {i.vacancy.title}</p>
        </div>
      ),
    },
    { key: 'scheduled', header: 'Scheduled', sortKey: 'scheduledAt', cell: (i) => formatDateTime(i.scheduledAt) },
    { key: 'mode', header: 'Mode / Duration', cell: (i) => `${humanize(i.mode)} · ${i.durationMinutes}m` },
    {
      key: 'panel',
      header: 'Panel',
      cell: (i) => (
        <span className="text-xs text-muted-foreground">
          {i.panel.map((p) => p.fullName ?? p.employeeId).join(', ') || '-'}
        </span>
      ),
    },
    { key: 'fb', header: 'Feedback', cell: (i) => <Badge>{i.submittedFeedbackCount} / {i.panel.length}</Badge> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (i) => <StatusBadge status={i.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (i) => (
        <div className="inline-flex flex-wrap justify-end gap-1">
          {canInterview && i.status !== 'cancelled' ? (
            <Button size="sm" variant="secondary" onClick={() => setFeedbackTarget(i)}>
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
              Feedback
            </Button>
          ) : null}
          {canManage && i.status === 'scheduled' ? (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => interviewAction.mutate({ path: `/recruitment/interviews/${i.id}/complete`, version: i.version })}
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => interviewAction.mutate({ path: `/recruitment/interviews/${i.id}/cancel`, version: i.version })}
              >
                <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
              </Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const offerCols: Column<JobOffer>[] = [
    {
      key: 'candidate',
      header: 'Candidate / Vacancy',
      cell: (o) => (
        <div>
          <p className="font-medium">{o.candidate.fullName}</p>
          <p className="text-xs text-muted-foreground">{o.vacancy.vacancyNo} — {o.vacancy.title}</p>
        </div>
      ),
    },
    { key: 'salary', header: 'Offered Salary', cell: (o) => <span className="font-medium tabular-nums">{formatMoney(o.offeredSalary, o.currency)}</span> },
    { key: 'dates', header: 'Start / Expiry', cell: (o) => `${formatDate(o.startDate)} / ${formatDate(o.expiryDate)}` },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (o) => <StatusBadge status={o.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            className: 'text-right',
            cell: (o: JobOffer) => (
              <div className="inline-flex flex-wrap justify-end gap-1">
                {(o.status === 'draft' || o.status === 'approved') ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={offerAction.isPending}
                    onClick={() => offerAction.mutate({ path: `/recruitment/offers/${o.id}/send`, body: { version: o.version } })}
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    Send
                  </Button>
                ) : null}
                {o.status === 'sent' ? (
                  <>
                    <Button
                      size="sm"
                      loading={offerAction.isPending}
                      onClick={() => offerAction.mutate({ path: `/recruitment/offers/${o.id}/accept`, body: { version: o.version } })}
                    >
                      Accept
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDeclineTarget(o)}>
                      Decline
                    </Button>
                  </>
                ) : null}
                {o.status === 'accepted' && !o.hiredEmployeeId ? (
                  <Button size="sm" onClick={() => setHireTarget(o)}>
                    <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Hire
                  </Button>
                ) : null}
                {o.hiredEmployeeId ? <Badge tone="success">Hired</Badge> : null}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Interviews</CardTitle>
            <CardDescription>{canView ? 'Scheduled interviews and panel feedback.' : 'Interviews assigned to you as a panel member.'}</CardDescription>
          </div>
          {canManage ? (
            <Button size="sm" onClick={() => setScheduleOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Schedule Interview
            </Button>
          ) : null}
        </CardHeader>
        <DataTable
          columns={interviewCols}
          rows={interviewsQuery.data?.items}
          meta={interviewsQuery.data?.meta}
          query={intQuery}
          onQueryChange={(p) => setIntQuery((q) => ({ ...q, ...p }))}
          loading={interviewsQuery.isPending}
          error={interviewsQuery.error}
          onRetry={() => void interviewsQuery.refetch()}
          rowKey={(i) => i.id}
          caption="Interviews"
          emptyTitle="No interviews scheduled"
        />
      </Card>

      {canView ? (
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Job Offers</CardTitle>
              <CardDescription>Create offers, track candidate responses, and convert accepted offers into employees.</CardDescription>
            </div>
            {canManage ? (
              <Button size="sm" onClick={() => setOfferOpen(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Create Offer
              </Button>
            ) : null}
          </CardHeader>
          <DataTable
            columns={offerCols}
            rows={offersQuery.data?.items}
            meta={offersQuery.data?.meta}
            query={offQuery}
            onQueryChange={(p) => setOffQuery((q) => ({ ...q, ...p }))}
            loading={offersQuery.isPending}
            error={offersQuery.error}
            onRetry={() => void offersQuery.refetch()}
            rowKey={(o) => o.id}
            caption="Job offers"
            emptyTitle="No job offers yet"
          />
        </Card>
      ) : null}

      {scheduleOpen ? (
        <ScheduleInterviewDialog
          open
          onOpenChange={setScheduleOpen}
          applications={appsLookup.data ?? []}
          employees={employeesLookup.data ?? []}
        />
      ) : null}

      {offerOpen ? (
        <CreateOfferDialog open onOpenChange={setOfferOpen} applications={appsLookup.data ?? []} />
      ) : null}

      {hireTarget ? (
        <HireOfferDialog offer={hireTarget} open onOpenChange={(o) => !o && setHireTarget(null)} />
      ) : null}

      <Dialog open={!!feedbackTarget} onOpenChange={(o) => !o && setFeedbackTarget(null)}>
        <DialogContent
          title="Submit interview feedback"
          description={feedbackTarget ? `${feedbackTarget.candidate.fullName} — ${feedbackTarget.vacancy.title}` : undefined}
        >
          <div className="space-y-3">
            <Field label="Rating (1-5)" htmlFor="fb-rating" required>
              <Select id="fb-rating" value={fbRating} onChange={(e) => setFbRating(e.target.value)}>
                <option value="5">5 — Exceptional</option>
                <option value="4">4 — Strong</option>
                <option value="3">3 — Satisfactory</option>
                <option value="2">2 — Below expectations</option>
                <option value="1">1 — Poor</option>
              </Select>
            </Field>
            <Field label="Recommendation" htmlFor="fb-rec" required>
              <Select id="fb-rec" value={fbRec} onChange={(e) => setFbRec(e.target.value as FeedbackRecommendation)}>
                {FEEDBACK_RECOMMENDATIONS.map((r) => <option key={r} value={r}>{humanize(r)}</option>)}
              </Select>
            </Field>
            <Field label="Comments" htmlFor="fb-comments">
              <Textarea id="fb-comments" rows={3} value={fbComments} onChange={(e) => setFbComments(e.target.value)} placeholder="Key strengths, concerns, and hiring rationale" />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setFeedbackTarget(null)}>Cancel</Button>
            <Button
              loading={feedbackMutation.isPending}
              onClick={() => {
                if (feedbackTarget) feedbackMutation.mutate(feedbackTarget.id);
              }}
            >
              Submit feedback
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!declineTarget} onOpenChange={(o) => !o && setDeclineTarget(null)}>
        <DialogContent title="Decline job offer" description={declineTarget ? `Record decline for ${declineTarget.candidate.fullName}.` : undefined}>
          <Field label="Reason" htmlFor="dec-reason" required hint="Minimum 3 characters">
            <Textarea id="dec-reason" rows={3} value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} placeholder="Why did the candidate decline?" />
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeclineTarget(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={declineReason.trim().length < 3 || !declineTarget}
              loading={offerAction.isPending}
              onClick={() => {
                if (declineTarget) {
                  offerAction.mutate({
                    path: `/recruitment/offers/${declineTarget.id}/decline`,
                    body: { version: declineTarget.version, reason: declineReason.trim() },
                  });
                }
              }}
            >
              Mark declined
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
